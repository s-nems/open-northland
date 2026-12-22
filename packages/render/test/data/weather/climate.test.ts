import { describe, expect, it } from 'vitest';
import type { Viewport } from '../../../src/data/projection/viewport.js';
import { WEATHER_FADE_SECONDS, WeatherClimate } from '../../../src/data/weather/climate.js';
import { buildWeatherField, type WeatherField } from '../../../src/data/weather/field.js';
import { WEATHER_DENSITY_FULL, type WeatherKind } from '../../../src/data/weather/types.js';

const MAP_NODES = 400;
/** World px spanning the whole test map (34 px per node across, 19 px per node down). */
const WHOLE_MAP: Viewport = { minX: 0, minY: 0, maxX: MAP_NODES * 34, maxY: MAP_NODES * 19 };
const FRAME = 1 / 60;

function field(kind: WeatherKind, amount: number): WeatherField {
  return buildWeatherField(
    [
      {
        weather: kind,
        min: { hx: 0, hy: 0 },
        max: { hx: MAP_NODES, hy: MAP_NODES },
        density: amount * WEATHER_DENSITY_FULL,
      },
    ],
    MAP_NODES,
    MAP_NODES,
  );
}

function run(climate: WeatherClimate, f: WeatherField | null, from: number, to: number, dt = FRAME) {
  let conditions = climate.step({ field: f, viewport: WHOLE_MAP, gameSeconds: from, enabled: true });
  for (let t = from + dt; t <= to + 1e-9; t += dt) {
    conditions = climate.step({ field: f, viewport: WHOLE_MAP, gameSeconds: t, enabled: true });
  }
  return conditions;
}

describe('weather climate amounts', () => {
  it('snaps on the first step and fades on later ones', () => {
    const climate = new WeatherClimate();
    const rain = field('rain', 0.2);
    expect(
      climate.step({ field: rain, viewport: WHOLE_MAP, gameSeconds: 10, enabled: true }).amounts.rain,
    ).toBeCloseTo(0.2);
    const dry = field('rain', 0);
    const after = run(climate, dry, 10 + FRAME, 10 + WEATHER_FADE_SECONDS);
    expect(after.amounts.rain).toBeGreaterThan(0.2 * 0.3);
    expect(after.amounts.rain).toBeLessThan(0.2 * 0.45);
  });

  it('follows the view at once while paused, so a paused pan keeps every layer in step', () => {
    const climate = new WeatherClimate();
    climate.step({ field: field('snow', 0), viewport: WHOLE_MAP, gameSeconds: 5, enabled: true });
    const snow = field('snow', 0.3);
    const a = climate.step({ field: snow, viewport: WHOLE_MAP, gameSeconds: 6, enabled: true }).amounts.snow;
    expect(a).toBeLessThan(0.3);
    const b = climate.step({ field: snow, viewport: WHOLE_MAP, gameSeconds: 6, enabled: true }).amounts.snow;
    expect(b).toBeCloseTo(0.3);
  });

  it('is calm and forgets its fades when disabled', () => {
    const climate = new WeatherClimate();
    const rain = field('rain', 0.4);
    run(climate, rain, 0, 2);
    const off = climate.step({ field: rain, viewport: WHOLE_MAP, gameSeconds: 2.1, enabled: false });
    expect(off.amounts.rain).toBe(0);
    expect(off.windX).toBe(0);
    expect(off.strikes).toHaveLength(0);
    const on = climate.step({ field: rain, viewport: WHOLE_MAP, gameSeconds: 2.2, enabled: true });
    expect(on.amounts.rain).toBeCloseTo(0.4);
  });
});

describe('weather climate storms', () => {
  it('never blows a blizzard up the screen, while still drifting it sideways', () => {
    const blizzard = field('snow', 0.5);
    const seeds = [0, 3, 17];
    // Two slow heading periods cover the whole drift range.
    const seconds = 350;
    let lowest = Number.POSITIVE_INFINITY;
    let flattened = 0;
    for (const seed of seeds) {
      const climate = new WeatherClimate(seed);
      for (let t = 0; t < seconds; t += 0.5) {
        const c = climate.step({ field: blizzard, viewport: WHOLE_MAP, gameSeconds: t, enabled: true });
        lowest = Math.min(lowest, c.windY);
        if (c.windY === 0) flattened++;
        expect(c.windX).toBeGreaterThan(0);
      }
    }
    expect(lowest).toBe(0);
    expect(flattened).toBeGreaterThan(0);
  });
});

describe('weather climate lightning', () => {
  const thunderstorm = field('rain', 0.6);

  it('never strikes outside a rain storm', () => {
    for (const [kind, amount] of [
      ['rain', 0.15],
      ['snow', 0.8],
      ['sand', 0.1],
    ] as const) {
      const climate = new WeatherClimate();
      let strikes = 0;
      for (let t = 0; t < 120; t += FRAME) {
        strikes += climate.step({
          field: field(kind, amount),
          viewport: WHOLE_MAP,
          gameSeconds: t,
          enabled: true,
        }).strikes.length;
      }
      expect(strikes).toBe(0);
    }
  });

  it('schedules the same strikes whatever the frame rate, and none while paused', () => {
    const ids = (dt: number) => {
      const climate = new WeatherClimate(3);
      const out = new Set<number>();
      for (let t = 0; t < 90; t += dt) {
        for (const s of climate.step({
          field: thunderstorm,
          viewport: WHOLE_MAP,
          gameSeconds: t,
          enabled: true,
        }).strikes)
          out.add(s.id);
      }
      return [...out];
    };
    expect(ids(1 / 20)).toEqual(ids(1 / 144));

    const climate = new WeatherClimate(3);
    run(climate, thunderstorm, 0, 30);
    const frozen = climate.step({ field: thunderstorm, viewport: WHOLE_MAP, gameSeconds: 30, enabled: true });
    const before = frozen.strikes.map((s) => s.id);
    const flash = frozen.flash;
    for (let i = 0; i < 200; i++)
      climate.step({ field: thunderstorm, viewport: WHOLE_MAP, gameSeconds: 30, enabled: true });
    const after = climate.step({ field: thunderstorm, viewport: WHOLE_MAP, gameSeconds: 30, enabled: true });
    expect(after.strikes.map((s) => s.id)).toEqual(before);
    expect(after.flash).toBe(flash);
  });

  it('drops strikes on a jump instead of replaying the skipped time', () => {
    const climate = new WeatherClimate(5);
    run(climate, thunderstorm, 0, 20);
    const jumped = climate.step({
      field: thunderstorm,
      viewport: WHOLE_MAP,
      gameSeconds: 500,
      enabled: true,
    });
    expect(jumped.strikes).toHaveLength(0);
  });

  it('never flashes more than three times in any second', () => {
    const FLASHES_PER_SECOND_LIMIT = 3;
    const dt = 1 / 240;
    const climate = new WeatherClimate(9);
    const onsets: number[] = [];
    let previous = 0;
    let rising = false;
    for (let t = 0; t < 300; t += dt) {
      const { flash } = climate.step({
        field: thunderstorm,
        viewport: WHOLE_MAP,
        gameSeconds: t,
        enabled: true,
      });
      if (flash > previous && !rising) onsets.push(t);
      rising = flash > previous;
      previous = flash;
    }
    expect(onsets.length).toBeGreaterThan(10);
    for (let i = FLASHES_PER_SECOND_LIMIT; i < onsets.length; i++) {
      expect((onsets[i] ?? 0) - (onsets[i - FLASHES_PER_SECOND_LIMIT] ?? 0)).toBeGreaterThan(1);
    }
  });
});
