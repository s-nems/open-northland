import { describe, expect, it } from 'vitest';
import { JINGLE_DUCK_FULL_DB } from '../../../src/data/bank/bindings.js';
import {
  CALM_RETURN_MAX_WAIT_S,
  DEFAULT_VOLUMES,
  MENU_MUSIC_TIMING,
  MUSIC_DUCK_RAMP_S,
  MUSIC_SWITCH_TIMING,
  type MusicCue,
  type MusicSequence,
  type MusicTrack,
  musicBusGain,
  parseMusicManifest,
  TENSE_FADE_IN_S,
  trackRotation,
  WebAudioEngine,
} from '../../../src/index.js';
import {
  FakeContext,
  type FakeGain,
  type FakeSource,
  flush,
  servingSoundBanks,
} from '../../support/fake-audio.js';
import { mixerGraph } from '../../support/mixer-graph.js';
import { manifestDocument, musicTrack } from '../../support/music-manifest.js';

/**
 * The music path end to end minus the browser: the manifest parse, and the engine's music bus +
 * player (a cue's passes through the seamless loop region, the levelling gain, cut-ins and pass-end
 * handovers, the rotation's advance, mute/resume reconciliation, memoised failed load, volume curves,
 * the jingle duck). Which cue comes next is covered in `music-playlist`.
 */

/** The fake serves a 4-byte buffer, and one fetched byte decodes to one second. */
const TRACK_S = 4;

/** A 4 s file whose first pass ends at 2 s, so a cue's pass boundaries fall at 2, 4, 6... */
const TRACK = musicTrack('theme_viking_neutral');
const ATTACK = musicTrack('attack_arabs');
describe('music manifest', () => {
  /** Why a document was rejected, or null when it parsed. */
  const rejection = (raw: unknown): string | null => {
    const read = parseMusicManifest(raw);
    return read.manifest === null ? read.rejected : null;
  };

  it('reads only the layout this build writes, so stale content is silent rather than misread', () => {
    const document = manifestDocument({ theme_viking_neutral: TRACK });
    expect(parseMusicManifest(document).manifest?.tracks.theme_viking_neutral).toEqual(TRACK);
    expect(rejection({ ...document, version: document.version - 1 })).toEqual(expect.any(String));
    expect(rejection({ tracks: document.tracks })).toEqual(expect.any(String));
  });
});

interface Harness {
  readonly engine: WebAudioEngine;
  readonly ctx: FakeContext;
  readonly fetched: string[];
}

function makeEngine(opts: { failFetch?: boolean; failFile?: string; trackS?: number } = {}): Harness {
  const ctx = new FakeContext();
  const fetched: string[] = [];
  const engine = new WebAudioEngine({
    createContext: () => ctx as unknown as AudioContext,
    fetchBytes: servingSoundBanks(async (url) => {
      fetched.push(url);
      if (opts.failFetch || (opts.failFile !== undefined && url.endsWith(opts.failFile))) {
        throw new Error('missing track');
      }
      return new ArrayBuffer(opts.trackS ?? TRACK_S);
    }),
  });
  return { engine, ctx, fetched };
}

const PASSES = 3;
const FADE_S = 1;
const GAP_S = 10;

/** Hands out cues of `tracks` in turn, each with the same passes, silence and fades, until dropped. */
function cues(
  tracks: readonly MusicTrack[],
  passes = PASSES,
  fadeInS = 0,
): MusicSequence & { readonly dropped: string[] } {
  const dropped: string[] = [];
  let at = 0;
  return {
    dropped,
    next(): MusicCue | null {
      const live = tracks.filter((track) => !dropped.includes(track.file));
      const track = live[at++ % Math.max(1, live.length)];
      return track === undefined ? null : { track, passes, gapBeforeS: GAP_S, fadeInS, fadeS: FADE_S };
    },
    drop(file) {
      dropped.push(file);
    },
  };
}

/** The fade gain a source plays through. */
const gainOf = (source: FakeSource): FakeGain => source.connectedTo[0] as FakeGain;

