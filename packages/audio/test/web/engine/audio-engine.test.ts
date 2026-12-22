import { describe, expect, it, vi } from 'vitest';
import type { OneShot } from '../../../src/index.js';
import {
  AMBIENT_FADE_S,
  CLICK_FREE_RAMP_S,
  CLOSE_GRACE_S,
  DEFAULT_VOLUMES,
  FAR_ZOOM_SCALE,
  PERSPECTIVE_RAMP_S,
  perspectiveGain,
  volumeGain,
  WebAudioEngine,
  zoomDistance,
} from '../../../src/index.js';
import {
  FakeBiquad,
  FakeCompressor,
  FakeContext,
  FakeGain,
  type FakePanner,
  type FakeSource,
  flush,
  servingSoundBanks,
} from '../../support/fake-audio.js';
import { mixerGraph } from '../../support/mixer-graph.js';

/**
 * The Web Audio engine, exercised through its injected platform seams (a fake context + a stub
 * loader): the one-shot gain/pan graph, stopping a stolen shot, the memoised failed load, the ambient
 * start/retune/stop reconciliation and the in-flight-load races (mute, departed bed) - all without a
 * browser.
 */

interface Harness {
  readonly engine: WebAudioEngine;
  readonly ctx: FakeContext;
  readonly fetched: string[];
}

function makeEngine(opts: { failFetch?: boolean; noPanner?: boolean; random?: () => number } = {}): Harness {
  const ctx = new FakeContext();
  if (opts.noPanner) {
    (ctx as { createStereoPanner?: unknown }).createStereoPanner = undefined;
  }
  const fetched: string[] = [];
  const engine = new WebAudioEngine({
    createContext: () => ctx as unknown as AudioContext,
    fetchBytes: servingSoundBanks(async (url) => {
      fetched.push(url);
      if (opts.failFetch) throw new Error('missing wav');
      return new ArrayBuffer(4);
    }),
    ...(opts.random !== undefined ? { random: opts.random } : {}),
  });
  return { engine, ctx, fetched };
}

/** The birth jingle's `MusicType`; any jingle routes alike. */
const BIRTH_JINGLE = 23;

const shot = (over: Partial<OneShot> = {}): OneShot => ({
  files: ['sfx/hammer.wav'],
  gain: 0.42,
  pan: -0.3,
  key: 'test:1',
  ...over,
});

