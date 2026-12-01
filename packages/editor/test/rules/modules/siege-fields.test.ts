import { describe, expect, it } from 'vitest';
import { siegeOf } from '../../../src/rules/modules/siege.js';
import {
  blankSiegePart,
  setSiegeName,
  setSiegeNumber,
  setSiegePart,
  setSiegePlace,
  siegeBounds,
  siegeNumber,
} from '../../../src/rules/modules/siege-fields.js';
import { siegeScript } from '../../fixtures/siege.js';
import { canonicalScript } from '../../support/canonical-script.js';

describe('siege fields', () => {
  it('sets a number within the schema bounds and names the step after its field', () => {
    const edit = setSiegeNumber(siegeScript(), 'guardBase', 150);
    expect(siegeOf(edit.script).guard.base).toBe(150);
    expect(edit.step).toEqual({ key: 'rules.addons.siege.steps.guardBase', params: {} });
    expect(() => setSiegeNumber(siegeScript(), 'guardBase', 2001)).toThrow(RangeError);
    expect(() => setSiegeNumber(siegeScript(), 'repeatEvery', 59)).toThrow(RangeError);
    expect(() => setSiegeNumber(siegeScript(), 'endDeadPct', 0)).toThrow(RangeError);
  });

  it("keeps the refill's start at most at its max, and its max at least at its start", () => {
    const siege = siegeOf(siegeScript());
    expect(siegeBounds(siege, 'refillBase')).toEqual({ min: 0, max: 16 });
    expect(siegeBounds(siege, 'refillMax')).toEqual({ min: 2, max: 500 });
    expect(() => setSiegeNumber(siegeScript(), 'refillBase', 17)).toThrow(RangeError);
  });

  it('records nothing for a value the field already holds', () => {
    const script = siegeScript();
    expect(setSiegeNumber(script, 'builders', 8).script).toBe(script);
    expect(setSiegeName(script, 'tribe', 'frank').script).toBe(script);
    expect(setSiegePlace(script, 'keepPoint', { hx: 4, hy: 2 }).script).toBe(script);
  });

  it('switches a part off and back on with the values kept, and a field of a part that is off reads nothing', () => {
    const script = siegeScript();
    const kept = siegeOf(script).landings;
    if (kept === undefined) throw new Error('no fixture landings');
    const off = setSiegePart(script, 'landings', null);
    expect(siegeNumber(siegeOf(off.script), 'peoplePerShip')).toBeUndefined();
    expect(canonicalScript(off.script)).toStrictEqual(off.script);
    expect(setSiegePart(off.script, 'landings', kept).script).toEqual(script);
    expect(() => setSiegeNumber(off.script, 'peoplePerShip', 4)).toThrow();
  });

  it("plants a new part's porters' flag at the keep", () => {
    const siege = siegeOf(siegeScript());
    expect(blankSiegePart(siege, 'porters')).toMatchObject({ at: { hx: 4, hy: 2 } });
  });
});