describe('WebAudioEngine music', () => {
  it('plays a cue’s passes through the loop region into the music bus', async () => {
    const { engine, ctx, fetched } = makeEngine();
    await engine.resume();
    engine.setMusic(cues([TRACK]));
    await flush();
    expect(fetched).toEqual(['/music/theme_viking_neutral.ogg']);
    const source = ctx.sources[0] as FakeSource;
    expect(source.started).toBe(true);
    // The first pass, then the published region repeated: the way the original repeats a segment.
    expect(source.loop).toBe(true);
    expect(source.loopStart).toBe(TRACK.loopStartS);
    expect(source.loopEnd).toBe(TRACK.loopEndS);
    const loopS = TRACK.loopEndS - TRACK.loopStartS;
    expect(source.playsForS).toBe(TRACK.loopStartS + (PASSES - 1) * loopS);
    // source → fade gain → music bus → jingle duck → voice duck → master.
    const fade = gainOf(source);
    const { master, buses, duck } = mixerGraph(ctx);
    const musicBus = buses.music;
    expect(fade.connectedTo[0]).toBe(musicBus);
    expect(musicBus.gain.value).toBeCloseTo(musicBusGain(DEFAULT_VOLUMES.music), 5);
    expect(musicBus.connectedTo[0]).toBe(duck);
    const voiceDuck = duck.connectedTo[0] as FakeGain;
    expect(voiceDuck.connectedTo[0]).toBe(master);
  });

  it('starts music requested before the unlocking gesture on resume()', async () => {
    const { engine, ctx } = makeEngine();
    engine.setMusic(cues([TRACK]));
    await flush();
    expect(ctx.sources).toHaveLength(0); // still suspended - nothing plays
    await engine.resume();
    await flush();
    expect(ctx.sources).toHaveLength(1);
  });

  it('opens the next cue after its silence once the running one plays out', async () => {
    const { engine, ctx, fetched } = makeEngine();
    await engine.resume();
    engine.setMusic(cues([TRACK, ATTACK]));
    await flush();
    const first = ctx.sources[0] as FakeSource;
    expect(first.startedAt).toBe(0); // the opening cue skips its silence
    first.onended?.();
    await flush();
    expect(fetched.at(-1)).toBe('/music/attack_arabs.ogg');
    const endsAt = first.playsForS ?? 0;
    expect((ctx.sources[1] as FakeSource).startedAt).toBeCloseTo(endsAt + GAP_S, 5);
  });

  it('cuts over at once: the next cue rises under the running one’s fade', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    engine.setMusic(cues([TRACK, ATTACK], PASSES, TENSE_FADE_IN_S));
    await flush();
    const CUT_AT_S = 1;
    ctx.currentTime = CUT_AT_S;
    engine.transitionMusic('now');
    await flush();
    expect(ctx.sources).toHaveLength(2);
    const [old, next] = ctx.sources as [FakeSource, FakeSource];
    const silentAt = CUT_AT_S + MUSIC_SWITCH_TIMING.fadeS;
    expect(old.stoppedAt).toBeCloseTo(silentAt, 5);
    expect(gainOf(old).gain.ramps.at(-1)).toEqual({ value: 0, time: silentAt });
    // No dip to silence between them: the cut-in opens now, skipping its own silence.
    expect(next.startedAt).toBe(CUT_AT_S);
    expect(gainOf(next).gain.ramps[0]).toEqual({ value: 1, time: CUT_AT_S + TENSE_FADE_IN_S });
  });

  it('ends a cue at its next pass boundary that leaves room for the fade', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    engine.setMusic(cues([TRACK, ATTACK]));
    await flush();
    const first = ctx.sources[0] as FakeSource;
    // Boundaries fall at 2, 4 and 6 s; at 2.5 s with a 1 s fade the first that fits is 4 s.
    ctx.currentTime = 2.5;
    const BOUNDARY = 4;
    engine.transitionMusic('atPassEnd');
    await flush();
    expect(first.stoppedAt).toBe(BOUNDARY);
    expect(gainOf(first).gain.events).toContainEqual({ kind: 'set', value: 1, time: BOUNDARY - FADE_S });
    expect(gainOf(first).gain.ramps.at(-1)).toEqual({ value: 0, time: BOUNDARY });
    // The next cue follows its silence from the boundary, not from the full three passes.
    expect((ctx.sources[1] as FakeSource).startedAt).toBeCloseTo(BOUNDARY + GAP_S, 5);
  });

  it('fades a long pass out early rather than holding the fight past the calm return bound', async () => {
    // One 100 s pass: its first boundary lies far beyond the bound.
    const LONG_PASS_S = 100;
    const { engine, ctx } = makeEngine({ trackS: 2 * LONG_PASS_S });
    await engine.resume();
    const long = musicTrack('attack_viking', { loopStartS: LONG_PASS_S, loopEndS: 2 * LONG_PASS_S });
    engine.setMusic(cues([long, TRACK]));
    await flush();
    const first = ctx.sources[0] as FakeSource;
    const NOW_S = 5;
    ctx.currentTime = NOW_S;
    engine.transitionMusic('afterFight');
    const endsAt = NOW_S + CALM_RETURN_MAX_WAIT_S;
    expect(first.stoppedAt).toBe(endsAt);
    expect(gainOf(first).gain.events).toContainEqual({ kind: 'set', value: 1, time: endsAt - FADE_S });
    expect(gainOf(first).gain.ramps.at(-1)).toEqual({ value: 0, time: endsAt });
  });

  it('calls off a pending pass-end handover when the fight flares up again', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    engine.setMusic(cues([TRACK, ATTACK]));
    await flush();
    const first = ctx.sources[0] as FakeSource;
    // The fake ends a source as soon as a stop is scheduled; this one keeps playing to its stop time.
    first.stop = (at: number) => {
      first.stoppedAt = at;
    };
    const fullEnd = first.playsForS ?? 0;
    ctx.currentTime = 2.5;
    engine.transitionMusic('atPassEnd');
    expect(first.stoppedAt).toBe(4);
    ctx.currentTime = 2.7;
    engine.transitionMusic('keep');
    await flush();
    expect(ctx.sources).toHaveLength(1);
    expect(first.stoppedAt).toBe(fullEnd);
    expect(gainOf(first).gain.ramps.at(-1)).toEqual({ value: 0, time: fullEnd });
  });

  it('replaces a cue that is still loading when the mood calms', async () => {
    const { engine, ctx, fetched } = makeEngine();
    await engine.resume();
    engine.setMusic(cues([TRACK, ATTACK]));
    engine.transitionMusic('atPassEnd'); // before the first load lands
    await flush();
    expect(fetched).toEqual(['/music/theme_viking_neutral.ogg', '/music/attack_arabs.ogg']);
    expect(ctx.sources).toHaveLength(1);
  });

  it('releases a finished cue’s nodes instead of leaving them on the music bus', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    engine.setMusic(cues([TRACK]));
    await flush();
    const source = ctx.sources[0] as FakeSource;
    source.onended?.();
    await flush();
    expect(source.disconnected).toBe(true);
    expect(gainOf(source).disconnected).toBe(true);
  });

  it('stops on mute and resumes the sequence on unmute', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    engine.setMusic(cues([TRACK]));
    await flush();
    engine.setEnabled(false);
    expect((ctx.sources[0] as FakeSource).stoppedAt).not.toBeNull();
    engine.setEnabled(true);
    await flush();
    expect(ctx.sources).toHaveLength(2);
  });

  it('keeps a running sequence going when the same one is asserted again', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    const sequence = cues([TRACK]);
    engine.setMusic(sequence);
    await flush();
    engine.setMusic(sequence);
    await flush();
    expect(ctx.sources).toHaveLength(1);
  });

  it('re-fetches nothing when returning to a recently played track', async () => {
    const { engine, fetched } = makeEngine();
    await engine.resume();
    engine.setMusic(cues([TRACK, ATTACK]));
    await flush();
    engine.transitionMusic('now');
    await flush();
    engine.transitionMusic('now'); // back to the first track, within the decoded-buffer cache
    await flush();
    expect(fetched.filter((u) => u.endsWith('theme_viking_neutral.ogg'))).toHaveLength(1);
  });

  it('restarts the music a suspension dropped once the context runs again', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    ctx.refuseResume = true; // no activation: the engine's own resume is refused
    engine.setMusic(cues([TRACK]));
    ctx.setState('suspended'); // before the track's load lands
    await flush();
    expect(ctx.sources).toHaveLength(0);
    ctx.setState('running'); // the interruption ends and the platform resumes the context
    await flush();
    expect(ctx.sources).toHaveLength(1);
  });

  it('drops a track that cannot load from the sequence and falls silent once none is left', async () => {
    const { engine, fetched } = makeEngine({ failFetch: true });
    await engine.resume();
    const sequence = cues([TRACK, ATTACK]);
    engine.setMusic(sequence);
    await flush();
    for (let frame = 0; frame < 20; frame++) engine.setMusic(sequence); // re-asserted every frame
    await flush();
    expect(sequence.dropped).toEqual([TRACK.file, ATTACK.file]);
    expect(fetched).toHaveLength(2); // each tried once, no spin between failures
  });

  it('drops music that was replaced while its load was in flight', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    engine.setMusic(cues([TRACK]));
    engine.setMusic(null); // replaced before the fetch resolved
    await flush();
    expect(ctx.sources).toHaveLength(0);
  });
});

