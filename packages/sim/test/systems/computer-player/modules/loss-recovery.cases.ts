import { describe, expect, it } from 'vitest';
import { Health, JobAssignment, Settler } from '../../../../src/components/index.js';
import type { Command } from '../../../../src/core/commands/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import type { Simulation } from '../../../../src/index.js';
import { type BuildOrderEntry, buildOrderModule } from '../../../../src/systems/computer-player/index.js';
import { ensureMapBrief } from '../../../../src/systems/computer-player/knowledge/map-brief/index.js';
import { razeBuilding } from '../../../../src/systems/lifecycle/cleanup.js';
import { placedType, placing } from '../../../fixtures/buildings.js';
import {
  aiSim,
  BAKER,
  BAKERY_TOP_TYPE,
  BAKERY_TYPE,
  BREWERY_TYPE,
  BUILDER,
  CIVILIST,
  COLLECTOR,
  collectModule,
  ctxOf,
  entityOfBuilding,
  HQ_TYPE,
  HQ_X,
  HQ_Y,
  MILL_TYPE,
  makeAiSeat,
  oneLine,
  placeHq,
  SCOUT,
  SEAT,
  STOCK_TOP_TYPE,
  STOCK_TYPE,
  spawnMen,
  VIKING,
} from '../support.js';

/**
 * Loss recovery - what the seat does once combat takes a building or a worker off it: the rebuild
 * outranks the list's unreached entries, a razed base comes back as a warehouse, and the vacated
 * posts are filled again.
 */

/** Two entries the fixture worlds satisfy and one they have not reached, so a rebuild and a first
 *  build compete for the seat's single site. */
const ORDER: readonly BuildOrderEntry[] = [
  { kind: 'place', building: 'work_bakery_00', count: 1 },
  { kind: 'place', building: 'work_mill_00', count: 1 },
  { kind: 'place', building: 'work_brewery', count: 1 },
];

function place(sim: Simulation, buildingType: number, x: number, y: number): void {
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, buildingType, VIKING),
    x,
    y,
    owner: SEAT,
  });
}

function placementOf(commands: readonly Command[]): Extract<Command, { kind: 'placeBuilding' }> | null {
  const first = commands[0];
  return first?.kind === 'placeBuilding' ? first : null;
}

/** Take a building down through the seam combat shares with `demolish` - it unbinds the workers a
 *  raw `world.destroy` would strand on a dead entity. */
function raze(sim: Simulation, building: Entity): void {
  razeBuilding(sim.world, ctxOf(sim), building);
}

function staffOf(sim: Simulation, building: Entity): Entity[] {
  return [...sim.world.query(Settler, JobAssignment)].filter(
    (e) => sim.world.get(e, JobAssignment).workplace === building,
  );
}

/** Run the allocator and apply everything it decided, so the next run sees the posts it made. */
function allocateAndApply(sim: Simulation): void {
  for (const command of collectModule.run(sim.world, ctxOf(sim), SEAT)) sim.enqueueSetup(command);
  sim.step();
}

