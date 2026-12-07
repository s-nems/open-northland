import {
  cueLoops,
  cuePlaySeconds,
  type MusicCue,
  type MusicSequence,
  type MusicTiming,
  passBoundaryAfter,
  recordingOfFile,
} from '../../data/music/index.js';
import type { FetchBytes } from '../platform.js';
import { CLICK_FREE_RAMP_S } from './ramps.js';

/**
 * The music half of playback: it plays a sequence's cues one after another, each for its passes of
 * the region the pipeline published (the music stage owns the evidence for why segments repeat
 * seamlessly), at the track's levelling gain, ending on its fade and the next cue's silence. The menu
 * hands it a fixed rotation, a map its playlist.
 */

/**
 * Replacing the music: the original starts the new segment immediately as the primary segment and
 * lets the old one's note releases and reverb ring under it (original behavior: no wait for a
 * segment boundary). A rendered file cannot ring its tail out, so a short fade stands in for it. A
 * mood cut-in opens the new cue under that fade, at its own rise; a new sequence, such as the map's
 * after the menu's, waits for the fade and its gap.
 */
export const MUSIC_SWITCH_TIMING: MusicTiming = { fadeS: 1.5, gapS: 0, fadeInS: 0 };

/** Muting or tearing down: the original stops at once and lets the tail ring; the same stand-in fade. */
export const MUSIC_STOP_FADE_S = 1.5;

/**
 * Decoded tracks kept beyond the playing one (and one loading for a cue): the sequence's standby if
 * it has one, otherwise the track played last, which a mood flip returns to. The sequence's upcoming
 * track is kept on top of these, so a nation's back-to-back handover holds three. A rendered track holds
 * two passes, up to about 254 s, so each decodes to as much as 98 MB of stereo float at 48 kHz.
 */
export const SPARE_DECODED_TRACKS = 1;

/**
 * Seconds before a cue's end fade begins that its sequence's standby starts to load, so a map boot
 * fetches only the cue it plays. Approximation: covers the largest rendered track (about 3.1 MB) at
 * about 1 Mbit/s plus its decode. A mood change asks for the standby at once.
 */
export const STANDBY_PREFETCH_LEAD_S = 30;

/** Seconds after a cue opens that its standby loads at the latest, so a map's music, one cue looped
 *  for the whole game, still has its fight stem decoded before a fight. Approximation. */
export const STANDBY_PREFETCH_LATEST_S = 30;

const MS_PER_S = 1000;

/** Runs `task` after `delayS` seconds and returns its cancel. */
export type MusicScheduler = (delayS: number, task: () => void) => () => void;

const wallClockScheduler: MusicScheduler = (delayS, task) => {
  const timer = setTimeout(task, delayS * MS_PER_S);
  return () => clearTimeout(timer);
};

interface PlayingCue {
  readonly cue: MusicCue;
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
  /** The track's levelling gain as a linear factor. */
  readonly level: number;
  readonly bufferS: number;
  /** Context time the source becomes audible; before it, the cue is still waiting out its silence. */
  readonly startsAt: number;
  /** Context time the cue's rise from silence reaches its level. */
  readonly risenAt: number;
  /** Context time the cue reaches silence and stops, earlier than {@link fullEndsAt} while a pass-end
   *  handover is pending. */
  endsAt: number;
  /** Context time the cue ends after all its passes. */
  readonly fullEndsAt: number;
}

