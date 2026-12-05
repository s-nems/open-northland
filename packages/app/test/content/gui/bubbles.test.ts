import { describe, expect, it } from 'vitest';
import { JOB_HERO, JOB_HERO_SWORD, JOB_HEROINE_BOW } from '../../../src/catalog/jobs.js';
import { importMarkerExemption } from '../../../src/content/gui/bubbles.js';

const VIKING = 1;
const FRANK = 2;
const BYZANTINE = 3;
const DRUID_JOB = 20;
/** Bjarni's and the heroine's numbers in the heroes lane. */
const BJARNI = 3;
const XENA = 5;

const exempt = importMarkerExemption([
  { typeId: DRUID_JOB, plays: { profession: DRUID_JOB } },
  { typeId: JOB_HERO_SWORD, plays: { profession: JOB_HERO, hero: BJARNI } },
  { typeId: JOB_HEROINE_BOW, plays: { profession: JOB_HERO, hero: XENA } },
]);

const hero = (which: number) => ({ jobType: JOB_HERO, hero: which });

describe('importMarkerExemption', () => {
  it('exempts every hero, the heroine included, but the Frankish heroine slot', () => {
    expect(exempt(VIKING, hero(BJARNI))).toBe(true);
    expect(exempt(BYZANTINE, hero(XENA))).toBe(true);
    expect(exempt(FRANK, hero(XENA))).toBe(false);
  });

  it('never exempts a non-hero', () => {
    expect(exempt(VIKING, { jobType: DRUID_JOB })).toBe(false);
    expect(exempt(FRANK, { jobType: DRUID_JOB })).toBe(false);
  });
});
