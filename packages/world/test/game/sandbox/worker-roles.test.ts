import { rebaseSlotJob } from '@open-northland/content/catalog/ids/index';
import {
  JOB_ARCHER,
  JOB_ARCHER_LONG,
  JOB_CARRIER,
  JOB_COLLECTOR,
  JOB_SOLDIER_BROADSWORD,
  JOB_SOLDIER_UNARMED,
} from '@open-northland/content/catalog/jobs';
import { BUILDING_KIND } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  assignmentPriority,
  assignmentPriorityFor,
  trainsRatherThanEmploys,
  workerRoleOf,
} from '../../../src/game/sandbox/worker-roles.js';

/**
 * The right-click worker-role classification over REAL extracted content (the browser scene/map path),
 * whose building worker slots carry the raw `jobtypes.ini` job ids - NOT the sandbox-rebased ids the
 * headless twin uses. This is the path that regressed once interactive views started running on real
 * content: a warehouse's raw hunter(15)/fisher(22) slots were misclassified as craftsmen and offered
 * ahead of the carrier, so a right-click made a settler a hunter instead of a carrier.
 */

// Raw jobtypes.ini ids as they appear in the extracted `ir.json` building worker slots (real content).
// The app names only the two shared trades (collector/carrier); the un-rebased craft/gather ids have no
// app constant, so pin them here with their source.
const REAL_JOB = {
  carrier: JOB_CARRIER, // 24
  collector: JOB_COLLECTOR, // 8
  hunter: 15,
  fisher: 22,
  farmer: 18,
  miller: 19,
  potter: 11, // an in-house craftsman (jobtypes.ini)
} as const;

// Real ir.json worker slots, verbatim shapes (stock_00 / work_mill_00 / work_farm_00).
const WAREHOUSE_SLOTS = [
  { jobType: REAL_JOB.carrier, count: 3 },
  { jobType: REAL_JOB.collector, count: 3 },
  { jobType: REAL_JOB.fisher, count: 3 },
  { jobType: REAL_JOB.hunter, count: 3 },
];

const FARM_SLOTS = [
  { jobType: REAL_JOB.farmer, count: 4 },
  { jobType: REAL_JOB.carrier, count: 1 },
];

describe('workerRoleOf classifies the raw real trades', () => {
  it('recognizes the outdoor gatherers by their raw ids (not only the rebased sandbox ids)', () => {
    expect(workerRoleOf(REAL_JOB.collector)).toBe('gatherer');
    expect(workerRoleOf(REAL_JOB.hunter)).toBe('gatherer');
    expect(workerRoleOf(REAL_JOB.fisher)).toBe('gatherer');
  });

  it("makes a tower's soldier a garrison, by his trade as by the bow class he is played as", () => {
    expect([JOB_SOLDIER_UNARMED, JOB_ARCHER, JOB_ARCHER_LONG].map(workerRoleOf)).toEqual([
      'garrison',
      'garrison',
      'garrison',
    ]);
  });
});

describe('assignmentPriority over real building slots', () => {
  it('a warehouse offers a settler without a trade only its carrier, never a gatherer slot', () => {
    expect(assignmentPriority(WAREHOUSE_SLOTS)).toEqual([REAL_JOB.carrier]);
  });
});

describe('assignmentPriorityFor keeps the settler`s current trade', () => {
  it('a plain/idle settler on a warehouse becomes a carrier, not a hunter', () => {
    expect(assignmentPriorityFor(undefined, WAREHOUSE_SLOTS)).toEqual([REAL_JOB.carrier]);
  });

  it('a carrier on a farm stays a carrier - its offered trade is promoted ahead of the farmer', () => {
    expect(assignmentPriorityFor(REAL_JOB.carrier, FARM_SLOTS)).toEqual([REAL_JOB.carrier, REAL_JOB.farmer]);
  });

  it('a soldier sent to the headquarters or a storehouse gets no slot, whatever his class', () => {
    // stock_00..02 and the headquarters share these slots in the pack; none is a soldier post.
    const soldiers = [JOB_SOLDIER_UNARMED, JOB_SOLDIER_BROADSWORD, JOB_ARCHER, JOB_ARCHER_LONG];
    expect(soldiers.map((job) => assignmentPriorityFor(job, WAREHOUSE_SLOTS))).toEqual(
      soldiers.map(() => []),
    );
  });

  it('offers a collector at a workshop the craft first, its own gatherer slot next, the carrier last', () => {
    const POTTERY_SLOTS = [
      { jobType: REAL_JOB.collector, count: 1 },
      { jobType: REAL_JOB.potter, count: 1 },
      { jobType: REAL_JOB.carrier, count: 1 },
    ];
    expect(assignmentPriorityFor(REAL_JOB.collector, POTTERY_SLOTS)).toEqual([
      REAL_JOB.potter,
      REAL_JOB.collector,
      REAL_JOB.carrier,
    ]);
  });

  it('posts a gatherer at a warehouse in its own trade, with the carrier as the fallback', () => {
    expect(assignmentPriorityFor(REAL_JOB.hunter, WAREHOUSE_SLOTS)).toEqual([
      REAL_JOB.hunter,
      REAL_JOB.carrier,
    ]);
    // A raw collector lines up with the sandbox's rebased collector slot.
    const rebasedWarehouse = WAREHOUSE_SLOTS.map((s) => ({ jobType: rebaseSlotJob(s.jobType) }));
    expect(assignmentPriorityFor(REAL_JOB.collector, rebasedWarehouse)).toEqual([
      rebaseSlotJob(REAL_JOB.collector),
      rebaseSlotJob(REAL_JOB.carrier),
    ]);
  });
});

describe('trainsRatherThanEmploys - the barracks right-click split', () => {
  // The real ir.json barracks: `kind: training`, carrier slots only.
  const BARRACKS = { kind: BUILDING_KIND.training, workers: [{ jobType: REAL_JOB.carrier, count: 4 }] };

  it('drills every trade the training house does not employ, including a settler with none', () => {
    expect(trainsRatherThanEmploys(BARRACKS, REAL_JOB.collector)).toBe(true);
    expect(trainsRatherThanEmploys(BARRACKS, REAL_JOB.miller)).toBe(true);
    expect(trainsRatherThanEmploys(BARRACKS, undefined)).toBe(true);
  });

  it('leaves a carrier to the post that keeps the barracks stocked', () => {
    expect(trainsRatherThanEmploys(BARRACKS, REAL_JOB.carrier)).toBe(false);
  });
});
