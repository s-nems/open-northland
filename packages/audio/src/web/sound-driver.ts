import type { MapMusic } from '@open-northland/data';
import type { Camera } from '@open-northland/render/data';
import type { SimEvent, WorldSnapshot } from '@open-northland/sim';
import { OneShotArbiter } from '../data/arbitration/arbiter.js';
import { countShots, emptySoundStats, type SoundStatsView } from '../data/arbitration/sound-stats.js';
import type { SoundIndex } from '../data/bank/bank.js';
import { PINNED_PRELOAD_TIERS, preloadPlan } from '../data/bank/preload-plan.js';
import { AlertDesk, type AttackReport, type NoticeVoice } from '../data/cues/alerts.js';
import { busPreviewShot } from '../data/cues/bus-preview.js';
import { type NotificationCue, notificationShot, type UiCue, uiCueShot } from '../data/cues/ui-cues.js';
import { AmbientBedMemory } from '../data/director/ambient.js';
import { directAudio } from '../data/director/index.js';
import {
  type LandscapeSectors,
  type SceneryObject,
  scenerySectors,
} from '../data/director/landscape-sectors.js';
import { LandscapeRollClock } from '../data/director/object-ambience.js';
import { recordingShots } from '../data/director/recordings.js';
import type { MixerVolumes, SoundBus } from '../data/mixer.js';
import {
  CALM_MOOD,
  choosePlaylistMusic,
  culturePools,
  DEFAULT_MUSIC_SOURCE,
  type MusicCulture,
  MusicInterlude,
  type MusicManifest,
  type MusicMoodState,
  MusicPlaylist,
  type MusicSequence,
  type MusicSource,
  type MusicStanding,
  type MusicTrack,
  mapVariantsFor,
  musicIntensity,
  nextMusicMood,
  type PlaylistMood,
  pieceTrack,
  recordingLoop,
  recordingTrack,
} from '../data/music/index.js';
import type {
  AmbientLoop,
  AudioTerrain,
  OneShot,
  OrderAnswer,
  SoundBindings,
  VoiceCall,
} from '../data/types.js';
import { DEFAULT_UNIT_RESPONSES, gateResponse, type UnitResponses } from '../data/unit-responses.js';
import type { WeatherSoundInput } from '../data/weather/mix.js';
import {
  type AudioEngineOptions,
  type MapRecordingLoader,
  type NarrationCue,
  type NarrationRate,
  type NarrationState,
  type SoundPreloadReport,
  WebAudioEngine,
} from './engine/index.js';
import type { RandomFn } from './platform.js';

/** One frame's world state, handed to {@link SoundDriver.update} once per rendered frame. */
export interface SoundFrameInput {
  /** Every sim event since the last update (accumulate across all sim steps in the frame, not just the last tick). */
  readonly events: readonly SimEvent[];
  readonly snapshot: WorldSnapshot;
  readonly camera: Camera;
  readonly canvasW: number;
  readonly canvasH: number;
  /** The landscape grid, for the ambient layer; omit to skip ambient. */
  readonly terrain?: AudioTerrain;
  /** The local player slot - gates the life-event jingles to this player's own entities; omit → they
   *  never ring. */
  readonly localPlayer?: number;
  /** The local seat's tribe type id - picks the attack alert's voice pools and the nation's music; omit
   *  (a spectator) → the alert stays silent and the music is the map's. */
  readonly localTribe?: number;
  /** The viewer's fog-of-war visibility at a fractional tile - gates the settler animation cues (a
   *  settler hidden by the fog must not natter or hammer out of empty black). Omit → no fog. */
  readonly visibleTile?: (col: number, row: number) => boolean;
  /** Whether the viewer ever explored the ground at a fractional tile - gates the terrain beds and the
   *  object ambience. Omit → no fog. */
  readonly exploredTile?: (col: number, row: number) => boolean;
  /** Bumps whenever `exploredTile` may answer differently, so a still camera reuses its bed sampling. */
  readonly fogRevision?: number;
  /** The game clock is held (paused, or waiting on the network): the object ambience rolls nothing. */
  readonly paused?: boolean;
  /** The local settlement's standing, picking the map's own stems in its music rotation. Pulled only
   *  once a map has handed over its music, since the head-count behind it is an O(entities) read.
   *  Omit → the calm variant, which only a fight then moves. */
  readonly standingOf?: (snapshot: WorldSnapshot) => MusicStanding;
  /** The entity ids of the settlers and animals the renderer drew this frame, read only on a frame that
   *  advanced a game tick: the idle chatter and animal calls roll over them. Omit → no unprompted voices. */
  readonly drawnCreatures?: () => Iterable<number>;
}

