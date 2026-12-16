import { describe, expect, it } from 'vitest';
import { deleteFromScript } from '../../../src/rules/script/delete.js';
import { placeAtStart, setPlaceFollows, setPlaceSpot } from '../../../src/rules/script/places.js';
import { rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

describe('a place on the map', () => {
  it('moves a place and sizes an area or a square, naming the step by what changed', () => {
    const script = rulesScript();
    const moved = setPlaceSpot(script, 'a1', { hx: 7, hy: 8 });
    expect(moved.script.places[1]).toEqual({
      id: 'a1',
      kind: 'area',
      hx: 7,
      hy: 8,
      range: 5,
      label: 'Wioska',
    });
    expect(moved.step.key).toBe('rules.steps.moveArea');
    expect(moved.script.folders).toBe(script.folders);
    const sized = setPlaceSpot(script, 'sq1', { hx: 40, hy: 42, size: 9 });
    expect(sized.script.places[3]).toEqual({ id: 'sq1', kind: 'square', hx: 40, hy: 42, range: 9 });
    expect(sized.step.key).toBe('rules.steps.squareHalf');
    expect(setPlaceSpot(script, 'a1', { hx: 20, hy: 22, size: 6 }).step.key).toBe('rules.steps.areaRange');
    expect(setPlaceSpot(script, 'p1', { hx: 1, hy: 2, size: 4 }).script.places[0]).toEqual({
      id: 'p1',
      kind: 'point',
      hx: 1,
      hy: 2,
      label: 'Plaża',
    });
    expect(setPlaceSpot(script, 'a1', { hx: 20, hy: 22, size: 5 }).script).toBe(script);
    expect(canonicalScript(sized.script)).toStrictEqual(sized.script);
    expect(() => setPlaceSpot(script, 'a1', { hx: 1.5, hy: 2 })).toThrow(RangeError);
    expect(() => setPlaceSpot(script, 'a1', { hx: 1, hy: 2, size: -1 })).toThrow(RangeError);
  });

  it('follows a group from where its first placed member stands, until the group goes', () => {
    const script = rulesScript();
    const follows = setPlaceFollows(script, 'a1', 'gp200').script;
    const area = follows.places[1];
    expect(area).toMatchObject({ id: 'a1', hx: 20, hy: 22, follows: 'gp200' });
    if (area === undefined) throw new Error('no area');
    expect(placeAtStart(area, follows.units)).toMatchObject({ hx: 2, hy: 2, range: 5 });
    expect(canonicalScript(follows)).toStrictEqual(follows);
    expect(setPlaceFollows(follows, 'a1', null).script).toEqual(script);
    expect(deleteFromScript(follows, 'gp200').script.places[1]).toEqual(script.places[1]);
  });
});