export class MusicPlayer {
  private current: PlayingCue | null = null;
  /** The sequence the latest {@link play} asked for; null after a stop. */
  private sequence: MusicSequence | null = null;
  /** A cue's load is in flight. */
  private loading = false;
  /** Set once the sequence offered nothing playable, so re-asserting it does nothing. */
  private unplayable = false;
  /** Bumped by every play, interruption and stop; an async load only installs itself if it still holds
   *  the last stamp, so overlapping loads cannot install two sources. */
  private generation = 0;
  /** file → decoded buffer, most-recently-used last. */
  private readonly buffers = new Map<string, AudioBuffer>();
  /** file → its fetch and decode in flight, so a cut-in onto a prefetching track waits for that one. */
  private readonly pending = new Map<string, Promise<AudioBuffer | null>>();
  /** The file a cue is loading for, kept decoded alongside the playing one. */
  private cueLoading: string | null = null;
  /** The running sequence's standby file, the spare kept decoded ahead of the others. */
  private standby: string | null = null;
  /** Files whose fetch/decode failed, so no sequence makes the player fetch one twice. A failed file
   *  also leaves its sequence through `drop`, for that sequence's lifetime. */
  private readonly failed = new Set<string>();
  /** Context time the last cue faded out reaches silence. A fade outlives {@link current}, so this is
   *  what a later handover has to wait for rather than opening over an audible tail. */
  private silentUntil = 0;
  /** Cancels the running cue's scheduled standby prefetch. */
  private cancelPrefetch: (() => void) | null = null;
  /** The track the sequence's next cue plays if the mood holds, kept decoded beside the standby so a
   *  back-to-back handover does not wait on a fetch. */
  private upcoming: string | null = null;
  private cancelUpcoming: (() => void) | null = null;

  constructor(
    private readonly ctx: AudioContext,
    /** The node tracks play into (the engine's music bus). */
    private readonly out: AudioNode,
    /** URL prefix the music files are served under (a file path is appended). */
    private readonly baseUrl: string,
    private readonly fetchBytes: FetchBytes,
    /** Playback gate, re-checked when an async load lands (a mute can arrive while a track is in flight). */
    private readonly canPlay: () => boolean,
    /** Wakes the standby prefetch; the audio clock has no timer of its own. A suspended context only
     *  makes the prefetch early. */
    private readonly schedule: MusicScheduler = wallClockScheduler,
    /** Decodes a recording of the map a track names (`recordingOfFile`); null for one that fails. */
    private readonly recording: (asset: string) => Promise<AudioBuffer | null> = async () => null,
  ) {}

  /** Play `sequence` from its next cue, fading out whatever else plays, its first cue opening under
   *  that fade when `crossfade`; re-asserting the running sequence keeps it going. Null stops. */
  play(sequence: MusicSequence | null, crossfade = false): void {
    if (sequence === null) {
      if (this.sequence !== null || this.current !== null) this.stop();
      return;
    }
    if (sequence === this.sequence && (this.current !== null || this.loading || this.unplayable)) return;
    this.sequence = sequence;
    this.unplayable = false;
    this.switchNow(crossfade);
  }

  /** Cut over to the sequence's next cue now, opening it under the running one's fade. */
  interrupt(): void {
    if (this.sequence === null) return;
    this.prefetchStandbyNow();
    this.switchNow(true);
  }

  /** End the running cue at its next pass boundary that leaves room for its fade, rather than after
   *  all its passes, but no later than `maxWaitS` from now; the sequence's next cue follows as usual,
   *  decoded meanwhile. A cue not sounding yet is replaced. */
  endAtPassEnd(maxWaitS = Number.POSITIVE_INFINITY): void {
    this.prefetchStandbyNow();
    this.prefetchUpcomingNow();
    const playing = this.current;
    const now = this.ctx.currentTime;
    if ((playing === null && this.loading) || (playing !== null && playing.startsAt > now)) {
      this.interrupt();
      return;
    }
    if (playing === null) return;
    const { cue, gain, level, risenAt, source } = playing;
    const boundary = passBoundaryAfter(cue.track, playing.bufferS, playing.startsAt, now + cue.fadeS);
    const endsAt = Math.min(boundary, now + Math.max(cue.fadeS, maxWaitS));
    if (endsAt >= playing.endsAt) return;
    // Before this fade the cue's own end fade has not begun either, so it sits at its level.
    scheduleEnd(gain.gain, level, now, risenAt, endsAt, cue.fadeS);
    playing.endsAt = endsAt;
    source.stop(endsAt);
  }