describe('WebAudioEngine music rotation', () => {
  // A first pass as long as the fake's whole 4 s buffer, so an entry plays the buffer out.
  const ROTATION = ['one', 'two', 'three'].map((stem) =>
    musicTrack(stem, { loopStartS: TRACK_S, loopEndS: 2 * TRACK_S }),
  );

  it('plays one entry through, landing it on silence a gap before the next opens', async () => {
    const { engine, ctx, fetched } = makeEngine();
    await engine.resume();
    engine.setMusic(trackRotation(ROTATION));
    await flush();
    const first = ctx.sources[0] as FakeSource;
    expect(first.startedAt).toBe(0);
    expect(gainOf(first).gain.ramps.at(-1)).toEqual({ value: 0, time: TRACK_S });
    first.onended?.();
    await flush();
    expect(fetched).toEqual(['/music/one.ogg', '/music/two.ogg']);
    const second = ctx.sources[1] as FakeSource;
    expect(second.startedAt).toBeCloseTo(TRACK_S + MENU_MUSIC_TIMING.gapS, 5);
    expect(gainOf(second).gain.ramps.at(-1)).toEqual({
      value: 0,
      time: TRACK_S + MENU_MUSIC_TIMING.gapS + TRACK_S,
    });
  });

  it('plays only the first pass of an entry whose file carries the ring-loop’s second pass', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    engine.setMusic(trackRotation([TRACK]));
    await flush();
    const first = ctx.sources[0] as FakeSource;
    expect(first.loop).toBe(false);
    expect(first.playsForS).toBe(TRACK.loopStartS);
  });

  it('drops entries that cannot load and falls silent once none is left', async () => {
    const { engine, ctx, fetched } = makeEngine({ failFetch: true });
    await engine.resume();
    engine.setMusic(trackRotation(ROTATION));
    await flush();
    expect(fetched).toHaveLength(ROTATION.length); // each tried once, no spin between failures
    expect(ctx.sources).toHaveLength(0);
  });
});