/** A recording of the map played as its music, over and over. */
export interface RecordingMusic {
  /** The recording's asset id. */
  readonly recording: string;
}

/** The music a map authored (null when it names none) and what the pipeline rendered. */
export interface MusicMap {
  readonly music: MapMusic | RecordingMusic | null;
  /** A rule chose the music: it plays whatever source the player picked, as a recording always does. */
  readonly chosen?: boolean;
  readonly manifest: MusicManifest;
}

/** Standing for a frame that supplied none: no settlers counted, nobody hostile. */
const UNKNOWN_STANDING: MusicStanding = { population: 0, stance: 'neutral' };

/** {@link SoundDriver} construction options - the engine's platform/tuning seams. */
export interface SoundDriverOptions extends AudioEngineOptions {
  /** The [0,1) source of wav picks and chatter rolls - override in tests for determinism. Default
   *  `Math.random`. */
  readonly random?: RandomFn;
}

/**
 * The app-facing audio façade: per frame, turn the world state into playback. Every concern lives in its
 * own unit and this class only composes them - the pure decisions (which events sound, which beds loop)
 * in {@link directAudio}, how much of it the ear gets in the {@link OneShotArbiter}, and the Web Audio
 * playback in the {@link WebAudioEngine}. Settler action sounds
 * and voices ride one event path: the sim's `atomicSound` cue (an animation's authored sound frame) is
 * just another spatialised one-shot, so they come only from settlers actually working or talking on
 * screen.
 */
export class SoundDriver {
  /** Attacks and notice voices reported since the last frame. */
  private readonly alerts = new AlertDesk();
  private readonly engine: WebAudioEngine;
  private readonly random: RandomFn;
  private readonly arbiter: OneShotArbiter;
  private playlist: MusicPlaylist | null = null;
  /** What the player plays besides an interlude: the {@link playlist}, or a recording's loop. */
  private running: MusicSequence | null = null;
  /** The asset ids of the map's recordings, in the order a rule names one by its place. */
  private recordingIds: readonly string[] = [];
  /** A track played once in front of the {@link playlist}, which resumes after it. */
  private interlude: MusicInterlude | null = null;
  private mood: MusicMoodState = CALM_MOOD;
  /** What picks the playlist: the map's music, the player's choice of source and the local nation. */
  private musicMap: MusicMap | null = null;
  /** The music a rule chose last, kept for a map's music handed over after it. */
  private chosenMusic: Pick<MusicMap, 'music' | 'chosen'> | null = null;
  private musicSource: MusicSource = DEFAULT_MUSIC_SOURCE;
  private musicCulture: MusicCulture | null = null;
  /** Names the music {@link playlist} plays, so a rebuild that would pick the same keeps it going. */
  private playlistKey: string | null = null;
  /** The mood the last frame handed the playlist, so a rebuilt one opens on it instead of on calm. */
  private playlistMood: PlaylistMood | null = null;
  /** Orders given since the last frame, answered with their settlers' voices on that frame. */
  private responses: OrderAnswer[] = [];
  /** The selection taken since the last frame, acknowledged on that frame. */
  private selection: VoiceCall | undefined;
  /** The player's "unit responses" choice, which gates {@link respond} and {@link select}. */
  private unitResponses: UnitResponses = DEFAULT_UNIT_RESPONSES;
  /** The sim tick the last frame stood at, so a frame knows how many ticks to roll the chatter for. */
  private lastTick: number | null = null;
  /** The map's sounding objects that are no sim entity, for the object ambience. */
  private scenery: LandscapeSectors | undefined;
  /** The ambient beds' choice across frames. */
  private readonly bedMemory = new AmbientBedMemory();
  /** The object ambience's rolls, due on the audio clock since the last frame stood at `lastClock`. */
  private readonly landscapeRolls = new LandscapeRollClock();
  private lastClock: number | null = null;
  /** One-shot counts since construction, for {@link stats}. */
  private readonly counts = emptySoundStats();