  /**
   * Keep the running cue: a pending pass-end handover is called off and the cue plays all its passes;
   * a cue still loading is kept as well. A cue already fading toward that handover, or one waiting out
   * its silence, cannot be kept, so the sequence's next cue cuts in instead.
   */
  keepOrInterrupt(): void {
    this.prefetchStandbyNow();
    const playing = this.current;
    const now = this.ctx.currentTime;
    if (playing === null && this.loading) return;
    if (playing === null || playing.startsAt > now || now >= playing.endsAt - playing.cue.fadeS) {
      this.interrupt();
      return;
    }
    if (playing.endsAt === playing.fullEndsAt) return;
    scheduleEnd(
      playing.gain.gain,
      playing.level,
      now,
      playing.risenAt,
      playing.fullEndsAt,
      playing.cue.fadeS,
    );
    playing.endsAt = playing.fullEndsAt;
    playing.source.stop(playing.fullEndsAt); // the last stop call is the one that applies
  }

  /** Fade out and drop the running cue (mute / teardown); the sequence is forgotten. */
  stop(): void {
    this.sequence = null;
    this.loading = false;
    this.unplayable = false;
    this.generation++;
    this.fadeOutCurrent(MUSIC_STOP_FADE_S);
  }

  /** Fade the running cue out and open the sequence's next one, skipping its silence: under the fade
   *  when `overlap`, otherwise once every fading tail, this one's or an earlier stop's, is silent. */
  private switchNow(overlap: boolean): void {
    this.generation++;
    this.fadeOutCurrent(MUSIC_SWITCH_TIMING.fadeS);
    const now = this.ctx.currentTime;
    const waits = !overlap && this.silentUntil > now;
    this.startNext(waits ? this.silentUntil + MUSIC_SWITCH_TIMING.gapS : now, false);
  }

  /** Load and schedule the sequence's next cue to open at `openAfter`, plus its silence when asked. */
  private startNext(openAfter: number, withSilence: boolean): void {
    let cue = this.sequence?.next() ?? null;
    // A file that failed earlier, under this sequence or another, leaves it before it is fetched again.
    // Each drop removes a file, so this ends; a sequence offering the file it just dropped is done.
    let dropped: string | null = null;
    while (cue !== null && this.failed.has(cue.track.file) && cue.track.file !== dropped) {
      dropped = cue.track.file;
      this.sequence?.drop(dropped);
      cue = this.sequence?.next() ?? null;
    }
    if (cue === null || this.failed.has(cue.track.file)) {
      // Nothing playable is left. Hold the sequence rather than forgetting it, so the next re-assert
      // of the same one returns early instead of pulling from it frame after frame.
      this.loading = false;
      this.unplayable = true;
      return;
    }
    this.start(cue, openAfter + (withSilence ? cue.gapBeforeS : 0), this.generation);
  }

  /** Silence the running cue, recording in {@link silentUntil} when it stops being audible. */
  private fadeOutCurrent(fadeS: number): void {
    this.unschedulePrefetch();
    this.unscheduleUpcoming();
    const now = this.ctx.currentTime;
    const playing = this.current;
    if (playing === null) return;
    this.current = null;
    // A cue still waiting out its silence was never heard; drop it rather than fade silence.
    const silentAt = playing.startsAt > now ? now : Math.min(now + fadeS, playing.endsAt);
    // Read the live level before cancelling: cancelling first drops the ramp event this anchor is
    // meant to capture, which would restart the fade from full gain.
    const level = playing.gain.gain.value;
    playing.gain.gain.cancelScheduledValues(now);
    playing.gain.gain.setValueAtTime(level, now);
    if (silentAt > now) playing.gain.gain.linearRampToValueAtTime(0, silentAt);
    try {
      playing.source.stop(silentAt);
    } catch {
      // Already stopped - nothing to do.
    }
    this.silentUntil = Math.max(this.silentUntil, silentAt);
  }