describe('WebAudioEngine one-shots', () => {
  it('plays a one-shot through a pan+gain graph into its bus', async () => {
    const { engine, ctx, fetched } = makeEngine();
    await engine.resume();
    expect(engine.started).toBe(true);
    engine.apply({ oneShots: [shot()], ambient: [] });
    await flush();
    expect(fetched).toEqual(['/sounds/sfx/hammer.flac']);
    expect(ctx.sources).toHaveLength(1);
    const source = ctx.sources[0] as FakeSource;
    expect(source.started).toBe(true);
    // source → panner (pan applied) → gain (shot gain) → ui bus (no lane) → master → limiter → out.
    const panner = source.connectedTo[0] as FakePanner;
    expect(panner.pan.value).toBeCloseTo(-0.3, 5);
    const gain = panner.connectedTo[0] as FakeGain;
    expect(gain.gain.value).toBeCloseTo(0.42, 5);
    const { master, buses } = mixerGraph(ctx);
    expect(gain.connectedTo[0]).toBe(buses.ui);
    expect(buses.ui.gain.value).toBeCloseTo(volumeGain(DEFAULT_VOLUMES.ui), 5);
    expect(buses.ui.connectedTo[0]).toBe(master);
    expect(master.gain.value).toBeCloseTo(volumeGain(DEFAULT_VOLUMES.master), 5);
    const limiter = master.connectedTo[0] as FakeCompressor;
    expect(limiter).toBeInstanceOf(FakeCompressor);
    expect(limiter.connectedTo[0]).toBe(ctx.destination);
  });

  it('routes each one-shot to the bus of its lane, through its zoom layer on the world and ambient buses', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    engine.apply({
      oneShots: [
        shot({ key: 'work', files: ['work.wav'], lane: { kind: 'sfx' } }),
        shot({ key: 'chatter', files: ['talk.wav'], lane: { kind: 'voice' } }),
        shot({ key: 'birth', files: ['birth.wav'], lane: { kind: 'jingle', musicType: BIRTH_JINGLE } }),
        shot({ key: 'blow', files: ['blow.wav'], lane: { kind: 'sfx' }, layer: 'impact' }),
        shot({ key: 'scream', files: ['scream.wav'], lane: { kind: 'voice' }, layer: 'impact' }),
        shot({ key: 'answer', files: ['ok.wav'], bus: 'responses' }),
        shot({ key: 'bird', files: ['bird.wav'], lane: { kind: 'ambience' } }),
      ],
      ambient: [],
    });
    await flush();
    const { buses, layers } = mixerGraph(ctx);
    const entryOf = (source: FakeSource): unknown =>
      ((source.connectedTo[0] as FakePanner).connectedTo[0] as FakeGain).connectedTo[0];
    const [work, chatter, birth, blow, scream, answer, bird] = ctx.sources as [
      FakeSource,
      FakeSource,
      FakeSource,
      FakeSource,
      FakeSource,
      FakeSource,
      FakeSource,
    ];
    // Chatter and screams sound in the world like its work and blows; an answer has a bus of its own.
    expect(entryOf(work)).toBe(layers.world.detail);
    expect(entryOf(chatter)).toBe(layers.world.detail);
    expect(entryOf(birth)).toBe(buses.ui);
    expect(entryOf(blow)).toBe(layers.world.impact);
    expect(entryOf(scream)).toBe(layers.world.impact);
    expect(entryOf(answer)).toBe(buses.responses);
    // Object ambience is the macro layer: it rides the bed layer with the beds and the weather.
    expect(entryOf(bird)).toBe(layers.bed);
    // Detail reaches its bus through the zoom low-pass; impacts and beds go straight in.
    const worldMuffle = layers.world.detail.connectedTo[0] as FakeBiquad;
    expect(worldMuffle).toBeInstanceOf(FakeBiquad);
    expect(worldMuffle.type).toBe('lowpass');
    expect(worldMuffle.connectedTo[0]).toBe(buses.world);
    expect(layers.world.impact.connectedTo[0]).toBe(buses.world);
    expect(layers.bed.connectedTo[0]).toBe(buses.ambient);
  });

  it('fades the master out on mute and back to its slider on unmute', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    const { master } = mixerGraph(ctx);
    ctx.currentTime = 2;
    engine.setEnabled(false);
    expect(master.gain.ramps.at(-1)).toEqual({ value: 0, time: 2 + CLICK_FREE_RAMP_S });
    engine.setVolumes({ ...DEFAULT_VOLUMES, master: 50 }); // a slider moved while muted stays silent
    expect(master.gain.ramps.at(-1)?.value).toBe(0);
    engine.setEnabled(true);
    expect(master.gain.ramps.at(-1)?.value).toBeCloseTo(volumeGain(50), 5);
  });

  it('memoises a failed load and never re-fetches the missing wav', async () => {
    const { engine, ctx, fetched } = makeEngine({ failFetch: true });
    await engine.resume();
    engine.apply({ oneShots: [shot()], ambient: [] });
    await flush();
    engine.apply({ oneShots: [shot()], ambient: [] });
    await flush();
    expect(fetched).toHaveLength(1); // second play hit the cached failure
    expect(ctx.sources).toHaveLength(0); // and nothing ever sounded
  });

  it('never starts a world shot stopped while its wav still loads', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    engine.apply({ oneShots: [shot({ instance: 7 })], ambient: [] });
    engine.stopOneShot(7);
    await flush();
    expect(ctx.sources).toHaveLength(0);
  });

  it('degrades to unpanned playback when the context has no StereoPannerNode', async () => {
    const { engine, ctx } = makeEngine({ noPanner: true });
    await engine.resume();
    engine.apply({ oneShots: [shot()], ambient: [] });
    await flush();
    const source = ctx.sources[0] as FakeSource;
    expect(source.started).toBe(true);
    expect(source.connectedTo[0]).toBeInstanceOf(FakeGain); // straight into the shot gain, no panner
  });

  it('stays a silent no-op before a gesture resumes the context', async () => {
    const { engine, ctx, fetched } = makeEngine();
    engine.apply({ oneShots: [shot()], ambient: [] });
    await flush();
    expect(fetched).toHaveLength(0);
    expect(ctx.sources).toHaveLength(0);
    expect(engine.started).toBe(false);
    expect(engine.audible).toBe(false);
  });
});

describe('WebAudioEngine context interruption', () => {
  it('asks for a context the browser suspended after it ran back at once', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    ctx.setState('suspended'); // a phone call, OS sleep or an idle-tab suspension
    await flush();
    expect(ctx.resumes).toBe(2);
    expect(engine.audible).toBe(true);
  });
});

