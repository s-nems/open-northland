import type { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { openMapModel } from '../../src/model/index.js';
import {
  commitWeather,
  type WeatherArea,
  withoutWeatherArea,
  withWeatherArea,
  withWeatherAreaAt,
} from '../../src/terrain/weather.js';
import { openedFixture } from '../fixtures/map.js';

const NAME = { key: 'weather', params: {} };
const RAIN: WeatherArea = { weather: 'rain', min: { hx: 0, hy: 0 }, max: { hx: 3, hy: 2 }, density: 5000 };
const SNOW: WeatherArea = { weather: 'snow', min: { hx: 1, hy: 1 }, max: { hx: 5, hy: 3 }, density: 2000 };
const SAND: WeatherArea = { weather: 'sand', min: { hx: 2, hy: 0 }, max: { hx: 2, hy: 3 }, density: 35 };

/** The fixture map whose script starts with `weather` and keeps `unparsed`. */
function open(weather: readonly WeatherArea[], unparsed: ScriptDocument['unparsed'] = []) {
  const { map } = openedFixture();
  const script = { ...map.main.script, start: { ...map.main.script.start, weather: [...weather] }, unparsed };
  return openMapModel({ ...map, main: { ...map.main, script } });
}

/** A weather line kept as written, placed before the area `at`. */
const kept = (at: number) => ({ section: 'misc_weather', key: 'setrainrectangle', values: ['x'], at });

describe('weather areas', () => {
  it('adds an area after the others, changes one in place and removes one', () => {
    const model = open([RAIN, SNOW]);
    const { script, terrain } = model.main;
    expect(withWeatherArea(script, terrain, SAND).start.weather).toEqual([RAIN, SNOW, SAND]);
    expect(withWeatherAreaAt(script, terrain, 0, SAND).start.weather).toEqual([SAND, SNOW]);
    expect(withoutWeatherArea(script, 0).start.weather).toEqual([SNOW]);
  });

  it('keeps each kept weather line where it stood among the areas when one is removed', () => {
    const other = { section: 'misc', key: 'x', values: [], at: 2 };
    const script = open([RAIN, SNOW, SAND], [kept(0), kept(1), kept(2), other, kept(3)]).main.script;
    expect(withoutWeatherArea(script, 1).unparsed).toEqual([kept(0), kept(1), kept(1), other, kept(2)]);
  });

  it('refuses an area off the map, with crossed corners, or of a density past the format', () => {
    const { script, terrain } = open([]).main;
    // The fixture terrain is 3 x 2 cells: nodes 0 to 5 across, 0 to 3 down.
    for (const area of [
      { ...RAIN, max: { hx: 6, hy: 2 } },
      { ...RAIN, min: { hx: 3, hy: 0 }, max: { hx: 1, hy: 2 } },
      { ...RAIN, density: 10_001 },
    ])
      expect(() => withWeatherArea(script, terrain, area)).toThrow(RangeError);
  });

  it('commits an edit as one undo step of the Terrain stage, and none for an edit that changes nothing', () => {
    const model = open([RAIN]);
    const history = createHistory();
    const before = model.main.script;
    commitWeather(model, history, null, (script) => withWeatherArea(script, model.main.terrain, SNOW), NAME);
    expect(model.main.script.start.weather).toEqual([RAIN, SNOW]);
    expect(history.undo()).toEqual({ name: NAME, stage: 'terrain', subMap: null });
    expect(model.main.script).toBe(before);
    commitWeather(model, history, null, (script) => script, NAME);
    expect(history.nextUndo).toBeNull();
  });
});