  private async load(file: string): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(file);
    if (cached !== undefined) {
      this.buffers.delete(file); // re-insert as most recent
      this.buffers.set(file, cached);
      return cached;
    }
    if (this.failed.has(file)) return null;
    const inFlight = this.pending.get(file);
    if (inFlight !== undefined) return inFlight;
    const loading = this.fetchAndDecode(file).finally(() => this.pending.delete(file));
    this.pending.set(file, loading);
    return loading;
  }

  private async fetchAndDecode(file: string): Promise<AudioBuffer | null> {
    let buffer: AudioBuffer;
    try {
      buffer = await this.decodeTrack(file);
    } catch (err) {
      this.failed.add(file); // remember the failure - a re-play must not re-fetch
      // Silence is what a missing track sounds like either way, so say which file went missing.
      console.warn(`[audio] music track ${file} failed to load: ${String(err)}`);
      return null;
    }
    this.buffers.set(file, buffer);
    this.trimBuffers(file);
    return buffer;
  }

  private async decodeTrack(file: string): Promise<AudioBuffer> {
    const asset = recordingOfFile(file);
    if (asset !== null) {
      const recorded = await this.recording(asset);
      if (recorded === null) throw new Error('the map holds no such recording');
      return recorded;
    }
    // A file naming an absolute path is an app asset rather than a rendered track under the base.
    const url = file.startsWith('/') ? file : this.baseUrl + file;
    return this.ctx.decodeAudioData(await this.fetchBytes(url));
  }

  /** Forget decoded tracks, oldest first, down to the ones in use and {@link SPARE_DECODED_TRACKS}
   *  spares, the standby first among them. `landed` has just decoded and counts as in use. */
  private trimBuffers(landed: string | null): void {
    const inUse = new Set([landed, this.cueLoading, this.current?.cue.track.file]);
    const spares = [...this.buffers.keys()].filter((file) => !inUse.has(file));
    const kept = new Set<string>();
    if (this.standby !== null && spares.includes(this.standby)) kept.add(this.standby);
    if (this.upcoming !== null && spares.includes(this.upcoming)) kept.add(this.upcoming);
    for (let i = spares.length - 1; i >= 0 && kept.size < SPARE_DECODED_TRACKS; i--) {
      const file = spares[i];
      if (file !== undefined) kept.add(file);
    }
    for (const file of spares) if (!kept.has(file)) this.buffers.delete(file);
  }

  /** Decode the sequence's standby track once `playing` nears its end fade, so cutting over to it
   *  then does not wait on a fetch, without competing with a boot's other loads. */
  private schedulePrefetch(playing: PlayingCue): void {
    this.unschedulePrefetch();
    this.standby = this.sequence?.standby?.()?.file ?? null;
    if (this.standby === null) return;
    const prefetchAt = Math.min(
      playing.endsAt - playing.cue.fadeS - STANDBY_PREFETCH_LEAD_S,
      playing.startsAt + STANDBY_PREFETCH_LATEST_S,
    );
    this.cancelPrefetch = this.schedule(Math.max(0, prefetchAt - this.ctx.currentTime), () => {
      this.cancelPrefetch = null;
      if (this.current === playing) this.prefetchStandbyNow();
    });
  }

  private unschedulePrefetch(): void {
    this.cancelPrefetch?.();
    this.cancelPrefetch = null;
  }

  /** Decode the sequence's upcoming track once `playing` is within the lead of its end fade, so the
   *  next cue opens on it as soon as this one has faded. */
  private scheduleUpcoming(playing: PlayingCue): void {
    this.unscheduleUpcoming();
    const sequence = this.sequence;
    const track = sequence?.upcoming?.() ?? null;
    this.upcoming = track?.file ?? null;
    if (sequence === null || track === null) return;
    const loadAt = playing.endsAt - playing.cue.fadeS - STANDBY_PREFETCH_LEAD_S;
    this.cancelUpcoming = this.schedule(Math.max(0, loadAt - this.ctx.currentTime), () => {
      this.cancelUpcoming = null;
      if (this.current === playing) this.prefetchUpcomingNow();
    });
  }

  /** Decode the sequence's upcoming track now, as it stands after a mood change. */
  private prefetchUpcomingNow(): void {
    this.unscheduleUpcoming();
    if (this.ctx.state === 'closed') return;
    const sequence = this.sequence;
    const track = sequence?.upcoming?.() ?? null;
    this.upcoming = track?.file ?? null;
    if (sequence === null || track === null) return;
    void this.load(track.file).then((buffer) => {
      if (buffer === null) sequence.drop(track.file);
    });
  }

  private unscheduleUpcoming(): void {
    this.cancelUpcoming?.();
    this.cancelUpcoming = null;
  }

  /** Decode the sequence's standby track ahead; a cut-in onto it waits on this load. A closed
   *  context fails every decode, which would drop the standby from the shared sequence for good. */
  private prefetchStandbyNow(): void {
    this.unschedulePrefetch();
    if (this.ctx.state === 'closed') return;
    const sequence = this.sequence;
    const track = sequence?.standby?.() ?? null;
    this.standby = track?.file ?? null;
    if (sequence === null || track === null) return;
    void this.load(track.file).then((buffer) => {
      if (buffer === null) sequence.drop(track.file);
    });
  }

  private start(cue: MusicCue, openAt: number, generation: number): void {
    const { track } = cue;
    const sequence = this.sequence;
    this.loading = true;
    this.cueLoading = track.file;
    void this.load(track.file).then((buffer) => {
      // A track that cannot load leaves the sequence that offered it, even when a newer request
      // superseded the load, so the sequence never offers it again.
      if (buffer === null) sequence?.drop(track.file);
      if (this.cueLoading === track.file) this.cueLoading = null;
      if (generation !== this.generation) return; // a newer play/interrupt/stop superseded this load
      this.loading = false;
      if (buffer === null) {
        this.startNext(openAt, false);
        return;
      }
      if (!this.canPlay()) {
        // Dropped without a stop() (context suspended externally): forget the sequence so a later
        // resume re-assert starts it again instead of hitting the already-playing early return.
        this.sequence = null;
        return;
      }
      const startsAt = Math.max(this.ctx.currentTime, openAt);
      const playS = cuePlaySeconds(track, cue.passes, buffer.duration);
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      const gain = this.ctx.createGain();
      source.connect(gain).connect(this.out);
      const level = 10 ** (track.gainDb / 20);
      const risenAt = startsAt + Math.max(CLICK_FREE_RAMP_S, cue.fadeInS);
      const playing: PlayingCue = {
        cue,
        source,
        gain,
        level,
        bufferS: buffer.duration,
        startsAt,
        risenAt,
        endsAt: startsAt + playS,
        fullEndsAt: startsAt + playS,
      };
      source.onended = (): void => {
        // Before the generation guard: a superseded cue is exactly the one whose nodes would
        // otherwise stay connected to the music bus for the rest of the session.
        source.disconnect();
        gain.disconnect();
        if (generation !== this.generation || this.current !== playing) return; // stopped or superseded
        this.current = null;
        this.silentUntil = Math.max(this.silentUntil, playing.endsAt);
        this.startNext(Math.max(this.ctx.currentTime, playing.endsAt), true);
      };
      if (cueLoops(track, cue.passes, buffer.duration)) {
        source.loop = true;
        source.loopStart = track.loopStartS;
        source.loopEnd = Math.min(track.loopEndS, buffer.duration);
      }
      gain.gain.setValueAtTime(0, startsAt);
      gain.gain.linearRampToValueAtTime(level, risenAt);
      // Land on silence at the last sample played, so nothing is cut mid-level.
      gain.gain.setValueAtTime(level, Math.max(risenAt, playing.endsAt - cue.fadeS));
      gain.gain.linearRampToValueAtTime(0, playing.endsAt);
      source.start(startsAt, 0, playS);
      this.current = playing;
      this.trimBuffers(null);
      this.schedulePrefetch(playing);
      this.scheduleUpcoming(playing);
    });
  }
}

/** Hold `param` at `level` from `now`, then fade it to silence over the `fadeS` before `endsAt`,
 *  replacing whatever end was scheduled. A cue still rising toward `risenAt` keeps rising, cut short
 *  where the fade has to begin. */
function scheduleEnd(
  param: AudioParam,
  level: number,
  now: number,
  risenAt: number,
  endsAt: number,
  fadeS: number,
): void {
  // Read the live level before cancelling, which drops the rise this anchor continues.
  const live = param.value;
  param.cancelScheduledValues(now);
  const fadeFrom = Math.max(now, endsAt - fadeS);
  let peak = level;
  if (now < risenAt) {
    param.setValueAtTime(live, now);
    const riseEnd = Math.min(risenAt, fadeFrom);
    peak = live + ((level - live) * (riseEnd - now)) / (risenAt - now);
    param.linearRampToValueAtTime(peak, riseEnd);
  } else {
    param.setValueAtTime(level, now);
  }
  param.setValueAtTime(peak, fadeFrom);
  param.linearRampToValueAtTime(0, endsAt);
}