  constructor(
    private readonly index: SoundIndex,
    private readonly bindings: SoundBindings,
    options: SoundDriverOptions = {},
  ) {
    const engine = new WebAudioEngine(options);
    this.engine = engine;
    this.random = options.random ?? Math.random;
    this.arbiter = new OneShotArbiter({
      random: this.random,
      now: engine.clock,
      playback: {
        clipLengthS: (file) => engine.clipLengthS(file),
        stop: (instance, cause) => {
          if (cause === 'steal') this.counts.stolen++;
          engine.stopOneShot(instance);
        },
      },
    });
  }

  close(): void {
    this.playlist = null;
    this.running = null;
    this.interlude = null;
    this.musicMap = null;
    this.engine.close();
  }

  /** One-shot counts since construction (see {@link SoundStatsView}); a live view, so copy what a later
   *  read is compared against. */
  get stats(): SoundStatsView {
    return this.counts;
  }

  /** Start/resume audio - call from inside a user gesture (first click/key) to satisfy autoplay policy. */
  resume(): Promise<void> {
    return this.engine.resume();
  }

  /** Whether the audio context is running (a gesture has started it). */
  get started(): boolean {
    return this.engine.started;
  }

  /** Decode the bank ahead of play in {@link preloadPlan} order, starting once a gesture has created
   *  the context; resolves with what the cache holds, or null when audio never starts or the driver
   *  closes first. */
  preload(): Promise<SoundPreloadReport | null> {
    const samples = preloadPlan(this.index, this.bindings).map(({ file, tier }) => ({
      file,
      pinned: PINNED_PRELOAD_TIERS.has(tier),
    }));
    return this.engine.preload(samples);
  }

  /** The page went to the background or came back (see {@link WebAudioEngine.setPageInBackground}). */
  setPageInBackground(inBackground: boolean): void {
    this.engine.setPageInBackground(inBackground);
  }

  /** The "sound in background" setting (see {@link WebAudioEngine.setPlayInBackground}). */
  setPlayInBackground(play: boolean): void {
    this.engine.setPlayInBackground(play);
  }

  /** The "jingles" setting: off silences the jingles for something done, never an alert. */
  setJinglesEnabled(on: boolean): void {
    this.arbiter.setCompletionJingles(on);
  }

  /** The "unit responses" setting: which of an order and a selection a settler's voice answers. */
  setUnitResponses(mode: UnitResponses): void {
    this.unitResponses = mode;
  }

  /** Fold the mix to mono (see {@link WebAudioEngine.setMono}). */
  setMono(mono: boolean): void {
    this.engine.setMono(mono);
  }

  /** Hand over the map's placed objects that are no sim entity; the object ambience keeps the ones
   *  with a sound. Call once per map. */
  setLandscapeScenery(objects: Iterable<SceneryObject>): void {
    this.scenery = scenerySectors(objects, (record) => this.index.landscapeAmbienceByRecord.has(record));
  }

  /** Mute/unmute (also stops ambient loops and music while muted). */
  setEnabled(enabled: boolean): void {
    this.engine.setEnabled(enabled);
  }

  /** Hand over the map's music: its playlist starts once audio is live, and each frame feeds it the
   *  mood. A rule's choice made before plays in its stead. Null stops the music. */
  setMusicMap(map: MusicMap | null): void {
    const chosen = this.chosenMusic;
    this.musicMap = map === null || chosen === null ? map : { ...map, ...chosen };
    if (map === null) this.interlude = null;
    this.mood = CALM_MOOD;
    this.playlistMood = null;
    this.playlistKey = null;
    this.refreshMusic();
  }

  /** The "music" setting: the map's own music or the local nation's, switched at once. */
  setMusicSource(source: MusicSource): void {
    this.musicSource = source;
    this.refreshMusic();
  }

