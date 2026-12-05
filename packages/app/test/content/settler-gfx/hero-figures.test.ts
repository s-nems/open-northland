import { describe, expect, it } from 'vitest';
import { VIKING } from '../../../src/catalog/buildings.js';
import { BYZANTINE, FRANK } from '../../../src/catalog/civilizations.js';
import { JOB_ARCHER_LONG, JOB_HERO, JOB_HERO_SWORD, JOB_HEROINE_BOW } from '../../../src/catalog/jobs.js';
import type { ContentIr, JobGraphicsRow } from '../../../src/content/ir/rows.js';
import { heroFigures } from '../../../src/content/settler-gfx/hero-figures.js';

/** Bjarni's and the heroine's numbers in the heroes lane. */
const BJARNI = 3;
const XENA = 5;

const record = (tribe: number, job: number): JobGraphicsRow => ({
  tribe,
  job,
  body: 'data/engine2d/bin/bobs/cr_hum_body_00.bmd',
  heads: [],
  randomPalettes: [],
});

describe('heroFigures', () => {
  it("names the heroes a tribe draws with its own record, but not the Frankish heroine's Santa", () => {
    const ir: ContentIr = {
      jobs: [
        { typeId: JOB_ARCHER_LONG, id: 'soldier_bow_long' },
        { typeId: JOB_HERO_SWORD, id: 'hero_sword_bjarni', plays: { profession: JOB_HERO, hero: BJARNI } },
        { typeId: JOB_HEROINE_BOW, id: 'heroine_bow_xena', plays: { profession: JOB_HERO, hero: XENA } },
      ],
      jobGraphics: [
        record(VIKING, JOB_ARCHER_LONG),
        record(VIKING, JOB_HERO_SWORD),
        record(BYZANTINE, JOB_HEROINE_BOW),
        record(FRANK, JOB_HEROINE_BOW),
      ],
    };
    expect(heroFigures(ir)).toEqual([
      { tribe: VIKING, job: JOB_HERO_SWORD, hero: BJARNI },
      { tribe: BYZANTINE, job: JOB_HEROINE_BOW, hero: XENA },
    ]);
  });
});
