import { describe, expect, it } from 'vitest';
import {
  AMBIENT_FIRST_DELAY_SECONDS,
  AMBIENT_LEVEL_AMOUNTS,
  AMBIENT_LIGHT_LEVEL,
  AMBIENT_NO_WEATHER,
  buildAmbientField,
  variableWeather,
  WINTER_LYING_SNOW,
} from '../../../src/data/weather/ambient.js';
import { WeatherCover } from '../../../src/data/weather/cover.js';
import { buildWeatherField, weatherAmountAt } from '../../../src/data/weather/field.js';
import { WEATHER_KINDS } from '../../../src/data/weather/types.js';

describe('variableWeather', () => {
  it('stays clear through the opening of every game', () => {
    for (let seed = 0; seed < 200; seed++) {
      for (let t = 0; t < AMBIENT_FIRST_DELAY_SECONDS.min; t += 30)
        expect(variableWeather(seed, t).level).toBe(0);
    }
  });
});

describe('buildAmbientField', () => {
  const SNOW = WEATHER_KINDS.indexOf('snow');
  const RAIN = WEATHER_KINDS.indexOf('rain');
  const sectors = { sectorsX: 3, sectorsY: 1, kinds: Uint8Array.from([SNOW, AMBIENT_NO_WEATHER, RAIN]) };
  const light = { level: AMBIENT_LIGHT_LEVEL, cold: false };
  const [lightSnow] = AMBIENT_LEVEL_AMOUNTS.snow;
  const [lightRain] = AMBIENT_LEVEL_AMOUNTS.rain;

  it('turns rain to snow when cold', () => {
    const field = buildAmbientField(sectors, { ...light, cold: true });
    expect(weatherAmountAt(field, 'rain', 25, 5)).toBe(0);
    expect(weatherAmountAt(field, 'snow', 25, 5)).toBeCloseTo(lightSnow);
  });

  it('leaves a sector the map wrote as the map wrote it', () => {
    const authored = buildWeatherField(
      [{ weather: 'rain', min: { hx: 0, hy: 0 }, max: { hx: 9, hy: 9 }, density: 3000 }],
      30,
      10,
    );
    const field = buildAmbientField(sectors, light, false, authored);
    expect(weatherAmountAt(field, 'rain', 5, 5)).toBeCloseTo(0.3);
    expect(weatherAmountAt(field, 'snow', 5, 5)).toBe(0);
    expect(weatherAmountAt(field, 'rain', 25, 5)).toBeCloseTo(lightRain);
  });

  it("keeps a map's weather whole when its grid is another", () => {
    const authored = buildWeatherField(
      [{ weather: 'rain', min: { hx: 0, hy: 0 }, max: { hx: 9, hy: 9 }, density: 3000 }],
      10,
      10,
    );
    expect(buildAmbientField(sectors, light, false, authored)).toBe(authored);
  });

  it('snows everywhere in winter and keeps the ground white under a clear sky', () => {
    const snowing = buildAmbientField(sectors, light, true);
    expect(weatherAmountAt(snowing, 'snow', 15, 5)).toBeCloseTo(lightSnow);
    expect(weatherAmountAt(snowing, 'rain', 25, 5)).toBe(0);
    const clear = buildAmbientField(sectors, { level: 0, cold: true }, true);
    const cover = new WeatherCover();
    cover.setField(clear);
    cover.advance(0);
    expect(cover.sector(0).snow).toBeCloseTo(WINTER_LYING_SNOW);
    expect(cover.any).toBe(true);
  });
});
