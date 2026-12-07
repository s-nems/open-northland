import { NEUTRAL_TINT_COLOUR } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { LIGHT_MOODS, type WeatherChange, weatherChange } from '../../../src/rules/recipes/weather.js';
import { RANGE_MAX } from '../../../src/rules/slots.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = { folder: 'Pogoda i światło', rule: 'Pogoda', back: 'Pogoda wraca', wholeMap: 'Cała mapa' };
const SNOW: WeatherChange = {
  sky: { kind: 'snow', density: 4000 },
  where: 'wholeMap',
  light: 'night',
  trigger: { kind: 'time', seconds: 600 },
  seconds: 300,
};

describe('„Pogoda i światło”', () => {
  it('snows over the whole map with the night light, then clears it and turns the light normal after a time', () => {
    const { model } = openWithScript(rulesScript());
    const { width, height } = model.main.terrain;
    const places = model.main.script.places.length;
    const { script } = swapped(model, weatherChange(model, null, SNOW, NAMES));
    const [square, area] = script.places.slice(places);
    // Both places stand at the middle node and reach every cell of the map.
    expect(square).toMatchObject({ kind: 'square', hx: width, hy: height, range: Math.max(width, height) });
    expect(area).toMatchObject({ kind: 'area', hx: width, hy: height, label: 'Cała mapa' });
    expect(area?.kind === 'area' && area.range <= RANGE_MAX && area.range > width + height).toBe(true);
    const [change, back] = script.folders.at(-1)?.rules ?? [];
    expect(change).toMatchObject({
      active: true,
      conditions: [{ kind: 'timePassed', seconds: 600 }],
      actions: [
        { kind: 'setWeather', square: square?.id, weather: 'snow', density: 4000 },
        { kind: 'tintArea', area: area?.id, tint: LIGHT_MOODS.night, landOnly: false },
        { kind: 'switchOnRule', rule: back?.id },
      ],
    });
    expect(back).toMatchObject({
      conditions: [{ kind: 'timePassed', seconds: 300 }],
      actions: [
        { kind: 'setWeather', square: square?.id, weather: 'rain', density: 0 },
        { kind: 'tintArea', area: area?.id, tint: NEUTRAL_TINT_COLOUR, landOnly: false },
      ],
    });
    // A second change over the whole map takes the places it made the first time.
    const again = swapped(model, weatherChange(model, null, SNOW, NAMES)).script;
    expect(again.places).toHaveLength(places + 2);
  });

  it('rains over a square for good, keeping the light, and refuses a change of nothing', () => {
    const { model } = openWithScript(rulesScript());
    const values: WeatherChange = {
      ...SNOW,
      sky: { kind: 'rain', density: 1000 },
      where: { held: 'sq1' },
      light: null,
      seconds: null,
    };
    const rules =
      swapped(model, weatherChange(model, null, values, NAMES)).script.folders.at(-1)?.rules ?? [];
    expect(rules.map((rule) => rule.actions)).toEqual([
      [{ kind: 'setWeather', square: 'sq1', weather: 'rain', density: 1000 }],
    ]);
    expect(() => weatherChange(model, null, { ...values, sky: null }, NAMES)).toThrow(RangeError);
  });
});