describe('WebAudioEngine volumes', () => {
  it('ramps the music bus through its curve and clamps the slider', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    const musicBus = mixerGraph(ctx).buses.music;
    engine.setVolumes({ ...DEFAULT_VOLUMES, music: 25 });
    expect(musicBus.gain.ramps.at(-1)?.value).toBeCloseTo(musicBusGain(25), 5);
    engine.setVolumes({ ...DEFAULT_VOLUMES, music: -2 });
    expect(musicBus.gain.ramps.at(-1)?.value).toBe(0);
  });
});

describe('WebAudioEngine jingle duck', () => {
  const JINGLE_HOLD_MS = 3700;
  const JINGLE_HOLD_S = JINGLE_HOLD_MS / 1000;
  const DUCKED_FRAME = {
    oneShots: [
      { files: ['jingles_birth.wav'], gain: 0.9, pan: 0, key: 'settlerBorn:1', duckMusicMs: JINGLE_HOLD_MS },
    ],
    ambient: [],
  };

  it('ducks the music while a jingle rings and schedules the lift at the end of the hold', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    const { duck } = mixerGraph(ctx);
    engine.apply(DUCKED_FRAME);
    await flush(); // the duck lands with the wav, once its load resolves
    const ducked = 10 ** (JINGLE_DUCK_FULL_DB / 20);
    // No later frame is needed: a hidden tab that draws nothing still gets its music back.
    expect(duck.gain.events).toEqual([
      { kind: 'cancel', value: 1, time: 0 },
      { kind: 'set', value: 1, time: 0 },
      { kind: 'ramp', value: ducked, time: MUSIC_DUCK_RAMP_S },
      { kind: 'set', value: ducked, time: JINGLE_HOLD_S },
      { kind: 'ramp', value: 1, time: JINGLE_HOLD_S + MUSIC_DUCK_RAMP_S },
    ]);
  });

  it('leaves the music alone when the jingle wav fails to load', async () => {
    const { engine, ctx } = makeEngine({ failFetch: true });
    await engine.resume();
    const { duck } = mixerGraph(ctx);
    engine.apply(DUCKED_FRAME);
    await flush();
    expect(duck.gain.ramps).toHaveLength(0);
  });
});
