import type { WeatherMode } from '@open-northland/lockstep';
import type { SceneTerrain, WeatherField } from '@open-northland/render';
import { AMBIENT_LEVEL_AMOUNTS, WEATHER_KINDS, weatherAmountAt } from '@open-northland/render/data';
import { describe, expect, it } from 'vitest';
import { ambientWeatherFor } from '../src/ambient-weather.js';
import { createWeatherFeed } from '../src/weather-feed.js';

const PATTERNS = [
  { editName: 'grass', editGroups: ['meadow green', 'meadow all'] },
  { editName: 'snow', editGroups: ['snow 2x2', 'snow all'] },
  { editName: 'dune', editGroups: ['desertBrown a', 'desertBrown all'] },
  { editName: 'beach', editGroups: ['sand 2x2', 'sand all'] },
  { editName: 'sea', editGroups: ['water 2x2', 'water all'] },
];
const NAMES = PATTERNS.map((p) => p.editName);
const SIZE = 20;

/** A square map whose west half is `west` ground and east half `east`. */
function terrain(west: string, east: string): SceneTerrain {
  const cells = Array.from({ length: SIZE * SIZE }, (_, i) =>
    NAMES.indexOf(i % SIZE < SIZE / 2 ? west : east),
  );
  return {
    width: SIZE,
    height: SIZE,
    typeIds: new Array<number>(SIZE * SIZE).fill(0),
    ground: { patterns: NAMES, a: cells, b: cells },
  };
}

const kindAt = (map: SceneTerrain, sx: number): string | undefined => {
  const ambient = ambientWeatherFor(map, PATTERNS, 1, 'variable');
  return WEATHER_KINDS[ambient?.sectors.kinds[sx] ?? -1];
};
const EAST = 3;

describe('ambientWeatherFor', () => {
  it('takes sand for a beach on a green map and for desert on a desert one', () => {
    const green = { ...terrain('grass', 'grass') };
    const beachCells = Array.from(green.ground?.a ?? [], (cell, i) =>
      i % SIZE >= SIZE - 3 ? NAMES.indexOf('beach') : cell,
    );
    const coast: SceneTerrain = {
      ...green,
      ground: { patterns: NAMES, a: beachCells, b: beachCells },
    };
    expect(kindAt(coast, EAST)).toBe('rain');
    expect(kindAt(terrain('dune', 'beach'), EAST)).toBe('sand');
  });
});

describe('ambient weather feed', () => {
  const map = terrain('grass', 'grass');
  const size = { width: SIZE, height: SIZE };
  const DAY_SECONDS = 24 * 3600;
  const [lightRain] = AMBIENT_LEVEL_AMOUNTS.rain;
  const EMPTY: WeatherField = {
    sectorsX: 1,
    sectorsY: 1,
    amounts: new Float32Array(WEATHER_KINDS.length),
    any: false,
  };
  const played = (
    mode: WeatherMode,
  ): { fields: WeatherField[]; feed: ReturnType<typeof createWeatherFeed> } => {
    const fields: WeatherField[] = [];
    const feed = createWeatherFeed(
      size,
      (next) => fields.push(next),
      null,
      ambientWeatherFor(map, PATTERNS, 1, mode),
    );
    for (let t = 0; t < DAY_SECONDS; t += 10) feed.frame(t);
    return { fields, feed };
  };

  it('holds the preview episode in the map mode too', () => {
    const fields: WeatherField[] = [];
    createWeatherFeed(
      size,
      (next) => fields.push(next),
      { kind: 'ambient', percent: 100 },
      ambientWeatherFor(map, PATTERNS, 1, 'map'),
    );
    expect(weatherAmountAt(fields.at(-1) ?? EMPTY, 'rain', 20, 20)).toBeCloseTo(lightRain);
  });

  it("opens a game loaded inside an episode at the episode's level", () => {
    const { fields } = played('variable');
    const wetAt = (() => {
      const seen: WeatherField[] = [];
      const feed = createWeatherFeed(
        size,
        (next) => seen.push(next),
        null,
        ambientWeatherFor(map, PATTERNS, 1, 'variable'),
      );
      for (let t = 0; t < DAY_SECONDS; t += 10) {
        feed.frame(t);
        if (seen.at(-1)?.any === true) return t + 5 * 60;
      }
      throw new Error('no episode');
    })();
    const loaded: WeatherField[] = [];
    createWeatherFeed(
      size,
      (next) => loaded.push(next),
      null,
      ambientWeatherFor(map, PATTERNS, 1, 'variable'),
    ).frame(wetAt);
    expect(fields.length).toBeGreaterThan(0);
    expect(weatherAmountAt(loaded.at(-1) ?? EMPTY, 'rain', 20, 20)).toBeGreaterThan(0);
  });

  it("falls again where a script clears the map's weather", () => {
    const fields: WeatherField[] = [];
    const feed = createWeatherFeed(
      size,
      (next) => fields.push(next),
      { kind: 'ambient', percent: 100 },
      ambientWeatherFor(map, PATTERNS, 1, 'variable'),
    );
    const whole = { min: { hx: 0, hy: 0 }, max: { hx: 39, hy: 39 } };
    feed.write({ weather: 'snow', ...whole, density: 2000 });
    expect(weatherAmountAt(fields.at(-1) ?? EMPTY, 'rain', 20, 20)).toBe(0);
    feed.write({ weather: 'snow', ...whole, density: 0 });
    expect(weatherAmountAt(fields.at(-1) ?? EMPTY, 'rain', 20, 20)).toBeCloseTo(lightRain);
  });

  it('follows the schedule in the variable mode and yields where the map writes', () => {
    const { fields, feed } = played('variable');
    expect(fields.some((field) => field.any)).toBe(true);
    feed.write({ weather: 'snow', min: { hx: 0, hy: 0 }, max: { hx: 39, hy: 39 }, density: 2000 });
    const built = fields.at(-1);
    if (built === undefined) throw new Error('no field');
    expect(weatherAmountAt(built, 'snow', 20, 20)).toBeCloseTo(0.2);
    expect(weatherAmountAt(built, 'rain', 20, 20)).toBe(0);
  });
});