describe('WebAudioEngine context creation', () => {
  it('creates no context while muted, and starts one once unmuted after a start was asked', async () => {
    const ctx = new FakeContext();
    const createContext = vi.fn(() => ctx as unknown as AudioContext);
    const engine = new WebAudioEngine({ createContext });
    engine.setEnabled(false);
    await engine.resume();
    expect(createContext).not.toHaveBeenCalled();
    engine.setEnabled(true);
    await flush();
    expect(createContext).toHaveBeenCalledTimes(1);
    expect(engine.audible).toBe(true);
  });

  it('leaves a shared context running for the next engine, taking only its own mix off it', async () => {
    const ctx = new FakeContext();
    const shared = { createContext: () => ctx as unknown as AudioContext, sharedContext: true };
    const first = new WebAudioEngine(shared);
    await first.resume();
    const outputs = () => ctx.created.filter((node) => node.connectedTo.includes(ctx.destination));
    const [firstOutput] = outputs();
    // The next entry's engine starts while the menu's still fades out.
    const next = new WebAudioEngine(shared);
    vi.useFakeTimers();
    try {
      first.close();
      await next.resume();
      const nextHandler = ctx.onstatechange;
      vi.advanceTimersByTime(CLOSE_GRACE_S * 1000);
      expect(nextHandler).not.toBeNull();
      expect(ctx.onstatechange).toBe(nextHandler);
    } finally {
      vi.useRealTimers();
    }
    expect(ctx.state).toBe('running');
    expect(firstOutput?.disconnected).toBe(true);
    expect(outputs().some((node) => node !== firstOutput && !node.disconnected)).toBe(true);
    expect(next.audible).toBe(true);
    expect(ctx.resumes).toBe(1);
  });
});

describe('WebAudioEngine ambient reconciliation', () => {
  const bed = (gain: number, pan = 0) => ({ name: 'Meadow Green', file: 'ambient/meadow1.wav', gain, pan });
  /** A running bed's gain, behind its panner. */
  const bedGain = (source: FakeSource): FakeGain =>
    (source.connectedTo[0] as FakePanner).connectedTo[0] as FakeGain;

  it('starts a new bed as a loop fading in from silence to its target gain', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    engine.apply({ oneShots: [], ambient: [bed(0.4)] });
    await flush();
    expect(ctx.sources).toHaveLength(1);
    const source = ctx.sources[0] as FakeSource;
    expect(source.loop).toBe(true);
    expect(source.started).toBe(true);
    const gain = bedGain(source);
    expect(gain.gain.ramps).toEqual([{ value: 0.4, time: AMBIENT_FADE_S }]); // from the 0 start
  });

  it('lets a fade run out while its bed keeps the same gain frame after frame', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    engine.apply({ oneShots: [], ambient: [bed(0.4)] });
    await flush();
    for (let frame = 1; frame <= 5; frame++) {
      ctx.currentTime = frame / 60;
      engine.apply({ oneShots: [], ambient: [bed(0.4)] });
    }
    const gain = bedGain(ctx.sources[0] as FakeSource);
    expect(gain.gain.ramps).toEqual([{ value: 0.4, time: AMBIENT_FADE_S }]);
  });

  it('fades out and stops a bed that left the target set', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    engine.apply({ oneShots: [], ambient: [bed(0.4)] });
    await flush();
    ctx.currentTime = 3;
    engine.apply({ oneShots: [], ambient: [] });
    await flush();
    const source = ctx.sources[0] as FakeSource;
    expect(source.stoppedAt).toBeCloseTo(3 + AMBIENT_FADE_S, 5);
    const gain = bedGain(source);
    expect(gain.gain.ramps.at(-1)?.value).toBe(0);
  });

  it('never starts a bed whose load was still in flight when the engine was muted', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    engine.apply({ oneShots: [], ambient: [bed(0.4)] }); // load kicked off, promise pending
    engine.setEnabled(false); // mute lands before the wav arrives
    await flush();
    expect(ctx.sources).toHaveLength(0); // the loop must not start audibly under mute
  });

  it('never starts a bed that left the target set while its load was still in flight', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    engine.apply({ oneShots: [], ambient: [bed(0.4)] }); // load kicked off, promise pending
    engine.apply({ oneShots: [], ambient: [] }); // terrain scrolled off before the wav arrived
    await flush();
    expect(ctx.sources).toHaveLength(0); // the departed bed must not start and linger
  });
});

describe('WebAudioEngine zoom perspective', () => {
  it('ramps each zoom layer once when the camera zooms out, leaving music and ui alone', async () => {
    const { engine, ctx } = makeEngine();
    await engine.resume();
    const { buses, layers } = mixerGraph(ctx);
    ctx.currentTime = 1;
    engine.setCameraScale(FAR_ZOOM_SCALE);
    const far = zoomDistance(FAR_ZOOM_SCALE);
    expect(layers.world.detail.gain.ramps).toEqual([
      { value: perspectiveGain('detail', far), time: 1 + PERSPECTIVE_RAMP_S },
    ]);
    expect(layers.world.impact.gain.ramps).toEqual([
      { value: perspectiveGain('impact', far), time: 1 + PERSPECTIVE_RAMP_S },
    ]);
    expect(layers.bed.gain.ramps).toEqual([
      { value: perspectiveGain('bed', far), time: 1 + PERSPECTIVE_RAMP_S },
    ]);
    for (const bus of [buses.music, buses.ui, buses.world, buses.responses, buses.ambient]) {
      expect(bus.gain.ramps).toEqual([]);
    }
  });
});