  /** Play other music than the map lists, as a rule chose it, keeping the mood the frames fed; a choice
   *  that comes before the map's music is handed over waits for it. */
  setMapMusic(music: MusicMap['music'], chosen: boolean): void {
    this.chosenMusic = { music, chosen };
    const map = this.musicMap;
    if (map === null) return;
    this.musicMap = { ...map, music, chosen };
    this.refreshMusic();
  }

  /** Hand over the map's recordings: their asset ids in the order a rule names one by, and where their
   *  bytes are read. Call once per map; none for a world without a map. */
  setMapRecordings(ids: readonly string[], loader: MapRecordingLoader | null): void {
    this.recordingIds = ids;
    this.engine.setMapRecordings(loader);
  }

  /** Rebuild the music for the map, source and nation as they stand, unless it already plays that. */
  private refreshMusic(): void {
    const map = this.musicMap;
    const own = map?.music ?? null;
    if (own !== null && typeof own === 'object') {
      const key = `recording:${own.recording}`;
      if (key === this.playlistKey && this.running !== null) return;
      this.playlistKey = key;
      this.playlist = null;
      this.running = recordingLoop(own.recording);
    } else {
      const culture = this.musicCulture;
      const pools =
        map === null || culture === null ? null : (culturePools(map.manifest).get(culture) ?? null);
      const source = map?.chosen === true ? 'map' : this.musicSource;
      const music =
        map === null ? null : choosePlaylistMusic(source, mapVariantsFor(own, map.manifest), pools);
      const key = music === null ? null : music.source === 'map' ? `map:${own}` : `nation:${culture}`;
      if (key === this.playlistKey && this.playlist !== null) return;
      this.playlistKey = key;
      this.playlist =
        map === null || music === null ? null : new MusicPlaylist(music, map.manifest, this.random);
      this.running = this.playlist;
      if (this.playlistMood !== null) this.playlist?.update(this.playlistMood);
    }
    if (this.interlude?.playing === true && map !== null) {
      this.interlude.follow(this.running);
      return;
    }
    this.interlude = null;
    this.engine.setMusic(this.running);
  }

  /** Play `track` once, crossfading from the running music, which carries on after it. While sound is
   *  off nothing is queued, and a call while the last interlude still plays leaves it running. */
  playInterlude(track: MusicTrack): void {
    if (!this.engine.audible || this.interlude?.playing === true) return;
    this.interlude = new MusicInterlude(track, this.running);
    this.engine.setMusic(this.interlude, true);
  }

  /** Play `music` one pass, crossfading from the running music, which carries on after it, as a rule's
   *  music played once does; it takes over from an interlude still playing. A piece the manifest renders
   *  nothing of, or a world without music, plays nothing. */
  playMusicOnce(music: MapMusic | RecordingMusic): void {
    const manifest = this.musicMap?.manifest;
    if (!this.engine.audible || manifest === undefined) return;
    const track = typeof music === 'object' ? recordingTrack(music.recording) : pieceTrack(music, manifest);
    if (track === null) return;
    this.interlude = new MusicInterlude(track, this.running);
    this.engine.setMusic(this.interlude, true);
  }

  /** Set the mixer's slider positions. */
  setVolumes(volumes: MixerVolumes): void {
    this.engine.setVolumes(volumes);
  }

  /** The `?sounds` gallery's frame: `shots` pass the arbiter as a game frame's would, `ambient` is the
   *  full set of beds to loop, and the world sounds as the camera at `cameraScale` hears it. */
  audition(shots: readonly OneShot[], ambient: readonly AmbientLoop[], cameraScale: number): void {
    this.engine.setCameraScale(cameraScale);
    if (!this.engine.audible) return;
    this.engine.apply({ oneShots: this.decide(shots, this.engine.clock), ambient });
  }

  /** The `?sounds` gallery's music: play `sequence` in place of any map's, or stop for null. */
  auditionMusic(sequence: MusicSequence | null): void {
    this.musicMap = null;
    this.interlude = null;
    this.playlist = null;
    this.running = null;
    this.playlistKey = null;
    this.engine.setMusic(sequence);
  }

  /** The decoded length of `file` in seconds, or undefined until it has loaded. */
  clipLengthS(file: string): number | undefined {
    return this.engine.clipLengthS(file);
  }

