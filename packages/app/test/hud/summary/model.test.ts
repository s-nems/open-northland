import {
  JOB_BABY_FEMALE,
  JOB_BABY_MALE,
  JOB_BUILDER,
  JOB_CHILD_FEMALE,
  JOB_CHILD_MALE,
  JOB_CIVILIST,
  JOB_HERO_SWORD,
  JOB_HEROINE_BOW,
  JOB_IDLE,
  JOB_SOLDIER_SWORD,
  JOB_WOMAN,
} from '@open-northland/content/catalog/jobs';
import type { HudModel, JobCount, StockCount } from '@open-northland/render';
import { IDLE_JOB, TICKS_PER_SECOND } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { formatPeaceLeft, summaryPopulation, summaryStocks } from '../../../src/hud/summary/model.js';

const WOODCUTTER = 8;
const LOCAL = 0;

/** Good type ids for the string ids under test; the real numbering is the content set's. */
const TYPE_BY_ID = new Map<string, number>([
  ['wood', 5],
  ['stone', 3],
  ['wheat', 4],
  ['mead', 43],
  ['sword_short', 41],
  ['shoes', 30],
  ['coin', 8],
  ['amulet_speed', 55],
  ['honey', 12],
  ['food_simple', 16],
  ['food_extra', 17],
  ['bread', 19],
  ['candy', 20],
  ['meat', 21],
  ['sheep', 57],
  ['cattle', 58],
  ['chest', 64],
  ['water', 101],
]);
const ID_BY_TYPE = new Map([...TYPE_BY_ID].map(([id, type]) => [type, id] as const));
const goodIdOf = (goodType: number): string | undefined => ID_BY_TYPE.get(goodType);
const typeOf = (goodId: string): number => {
  const type = TYPE_BY_ID.get(goodId);
  if (type === undefined) throw new Error(`no type for ${goodId}`);
  return type;
};

function model(jobs: readonly JobCount[], stocks: readonly StockCount[] = [], tick = 0): HudModel {
  return {
    tick,
    player: LOCAL,
    population: jobs.reduce((sum, job) => sum + job.count, 0),
    jobs,
    stocks,
  };
}

describe('summaryPopulation', () => {
  it('splits adults by the Female tally, men by the army band, trade and builders, and children by sex', () => {
    const out = summaryPopulation(
      model([
        { jobType: JOB_BABY_FEMALE, count: 1, female: 1 },
        { jobType: JOB_BABY_MALE, count: 1, female: 0 },
        { jobType: JOB_CHILD_FEMALE, count: 2, female: 2 },
        { jobType: JOB_CHILD_MALE, count: 1, female: 0 },
        { jobType: JOB_WOMAN, count: 3, female: 3 },
        { jobType: IDLE_JOB, count: 1, female: 0 }, // an unassigned man is a civilian
        { jobType: JOB_IDLE, count: 1, female: 0 }, // and so is one on the `none` job
        { jobType: JOB_CIVILIST, count: 2, female: 0 },
        { jobType: WOODCUTTER, count: 4, female: 1 }, // a woman in a trade stays a woman
        { jobType: JOB_BUILDER, count: 3, female: 1 }, // the men among the builders are workers
        { jobType: JOB_SOLDIER_SWORD, count: 2, female: 0 },
        { jobType: JOB_HERO_SWORD, count: 1, female: 0 },
        { jobType: JOB_HEROINE_BOW, count: 1, female: 1 }, // a heroine counts as a soldier, not a woman
      ]),
    );
    expect(out).toEqual({
      women: 5,
      men: 13,
      soldiers: 4,
      civilians: 4,
      workers: 5,
      builders: 2,
      children: 5,
      girls: 3,
      boys: 2,
      total: 23,
    });
  });
});

describe('summaryStocks', () => {
  it('appends an unlisted stocked good to "other", excluding live herds', () => {
    const out = summaryStocks(
      model(
        [],
        [
          { goodType: typeOf('sheep'), amount: 6 },
          { goodType: typeOf('cattle'), amount: 4 },
          { goodType: typeOf('chest'), amount: 1 },
          { goodType: typeOf('coin'), amount: 3 },
          { goodType: 999, amount: 5 }, // no catalog id: not a good
        ],
      ),
      goodIdOf,
    );
    const other = out[4];
    expect(other?.total).toBe(4);
    // Both columns list seven goods, so the tie sends the extra to the first one.
    expect(other?.columns[0]?.at(-1)).toEqual({ goodId: 'chest', amount: 1 });
    expect(other?.columns.flat().some((row) => row.goodId === 'sheep' || row.goodId === 'cattle')).toBe(
      false,
    );
    expect(
      out.flatMap((c) => c.columns.flat()).some((row) => row.goodId === 'chest' && row.amount === 0),
    ).toBe(false);
  });

  it('tallies a dish still in its workshop as the edible it leaves as, under food', () => {
    const out = summaryStocks(
      model(
        [],
        [
          { goodType: typeOf('bread'), amount: 8 },
          { goodType: typeOf('meat'), amount: 4 },
          { goodType: typeOf('food_simple'), amount: 2 },
          { goodType: typeOf('candy'), amount: 3 },
          { goodType: typeOf('food_extra'), amount: 1 },
          { goodType: typeOf('honey'), amount: 12 },
        ],
      ),
      goodIdOf,
    );
    const food = out[0];
    expect(food?.total).toBe(30);
    expect(food?.columns[0]?.map((row) => [row.goodId, row.amount])).toEqual([
      ['wheat', 0],
      ['flour', 0],
      ['food_simple', 14],
      ['food_extra', 4],
      ['honey', 12],
      ['mead', 0],
    ]);
    expect(out[4]?.total).toBe(0);
  });
});

describe('formatPeaceLeft', () => {
  const END = TICKS_PER_SECOND * 3600;

  it('counts a started second, so it never reads 0:00 while the peace holds', () => {
    expect(formatPeaceLeft(END, END - 1)).toBe('0:01');
    expect(formatPeaceLeft(END, END - TICKS_PER_SECOND - 1)).toBe('0:02');
  });
});