describe('build-order module - rebuilding what combat took', () => {
  const module = buildOrderModule(oneLine(ORDER));

  it('re-places a razed building before the entry the seat has not reached yet', () => {
    const sim = aiSim();
    placeHq(sim);
    place(sim, BAKERY_TYPE, 34, 16);
    place(sim, MILL_TYPE, 38, 16);
    sim.step();
    // Both built entries stand, so the list has moved on to the brewery.
    expect(placedType(sim.content, placementOf(module.run(sim.world, ctxOf(sim), SEAT)))).toBe(BREWERY_TYPE);

    raze(sim, entityOfBuilding(sim, BAKERY_TYPE));
    // Its entry regressed to unmet and the walk stops there: the rebuild outranks the brewery, at the
    // upper tier the seat may raise outright.
    expect(placedType(sim.content, placementOf(module.run(sim.world, ctxOf(sim), SEAT)))).toBe(
      BAKERY_TOP_TYPE,
    );
  });

  it('replaces a razed base with the top warehouse tier at the centre of what still stands', () => {
    const sim = aiSim();
    placeHq(sim);
    place(sim, BAKERY_TYPE, 34, 16);
    place(sim, MILL_TYPE, 38, 16);
    sim.step();
    raze(sim, entityOfBuilding(sim, HQ_TYPE));

    const replacement = placementOf(module.run(sim.world, ctxOf(sim), SEAT));
    expect(replacement).toMatchObject(placing(sim.content, STOCK_TOP_TYPE, VIKING));
    expect(replacement?.owner).toBe(SEAT);
    expect(replacement?.underConstruction).toBe(true);
    // The survivors' centroid, not the razed headquarters' node at x=30.
    expect({ x: replacement?.x, y: replacement?.y }).toEqual({ x: 36, y: 16 });
  });

  it('replaces a razed headquarters in its own place once the map brief recorded the start', () => {
    const sim = aiSim();
    placeHq(sim);
    place(sim, BAKERY_TYPE, 34, 16);
    place(sim, MILL_TYPE, 38, 16);
    sim.step();
    makeAiSeat(sim, SEAT);
    ensureMapBrief(sim.world, ctxOf(sim));
    raze(sim, entityOfBuilding(sim, HQ_TYPE));

    const replacement = placementOf(module.run(sim.world, ctxOf(sim), SEAT));
    expect(placedType(sim.content, replacement)).toBe(STOCK_TOP_TYPE);
    expect({ x: replacement?.x, y: replacement?.y }).toEqual({ x: HQ_X, y: HQ_Y });
  });

  it('resumes the opening list once the replacement warehouse stands', () => {
    const sim = aiSim();
    placeHq(sim);
    place(sim, BAKERY_TYPE, 34, 16);
    sim.step();
    raze(sim, entityOfBuilding(sim, HQ_TYPE));
    place(sim, STOCK_TYPE, 36, 16); // the replacement, finished
    sim.step();

    // The warehouse is the seat's base now, and the executor is back on the list at the mill entry.
    expect(placedType(sim.content, placementOf(module.run(sim.world, ctxOf(sim), SEAT)))).toBe(MILL_TYPE);
  });

  it('places its replacement beside an open site and crews both after the raid took every builder', () => {
    const sim = aiSim();
    placeHq(sim);
    place(sim, BAKERY_TYPE, 34, 16);
    spawnMen(sim, 4, CIVILIST); // no builder survives the raid
    // A mill site is already open when the base falls - the normal state, since the seat keeps one.
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, MILL_TYPE, VIKING),
      x: 38,
      y: 16,
      owner: SEAT,
      underConstruction: true,
    });
    sim.step();
    raze(sim, entityOfBuilding(sim, HQ_TYPE));

    // Only a store site holds the replacement back, so it goes up beside the mill; this allocator is the
    // only thing that mints builders - without the rebuild crew the seat could finish neither.
    const replacement = placementOf(module.run(sim.world, ctxOf(sim), SEAT));
    expect(placedType(sim.content, replacement)).toBe(STOCK_TOP_TYPE);
    if (replacement === null) return;
    sim.enqueueSetup(replacement);
    sim.step();
    const hires = collectModule
      .run(sim.world, ctxOf(sim), SEAT)
      .filter((c) => c.kind === 'setJob' && c.jobType === BUILDER);
    expect(hires.length).toBeGreaterThan(0);
    expect([...module.run(sim.world, ctxOf(sim), SEAT)]).toEqual([]);
  });

  /** The crew is drawn from every class, because the phases that would recycle a scout or a gatherer
   *  live in the based branch that a baseless seat never runs. Each of these survivor sets left the
   *  seat issuing NOTHING, for good, while the crew took the spare pool alone. */
  it.each([
    ['scouts', SCOUT],
    ['generic gatherers', COLLECTOR],
  ])('crews the site out of surviving %s', (_label, jobType) => {
    const sim = aiSim();
    placeHq(sim);
    place(sim, BAKERY_TYPE, 34, 16);
    spawnMen(sim, 2, jobType);
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, MILL_TYPE, VIKING),
      x: 38,
      y: 16,
      owner: SEAT,
      underConstruction: true,
    });
    sim.step();
    raze(sim, entityOfBuilding(sim, HQ_TYPE));

    const hires = collectModule
      .run(sim.world, ctxOf(sim), SEAT)
      .filter((c) => c.kind === 'setJob' && c.jobType === BUILDER);
    expect(hires.length).toBeGreaterThan(0);
  });

  it('pulls a man off his post when no one else is left to raise the site', () => {
    const sim = aiSim();
    placeHq(sim);
    place(sim, BAKERY_TYPE, 34, 16);
    spawnMen(sim, 1, CIVILIST);
    sim.step();
    // The seat's only man stands at a post, so nothing at all is spare.
    const bakery = entityOfBuilding(sim, BAKERY_TYPE);
    const man = [...sim.world.query(Settler)][0];
    if (man === undefined) throw new Error('setup: no settler spawned');
    sim.enqueueSetup({ kind: 'assignWorker', entity: man, building: bakery, jobPriority: [BAKER] });
    sim.step();
    expect(staffOf(sim, bakery)).toEqual([man]);

    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, MILL_TYPE, VIKING),
      x: 38,
      y: 16,
      owner: SEAT,
      underConstruction: true,
    });
    sim.step();
    raze(sim, entityOfBuilding(sim, HQ_TYPE));

    // `setJob` drops the binding, so the post empties and the man builds. The ladder re-staffs him
    // once the base is back - a hub the settlement cannot store into outranks one running bakery.
    const posted = staffOf(sim, bakery)[0];
    expect(collectModule.run(sim.world, ctxOf(sim), SEAT)).toContainEqual({
      kind: 'setJob',
      entity: posted,
      jobType: BUILDER,
    });
  });
});

describe('workforce module - refilling the posts a loss emptied', () => {
  it('posts a replacement operator the decision after its holder dies', () => {
    const sim = aiSim();
    placeHq(sim);
    place(sim, BAKERY_TYPE, 34, 16);
    spawnMen(sim, 10, BUILDER);
    sim.step();
    allocateAndApply(sim);
    const bakery = entityOfBuilding(sim, BAKERY_TYPE);
    const baker = staffOf(sim, bakery).find((e) => sim.world.get(e, Settler).jobType === BAKER);
    expect(baker).toBeDefined();
    if (baker === undefined) return;

    sim.world.mut(baker, Health).hitpoints = 0;
    sim.step(); // cleanupSystem reaps him, leaving the baker slot empty
    // Minimum staffing runs ahead of the builder reserve, so the vacancy outranks every other claim
    // on the civilian pool.
    expect(collectModule.run(sim.world, ctxOf(sim), SEAT)).toContainEqual({
      kind: 'assignWorker',
      entity: expect.any(Number),
      building: bakery,
      jobPriority: [BAKER],
    });
  });
});