  /** Once per rendered frame, after the render advanced its weather: the conditions on screen and the
   *  game seconds they advanced by (frozen while paused, so no new thunder rolls; the rain bed keeps
   *  sounding). Null conditions fade the weather out. */
  updateWeather(conditions: WeatherSoundInput | null, gameSeconds: number): void {
    this.engine.applyWeather(conditions, gameSeconds);
  }

  /** A notification arrived (a message card, a chat line, a player coming or going): ring its cue now.
   *  With `rateKey` (a message type), that key rings at most once per notice interval. */
  notify(notification: NotificationCue, rateKey?: string): void {
    if (!this.engine.audible) return;
    this.engine.fire(this.decide([notificationShot(notification, rateKey)], this.engine.clock));
  }

  /** The local seat was hit: the next frame, which knows the camera, decides whether the alert sounds. */
  alertAttack(report: AttackReport): void {
    if (this.engine.audible) this.alerts.reportAttack(report);
  }

  /** A settler's new notice speaks in its own voice on the next frame, once per notice interval. */
  noticeVoice(voice: NoticeVoice, settler: number): void {
    if (this.engine.audible) this.alerts.speak(voice, settler);
  }

  /** The graphics "Weather" switch (live). */
  setWeatherEnabled(enabled: boolean): void {
    this.engine.setWeatherEnabled(enabled);
  }

  /** Play the clip that previews `bus` for its slider ({@link busPreviewShot}); a bus without one is
   *  silent. */
  previewBus(bus: SoundBus): void {
    const shot = busPreviewShot(bus);
    if (shot === null || !this.engine.audible) return;
    this.engine.fire(this.decide([shot], this.engine.clock));
  }

  /** Speak a briefing page's narration as `cue` says, cutting the one still speaking; settles false
   *  when the clip is refused (see {@link WebAudioEngine.playNarration}). */
  narrate(clip: Uint8Array, cue: NarrationCue = {}): Promise<boolean> {
    return this.engine.playNarration(clip, cue);
  }

  /** Narration can speak: sound is on. */
  narrationAvailable(): boolean {
    return this.engine.narrationAvailable;
  }

  pauseNarration(): void {
    this.engine.pauseNarration();
  }

  resumeNarration(): void {
    this.engine.resumeNarration();
  }

  seekNarration(atS: number): void {
    this.engine.seekNarration(atS);
  }

  narrationState(): NarrationState {
    return this.engine.narrationState();
  }

  /** Speak the narration at `rate`, the line still speaking included. */
  setNarrationRate(rate: NarrationRate): void {
    this.engine.setNarrationRate(rate);
  }

  /** Fade out the briefing narration still speaking. */
  stopNarration(): void {
    this.engine.stopNarration();
  }

  /** Hold the music silent until the returned release (see {@link WebAudioEngine.silenceMusic}). */
  silenceMusic(): () => void {
    return this.engine.silenceMusic();
  }

  /** Play a GUI cue now, from the input event itself: a button press confirms, a cancelled tool fails. */
  cue(cue: UiCue): void {
    if (!this.engine.audible) return;
    this.engine.fire(this.decide([uiCueShot(cue)], this.engine.clock));
  }

  /** The settlers the player just ordered answer as a group on the next frame, which knows where they
   *  stand and what they sound like; a "unit responses" choice that silences orders plays only the
   *  order's fallback cue. */
  respond(answer: OrderAnswer): void {
    this.responses.push(gateResponse(answer, this.unitResponses, 'order'));
  }

  /** The selection the player just took is acknowledged on the next frame by one member's voice, or by
   *  the call's fallback cue (always, while "unit responses" is off); a later selection in the same
   *  frame replaces it. */
  select(call: VoiceCall): void {
    this.selection = gateResponse(call, this.unitResponses, 'selection');
  }

