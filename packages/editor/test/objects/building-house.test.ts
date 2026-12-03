import { describe, expect, it } from 'vitest';
import {
  atHouseStage,
  contentHouses,
  houseKey,
  houseOf,
  houseStage,
  withHouse,
} from '../../src/objects/building-house.js';

const HALL = { houseType: 'headquarters', set: 'viking', variant: 'hall' } as const;
const LAST_STAGE = 2;

describe('a building’s house', () => {
  it('is written without a first stage or a variant it lacks, and nothing else of its unit', () => {
    const unit = { id: 'u1', houseType: 'home', set: 'viking', stage: 0, hx: 4, hy: 6 };
    expect(houseOf(unit)).toEqual({ houseType: 'home', set: 'viking' });
    expect(houseOf({ ...HALL, stage: LAST_STAGE })).toEqual({ ...HALL, stage: LAST_STAGE });
  });

  it('replaces the whole house of a unit, leaving no variant or stage of the old one', () => {
    const unit = { id: 'u1', hx: 4, hy: 6, ...HALL, stage: LAST_STAGE };
    expect(withHouse(unit, { houseType: 'home', set: 'frank' })).toEqual({
      id: 'u1',
      hx: 4,
      hy: 6,
      houseType: 'home',
      set: 'frank',
    });
  });

  it('keys a house the same with its first stage written or left out, and apart by set, variant and stage', () => {
    expect(houseKey({ ...HALL, stage: 0 })).toBe(houseKey(HALL));
    const keys = [
      HALL,
      { ...HALL, set: 'frank' },
      { ...HALL, variant: 'ship' },
      { houseType: HALL.houseType, set: HALL.set },
      atHouseStage(HALL, LAST_STAGE),
    ].map(houseKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('moves along the stages of its look, back to the first without a trace', () => {
    const late = atHouseStage(HALL, LAST_STAGE);
    expect(houseStage(late)).toBe(LAST_STAGE);
    expect(atHouseStage(late, 0)).toEqual(HALL);
    expect(houseStage(HALL)).toBe(0);
  });

  it('lists every look of the content at each of its stages', () => {
    const buildingLooks = [
      { ...HALL, stages: LAST_STAGE + 1 },
      { houseType: 'home', set: 'viking', stages: 1 },
    ];
    expect(contentHouses({ buildingLooks })).toEqual([
      HALL,
      { ...HALL, stage: 1 },
      { ...HALL, stage: LAST_STAGE },
      { houseType: 'home', set: 'viking' },
    ]);
  });
});
