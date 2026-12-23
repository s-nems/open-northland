import { describe, expect, it } from 'vitest';
import { footfallLogicTypes, marksGround } from '../../../src/data/effects/index.js';
import { MONSTER_MARKS } from '../../support/tribe-marks.js';

const MEADOW = 2;
const SAND = 4;
const SNOW = 7;
describe('marksGround', () => {
  it('lets every adult step print but the young and a tribe the pack gives no footprints', () => {
    const [viking, weresnake, dragon] = [1, 5, 42];
    expect(marksGround({ tribe: viking }, MONSTER_MARKS)).toBe(true);
    expect(marksGround({ tribe: dragon }, MONSTER_MARKS)).toBe(true);
    expect(marksGround({ tribe: weresnake }, MONSTER_MARKS)).toBe(false);
    expect(marksGround({ tribe: weresnake }, undefined)).toBe(true);
    expect(marksGround({ tribe: viking, young: true }, MONSTER_MARKS)).toBe(false);
  });
});

describe('footfallLogicTypes', () => {
  it('counts sand drawn with a snow texture as snow, and leaves other sand alone', () => {
    const types = footfallLogicTypes([
      { logicType: SNOW, texture: 'snow.pcx' },
      { logicType: SAND, texture: 'snow.pcx' },
      { logicType: SAND, texture: 'desert.pcx' },
      { logicType: MEADOW, texture: 'snow.pcx' },
    ]);
    expect(types).toEqual([SNOW, SNOW, SAND, MEADOW]);
  });
});
