import type { LightningStrike, WeatherConditions } from '@open-northland/render/data';
import { THUNDER_MAX_DELAY_SECONDS } from '@open-northland/render/data';
import { describe, expect, it } from 'vitest';
import { WebAudioEngine } from '../../../src/index.js';
import { WEATHER_TEARDOWN_S, WeatherSoundscape } from '../../../src/web/engine/weather-soundscape.js';
import { FakeContext, type FakeNode, type FakeSource, servingSoundBanks } from '../../support/fake-audio.js';
import { mixerGraph } from '../../support/mixer-graph.js';

const DRY = { rain: 0, snow: 0, sand: 0 };

function conditions(over: Partial<WeatherConditions> = {}): WeatherConditions {
  return { amounts: DRY, storm: 0, windX: 0, windY: 0, gust: 0, flash: 0, strikes: [], ...over };
}

const strike = (id: number, atSeconds: number, distance: number): LightningStrike => ({
  id,
  atSeconds,
  screenX: 0.5,
  screenY: 0.5,
  distance,
});

interface Harness {
  ctx: FakeContext;
  scape: WeatherSoundscape;
  out: FakeNode;
  /** Idle tasks the soundscape queued and a test has not run yet. */
  idle: Array<() => void>;
}

function soundscape(): Harness {
  const ctx = new FakeContext();
  const out = ctx.createGain();
  const idle: Array<() => void> = [];
  const scape = new WeatherSoundscape(
    ctx as unknown as BaseAudioContext,
    out as unknown as AudioNode,
    (task) => idle.push(task),
  );
  return { ctx, scape, out, idle };
}

/** Nodes the soundscape made that are still wired in. */
const live = (ctx: FakeContext, from: number): FakeNode[] =>
  ctx.created.slice(from).filter((n) => !n.disconnected);

describe('WeatherSoundscape', () => {
  const rain = conditions({ amounts: { ...DRY, rain: 0.3 } });

  it('tears the graph down once silent long enough, releasing every node', () => {
    const { ctx, scape } = soundscape();
    const from = ctx.created.length;
    scape.update(rain, 0);
    scape.update(conditions(), 1);
    expect(scape.active).toBe(true);
    ctx.currentTime = WEATHER_TEARDOWN_S + 0.1;
    scape.update(conditions(), 2);
    expect(scape.active).toBe(false);
    expect(live(ctx, from)).toEqual([]);
    expect(ctx.sources.every((s) => s.stoppedAt !== null)).toBe(true);
  });

  it('leaks no nodes across repeated weather switch toggles', () => {
    const { ctx, scape } = soundscape();
    const from = ctx.created.length;
    for (let round = 0; round < 5; round++) {
      scape.setEnabled(true);
      scape.update(rain, round);
      expect(scape.active).toBe(true);
      scape.setEnabled(false);
      expect(scape.active).toBe(false);
      expect(live(ctx, from)).toEqual([]);
    }
    scape.update(rain, 10);
    expect(scape.active).toBe(false); // off stays off
  });

  it('plays one thunder per strike after its distance delay, and releases the voice', () => {
    const { ctx, scape } = soundscape();
    const storm = (strikes: LightningStrike[]): WeatherConditions => ({ ...rain, storm: 1, strikes });
    const s = strike(3, 1, 0.5);
    scape.update(storm([s]), 1);
    expect(scape.thunderVoices).toBe(0);
    scape.update(storm([s]), 1 + 0.5 * THUNDER_MAX_DELAY_SECONDS);
    expect(scape.thunderVoices).toBe(1);
    scape.update(storm([s]), 5);
    scape.update(storm([s]), 6);
    expect(scape.thunderVoices).toBe(1);
    const rumble = ctx.sources.at(-1) as FakeSource;
    const from = ctx.created.indexOf(rumble);
    rumble.onended?.();
    expect(scape.thunderVoices).toBe(0);
    expect(live(ctx, from)).toEqual([]);
  });
});

describe('WebAudioEngine weather', () => {
  it('plays only once audio is live, into the ambient bed layer, and stops on mute', async () => {
    const ctx = new FakeContext();
    const engine = new WebAudioEngine({
      createContext: () => ctx as unknown as AudioContext,
      fetchBytes: servingSoundBanks(async () => new ArrayBuffer(4)),
    });
    const rain = conditions({ amounts: { ...DRY, rain: 0.3 } });
    engine.applyWeather(rain, 0);
    expect(ctx.sources).toHaveLength(0);
    await engine.resume();
    engine.applyWeather(rain, 0);
    const { bed } = mixerGraph(ctx).layers;
    const limiter = ctx.created.findIndex((n) => n.connectedTo.includes(bed));
    expect(limiter).toBeGreaterThan(0);
    const from = limiter - 1; // the weather bus trim gain feeds its limiter
    engine.setEnabled(false);
    expect(live(ctx, from)).toEqual([]);
  });

  it('keeps the weather switch set before the context exists', async () => {
    const ctx = new FakeContext();
    const engine = new WebAudioEngine({ createContext: () => ctx as unknown as AudioContext });
    engine.setWeatherEnabled(false);
    await engine.resume();
    engine.applyWeather(conditions({ amounts: { ...DRY, rain: 0.3 } }), 0);
    expect(ctx.sources).toHaveLength(0);
  });
});