  /** Decide + play one frame of audio from the current world state. */
  update(input: SoundFrameInput): void {
    const responses = this.responses;
    this.responses = [];
    const selection = this.selection;
    this.selection = undefined;
    const ticks = this.lastTick === null ? 0 : Math.max(0, input.snapshot.tick - this.lastTick);
    this.lastTick = input.snapshot.tick;
    // Before the audibility gate, so a muted spell rolls nothing on unmute.
    const clock = this.engine.clock;
    const elapsedS = this.lastClock === null || input.paused === true ? 0 : clock - this.lastClock;
    this.lastClock = clock;
    const landscapeRolls = this.landscapeRolls.advance(elapsedS);
    // Before the audibility gate, so a camera zoomed while muted is already in the mix on unmute.
    this.engine.setCameraScale(input.camera.scale);
    // Suspended (no gesture yet) or muted: the engine would drop the frame unheard, so don't pay the
    // director decision work at all. A report queued before a mute would ring stale on unmute.
    if (!this.engine.audible) {
      this.alerts.clear();
      return;
    }
    // Optionals are spread in only when present - `exactOptionalPropertyTypes` forbids passing `undefined`.
    const frame = directAudio({
      events: input.events,
      snapshot: input.snapshot,
      camera: input.camera,
      canvasW: input.canvasW,
      canvasH: input.canvasH,
      index: this.index,
      bindings: this.bindings,
      responses,
      ...(selection !== undefined ? { selection } : {}),
      clipLengthS: (file) => this.engine.clipLengthS(file),
      ...(input.drawnCreatures !== undefined
        ? { chatter: { drawn: input.drawnCreatures, ticks, random: this.random } }
        : {}),
      ...(input.terrain !== undefined ? { terrain: input.terrain } : {}),
      beds: {
        now: this.engine.clock,
        memory: this.bedMemory,
        ...(input.fogRevision !== undefined ? { fogRevision: input.fogRevision } : {}),
      },
      landscape: {
        rolls: landscapeRolls,
        random: this.random,
        ...(this.scenery !== undefined ? { scenery: this.scenery } : {}),
      },
      ...(input.localPlayer !== undefined ? { localPlayer: input.localPlayer } : {}),
      ...(input.visibleTile !== undefined ? { visibleTile: input.visibleTile } : {}),
      ...(input.exploredTile !== undefined ? { exploredTile: input.exploredTile } : {}),
      ...(musicIntensity(this.mood) === 'tense' ? { tense: true } : {}),
    });
    const now = this.engine.clock;
    const alerts = this.alerts.take(input, input.snapshot, this.index, this.bindings, now, input.localTribe);
    const oneShots = alerts.length === 0 ? frame.oneShots : [...frame.oneShots, ...alerts];
    this.counts.frames++;
    this.engine.apply({ ...frame, oneShots: this.decide(oneShots, now) });
    for (const shot of recordingShots(input.events, this.recordingIds, input))
      this.engine.playRecording(shot);
    this.updateMusic(input);
  }

  /** The arbiter's decision on `shots`, counted per lane on the way in and out. */
  private decide(shots: readonly OneShot[], now: number): OneShot[] {
    countShots(this.counts.offered, shots);
    const started = this.arbiter.decide(shots, now);
    countShots(this.counts.started, started);
    return started;
  }

  /** Feed the playlist this frame's mood; the playlist says whether the change moves the player. */
  private updateMusic(input: SoundFrameInput): void {
    const culture =
      input.localTribe === undefined ? null : (this.index.musicCultureByTribe.get(input.localTribe) ?? null);
    if (culture !== this.musicCulture) {
      this.musicCulture = culture;
      this.refreshMusic();
    }
    const playlist = this.playlist;
    if (playlist === null) return;
    const standing = input.standingOf?.(input.snapshot) ?? UNKNOWN_STANDING;
    this.mood = nextMusicMood(this.mood, {
      events: input.events,
      snapshot: input.snapshot,
      standing,
      ...(input.localPlayer !== undefined ? { localPlayer: input.localPlayer } : {}),
    });
    this.playlistMood = {
      intensity: musicIntensity(this.mood),
      stance: standing.stance,
      wealthy: this.mood.wealthy,
    };
    // An interlude holds the player; the playlist follows the mood meanwhile and resumes on it.
    const transition = playlist.update(this.playlistMood);
    if (transition !== 'none' && this.interlude?.playing !== true) this.engine.transitionMusic(transition);
  }
}
