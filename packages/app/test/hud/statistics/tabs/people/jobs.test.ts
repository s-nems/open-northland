import { IDLE_JOB } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import type { SeatPerson } from '../../../../../src/hud/statistics/seat-people.js';
import {
  type JobRow,
  jobRows,
  nextVacancy,
  peopleIndex,
  vacantOf,
} from '../../../../../src/hud/statistics/tabs/people/jobs.js';

const CIVILIAN = 6;
const BUILDER = 7;
const JOINER = 9;
const CARRIER = 24;
const SOLDIER = 31;
const SPEARMAN = 33;
const JOINERY = 23;
const TOWER = 40;

const content = {
  jobs: [
    { typeId: CIVILIAN },
    { typeId: BUILDER },
    { typeId: JOINER },
    { typeId: CARRIER },
    { typeId: SOLDIER },
    { typeId: SPEARMAN, plays: { profession: SOLDIER } },
  ],
  buildings: [
    {
      typeId: JOINERY,
      workers: [
        { jobType: JOINER, count: 2 },
        { jobType: CARRIER, count: 1 },
      ],
    },
    { typeId: TOWER, workers: [{ jobType: SOLDIER, count: 3 }] },
  ],
};

let nextId = 1;
const person = (kind: SeatPerson['kind'], jobType: number | null): SeatPerson => ({
  id: nextId++,
  kind,
  jobType,
  monster: false,
  female: false,
  fightPct: null,
  housed: true,
  held: [],
});

const row = (rows: readonly JobRow[], key: number): JobRow => {
  const found = rows.find((r) => r.key === key);
  if (found === undefined) throw new Error(`no row ${key}`);
  return found;
};

describe('jobRows', () => {
  it("counts a post filled by its own trade only, up to what it offers, a soldier's class under the soldier", () => {
    const index = peopleIndex(content);
    const joiners = [1, 2, 3, 4].map(() => person('worker', JOINER));
    const spearman = person('soldier', SPEARMAN);
    const people = [
      ...joiners,
      person('worker', CARRIER),
      spearman,
      person('worker', BUILDER),
      person('civilian', CIVILIAN),
      person('woman', null),
      person('child', null),
    ];
    const staffing = [
      { id: 100, type: JOINERY, staff: [JOINER, CARRIER] },
      // A third joiner posted where two posts stand fills two of them.
      { id: 101, type: JOINERY, staff: [JOINER, JOINER, JOINER] },
      { id: 102, type: TOWER, staff: [SPEARMAN] },
    ];
    const rows = jobRows(index, people, staffing, String, (a, b) => a.localeCompare(b));

    expect(row(rows, JOINER).people).toHaveLength(4);
    expect(row(rows, JOINER).posts).toEqual({ staffed: 3, total: 4, vacantAt: [100] });
    expect(row(rows, CARRIER).posts).toEqual({ staffed: 1, total: 2, vacantAt: [101] });
    expect(row(rows, SOLDIER).people).toEqual([spearman.id]);
    expect(vacantOf(row(rows, SOLDIER))).toBe(2);
    // No building employs a builder or an idle man; women and children hold no trade.
    expect(row(rows, BUILDER).posts).toBeNull();
    expect(row(rows, IDLE_JOB).posts).toBeNull();
    expect(rows.map((r) => r.key).sort((a, b) => a - b)).toEqual(
      [IDLE_JOB, BUILDER, JOINER, CARRIER, SOLDIER].sort((a, b) => a - b),
    );
  });

  it('lists a trade the seat has posts for and nobody holds', () => {
    const rows = jobRows(peopleIndex(content), [], [{ id: 7, type: TOWER, staff: [] }], String, (a, b) =>
      a.localeCompare(b),
    );
    expect(rows).toEqual([
      { key: SOLDIER, name: String(SOLDIER), people: [], posts: { staffed: 0, total: 3, vacantAt: [7] } },
    ]);
  });
});

describe('nextVacancy', () => {
  it('walks the buildings with a free post by id and starts over after the last', () => {
    const vacant: JobRow = {
      key: JOINER,
      name: 'joiner',
      people: [],
      posts: { staffed: 0, total: 4, vacantAt: [100, 105] },
    };
    expect(nextVacancy(vacant, null)).toBe(100);
    expect(nextVacancy(vacant, 100)).toBe(105);
    expect(nextVacancy(vacant, 105)).toBe(100);
    expect(nextVacancy({ ...vacant, posts: null }, null)).toBeNull();
  });
});
