import { describe, expect, it } from 'vitest';
import {
  Building,
  BuildingOutput,
  JobAssignment,
  markBuildingFinished,
  OUTPUT_BUCKET_TICKS,
  OUTPUT_BUCKETS,
  outputWindowStart,
  outputWithin,
  recordBuildingOutput,
  recordWorkerOutput,
} from '../../../src/components/index.js';
import { ONE } from '../../../src/core/fixed.js';
import { type Entity, World } from '../../../src/ecs/world.js';

const BREAD = 7;
const FLOUR = 3;
const BAKERY = 12;
const FINISHED_AT = 100;

function bakery(world: World): Entity {
  const e = world.create();
  world.add(e, Building, { buildingType: BAKERY, look: BAKERY, built: ONE, level: 0 });
  return e;
}

/** The first tick of absolute bucket `bucket`. */
const at = (bucket: number): number => bucket * OUTPUT_BUCKET_TICKS;

function breadOf(world: World, e: Entity, tick: number, minutes: number): number {
  const record = world.get(e, BuildingOutput);
  const good = record.goods.find((g) => g.goodType === BREAD);
  return good === undefined ? 0 : outputWithin(record, good, tick, minutes);
}

describe('building output record', () => {
  it('sums a window over its whole buckets and the open one, and keeps the total past the ring', () => {
    const world = new World();
    const e = bakery(world);
    recordBuildingOutput(world, e, at(0), BREAD, 4);
    recordBuildingOutput(world, e, at(10), BREAD, 2);
    recordBuildingOutput(world, e, at(12) + 1, BREAD, 1);
    recordBuildingOutput(world, e, at(12) + 2, FLOUR, 5);

    const now = at(12) + OUTPUT_BUCKET_TICKS / 2;
    expect(breadOf(world, e, now, 10)).toBe(2 + 1);
    expect(breadOf(world, e, now, 60)).toBe(4 + 2 + 1);
    expect(outputWindowStart(now, 10)).toBe(at(10));
    expect(world.get(e, BuildingOutput).goods.map((g) => g.goodType)).toEqual([FLOUR, BREAD]);

    // A write a full ring later clears every slot the ring wrapped onto, but not the total.
    recordBuildingOutput(world, e, at(12 + OUTPUT_BUCKETS + 3), BREAD, 1);
    const later = at(12 + OUTPUT_BUCKETS + 3);
    expect(breadOf(world, e, later, 120)).toBe(1);
    expect(world.get(e, BuildingOutput).goods.find((g) => g.goodType === BREAD)?.total).toBe(8);
  });

  it('reads a quiet building as of the read, dropping buckets older than the window', () => {
    const world = new World();
    const e = bakery(world);
    recordBuildingOutput(world, e, at(1), BREAD, 3);

    expect(breadOf(world, e, at(3), 10)).toBe(3);
    expect(breadOf(world, e, at(4), 10)).toBe(0);
    expect(breadOf(world, e, at(1 + OUTPUT_BUCKETS), 120)).toBe(0);
  });

  it('starts a record at the finish, keeps it through an upgrade, and counts a never-finished one from 0', () => {
    const world = new World();
    const built = bakery(world);
    markBuildingFinished(world, built, FINISHED_AT);
    recordBuildingOutput(world, built, FINISHED_AT + 1, BREAD, 1);
    markBuildingFinished(world, built, FINISHED_AT * 2);
    expect(world.get(built, BuildingOutput).finishedTick).toBe(FINISHED_AT);
    expect(world.get(built, BuildingOutput).goods).toHaveLength(1);

    const fromStart = bakery(world);
    recordBuildingOutput(world, fromStart, FINISHED_AT, BREAD, 1);
    expect(world.get(fromStart, BuildingOutput).finishedTick).toBe(0);
  });

  it('credits a gatherer’s units to the workplace he is posted at, and nothing for an unposted one', () => {
    const world = new World();
    const e = bakery(world);
    const posted = world.create();
    world.add(posted, JobAssignment, { workplace: e });
    const roamer = world.create();

    recordWorkerOutput(world, posted, FINISHED_AT, BREAD, 2);
    recordWorkerOutput(world, roamer, FINISHED_AT, BREAD, 5);
    expect(breadOf(world, e, FINISHED_AT, 10)).toBe(2);
  });

  it('refuses a window that is not whole buckets inside the ring', () => {
    const world = new World();
    const e = bakery(world);
    recordBuildingOutput(world, e, 0, BREAD, 1);
    expect(() => breadOf(world, e, 0, 7)).toThrow(RangeError);
    expect(() => breadOf(world, e, 0, 600)).toThrow(RangeError);
  });
});
