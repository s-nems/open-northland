import { describe, expect, it } from 'vitest';
import { playedJobLookup } from '../../../src/content/ir/played-jobs.js';
import type { ContentIr } from '../../../src/content/ir/rows.js';

const VIKING = 1;
const SOLDIER = 31;
const LONG_BOWMAN = 41;
const LONG_BOW_ROW = 7;
const LONG_BOW_GOOD = 52;
const HERO = 42;
const XENA = 5;
const XENA_JOB = 47;

const ir: ContentIr = {
  jobs: [
    { typeId: SOLDIER, id: 'soldier_unarmed', plays: { profession: SOLDIER } },
    { typeId: LONG_BOWMAN, id: 'soldier_bow_long', plays: { profession: SOLDIER, armed: true } },
    { typeId: HERO, id: 'hero_unarmed', plays: { profession: HERO, hero: 1 } },
    { typeId: XENA_JOB, id: 'heroine_bow_xena', plays: { profession: HERO, hero: XENA } },
  ],
  heroes: [{ typeId: XENA, id: 'xena', playedJob: XENA_JOB, female: true }],
  weapons: [{ typeId: LONG_BOW_ROW, tribeType: VIKING, jobType: LONG_BOWMAN, goodType: LONG_BOW_GOOD }],
};

describe('playedJobLookup', () => {
  it("plays a soldier as the class of the weapon row he holds, else of his slot's good, a hero as his hero", () => {
    const playedJobOf = playedJobLookup(ir);
    expect(playedJobOf({ tribe: VIKING, jobType: SOLDIER, weaponTypeId: LONG_BOW_ROW })).toBe(LONG_BOWMAN);
    expect(playedJobOf({ tribe: VIKING, jobType: SOLDIER, weaponGood: LONG_BOW_GOOD })).toBe(LONG_BOWMAN);
    expect(playedJobOf({ tribe: VIKING, jobType: SOLDIER })).toBe(SOLDIER);
    expect(playedJobOf({ tribe: VIKING, jobType: HERO, hero: XENA })).toBe(XENA_JOB);
  });
});
