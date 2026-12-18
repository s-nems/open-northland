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
import { IDLE_JOB, TICKS_PER_MINUTE, TICKS_PER_SECOND } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  formatPeaceLeft,
  formatSimClock,
  formatSimMinutes,
  SUMMARY_CATEGORIES,
  summaryPopulation,
  summaryStocks,
} from '../../../src/hud/summary/model.js';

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

  it('reads all zeros off an empty seat', () => {
    expect(summaryPopulation(model([]))).toEqual({
      women: 0,
      men: 0,
      soldiers: 0,
      civilians: 0,
      workers: 0,
      builders: 0,
      children: 0,
      girls: 0,
      boys: 0,
      total: 0,
    });
  });
});

describe('summaryStocks', () => {
  it('lists every catalogued row in its fixed order, zeros included, and totals each category', () => {
    const out = summaryStocks(
      model(
        [],
        [
          { goodType: typeOf('stone'), amount: 18 },
          { goodType: typeOf('wood'), amount: 42 },
          { goodType: typeOf('wheat'), amount: 12 },
          { goodType: typeOf('mead'), amount: 3 },
          { goodType: typeOf('sword_short'), amount: 2 },
        ],
      ),
      goodIdOf,
    );
    expect(out.map((category) => [category.id, category.total])).toEqual([
      ['food', 15],
      ['materials', 60],
      ['armament', 2],
      ['equipment', 0],
      ['other', 0],
    ]);
    const materials = out[1];
    expect(materials?.columns.map((column) => column.map((row) => row.goodId))).toEqual(
      SUMMARY_CATEGORIES[1]?.columns,
    );
    expect(materials?.columns[0]?.slice(0, 3)).toEqual([
      { goodId: 'wood', amount: 42 },
      { goodId: 'stone', amount: 18 },
      { goodId: 'mud', amount: 0 },
    ]);
    const equipment = out[3];
    expect(equipment?.columns[0]?.every((row) => row.amount === 0)).toBe(true);
    expect(equipment?.columns[0]?.map((row) => row.goodId)).toContain('shoes');
  });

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

  it('heads the "other" columns with herbs and the coin, potions under one and amulets under the other', () => {
    const other = summaryStocks(model([], []), goodIdOf)[4];
    expect(other?.columns.map((column) => column[0]?.goodId)).toEqual(['herb', 'coin']);
    expect(other?.columns[0]?.slice(1).every((row) => row.goodId.startsWith('potion_'))).toBe(true);
    expect(other?.columns[1]?.slice(1).every((row) => row.goodId.startsWith('amulet_'))).toBe(true);
  });

  it('never reports water, however much a well holds', () => {
    const out = summaryStocks(model([], [{ goodType: typeOf('water'), amount: 9 }]), goodIdOf);
    expect(out.flatMap((c) => c.columns.flat()).some((row) => row.goodId === 'water')).toBe(false);
    expect(out.map((c) => c.total)).toEqual([0, 0, 0, 0, 0]);
  });

  it('leaves an unlisted good with nothing on hand out entirely', () => {
    const out = summaryStocks(model([], [{ goodType: typeOf('chest'), amount: 0 }]), goodIdOf);
    expect(out[4]?.columns.flat().some((row) => row.goodId === 'chest')).toBe(false);
    expect(out[4]?.columns.map((column) => column.length)).toEqual(
      SUMMARY_CATEGORIES[4]?.columns.map((column) => column.length),
    );
  });
});

describe('formatSimClock', () => {
  it('prints elapsed sim time as h:mm:ss with the hour always shown', () => {
    expect(formatSimClock(0)).toBe('0:00:00');
    expect(formatSimClock(TICKS_PER_SECOND * (24 * 60 + 8))).toBe('0:24:08');
    expect(formatSimClock(TICKS_PER_SECOND * (3600 + 24 * 60 + 8))).toBe('1:24:08');
    expect(formatSimClock(TICKS_PER_SECOND * 3600 * 11)).toBe('11:00:00');
  });

  it('floors a partial second, so the reading never runs ahead of the sim', () => {
    expect(formatSimClock(TICKS_PER_SECOND * 5 - 1)).toBe('0:00:04');
  });
});

describe('formatPeaceLeft', () => {
  const END = TICKS_PER_SECOND * 3600;
  it('prints the peace left as m:ss with the minutes unbounded', () => {
    expect(formatPeaceLeft(TICKS_PER_SECOND * 90 * 60, 0)).toBe('90:00');
    expect(formatPeaceLeft(END, END - TICKS_PER_SECOND * (42 * 60 + 17))).toBe('42:17');
  });

  it('counts a started second, so it never reads 0:00 while the peace holds', () => {
    expect(formatPeaceLeft(END, END - 1)).toBe('0:01');
    expect(formatPeaceLeft(END, END - TICKS_PER_SECOND - 1)).toBe('0:02');
  });
});

describe('formatSimMinutes', () => {
  it('prints game time as h:mm in whole minutes with the hour always shown', () => {
    expect(formatSimMinutes(TICKS_PER_MINUTE * 5 - 1)).toBe('0:04');
    expect(formatSimMinutes(TICKS_PER_MINUTE * 84)).toBe('1:24');
  });
});
