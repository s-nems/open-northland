import { parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Building,
  discoverTechnology,
  GraduateWait,
  JobAssignment,
  Owner,
  Position,
  PRODUCTION_UNLIMITED,
  ProductionCounters,
  productionCountOf,
  Settler,
  SettlerProgress,
  setNeedsEnabled,
  TrainingOrder,
  UnderConstruction,
} from '../../../src/components/index.js';
import { playerCommand } from '../../../src/core/commands/index.js';
import { ZERO } from '../../../src/core/fixed.js';
import type { Entity } from '../../../src/ecs/world.js';
import { fx, ONE, Simulation, type TerrainMap } from '../../../src/index.js';
import { nodeOfPosition } from '../../../src/nav/halfcell.js';
import { learn } from '../../../src/systems/orders/education.js';
import { settlerIdentity } from '../../../src/systems/readviews/index.js';
import { planTraining } from '../../../src/systems/settlers/drives/training.js';
import { interactionCell } from '../../../src/systems/settlers/targets/index.js';
import { hexNodeDistance } from '../../../src/systems/spatial/metric.js';
import { standingHouse } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { plannerContextAt } from '../../fixtures/planner.js';
import { settlerAt } from '../../fixtures/settler.js';
import { grassCellMap, waterColumnMap } from '../../fixtures/terrain.js';

/** The training bucket the extracted `trainfor*` rows name; the school reads only a row's amount. */
const TRAINING_EXPERIENCE_TYPE = 77;

const SEAT = 0;
const TRIBE = 1;
const SCHOOL = 91;
const SAWMILL = 2; // the fixture workshop with one carpenter slot
const HEADQUARTERS = 1; // the fixture store with three collector slots
const TWIN_MILL = 8; // the fixture workshop with two carpenter slots
const FORGE = 9; // the fixture workshop whose carpenter crafts planks or the second product
const COLLECTOR = 1;
const CARPENTER = 2;
const PLANK = 2; // the forge's first product, and the sawmill's only one
const FORGED = 3; // the forge's second product, taught at the school as a method
const BREAD = 7; // a second carpenter method, so the school offers a choice between methods
const SCHOOL_AT = { x: 10, y: 10 };
const MAP_CELLS = 24;
/** The school yard's reach in half-cell steps, matching the planner's loiter yard. */
const YARD_RADIUS_NODES = 4;
/** Long enough for an idle graduate to walk back across the fixture map. */
const WALK_BACK_TICKS = 600;
/** A river column east of the school, cutting off the far bank. */
const RIVER_COLUMN = 13;

type Target = 'job' | 'good';

/**
 * A world with a built school teaching `course`, discovered for the seat, and the seat's pupil of `jobType`.
 * A `good` course is a carpenter's method, beside any `otherMethods` the school also teaches the carpenter.
 */
function school(
  jobType: number,
  course: number,
  map: TerrainMap = grassCellMap(MAP_CELLS, MAP_CELLS),
  target: Target = 'job',
  otherMethods: readonly number[] = [],
): { sim: Simulation; pupil: Entity; house: Entity } {
  const methods = target === 'good' ? [course, ...otherMethods] : [];
  const base = testContent();
  const content = parseContentSet(
    withLooks({
      ...base,
      buildings: [...base.buildings, { typeId: SCHOOL, id: 'school', kind: 'training', schoolSize: 1 }],
      tribes: base.tribes.map((tribe) => ({
        ...tribe,
        jobEnables: [
          ...tribe.jobEnables,
          ...methods.map((targetId) => ({ jobType: CARPENTER, kind: 'good' as const, targetId })),
        ],
        jobRequirements: [course, ...otherMethods].map((targetId) => ({
          target,
          targetId,
          requirement: 'train' as const,
          amount: 1,
          experienceTypes: [TRAINING_EXPERIENCE_TYPE],
        })),
      })),
    }),
  );
  const sim = new Simulation({ seed: 7, content, map });
  setNeedsEnabled(sim.world, false); // keep the needs drives off the idle tail
  const pupil = settlerAt(sim, {
    jobType,
    tribe: TRIBE,
    position: { x: fx.fromInt(SCHOOL_AT.x), y: fx.fromInt(SCHOOL_AT.y + 1) },
  });
  sim.world.add(pupil, Owner, { player: SEAT });
  const house = building(sim, SCHOOL, SCHOOL_AT);
  discoverTechnology(sim.world, SEAT, TRIBE, target, course);
  if (target === 'good') discoverTechnology(sim.world, SEAT, TRIBE, 'job', CARPENTER);
  return { sim, pupil, house };
}

function building(sim: Simulation, buildingType: number, at: { x: number; y: number }): Entity {
  const b = sim.world.create();
  sim.world.add(b, Building, { ...standingHouse(sim.content, buildingType, TRIBE), built: ONE, level: 0 });
  sim.world.add(b, Position, { x: fx.fromInt(at.x), y: fx.fromInt(at.y) });
  sim.world.add(b, Owner, { player: SEAT });
  return b;
}

/** Serve the whole course and let the pupil's drill rung settle it, as it would leaving the school. */
function graduate(
  sim: Simulation,
  pupil: Entity,
  house: Entity,
  course: number,
  target: Target = 'job',
): void {
  learn(sim.world, ctxOf(sim), { kind: 'learn', entity: pupil, house, target, typeId: course });
  expect(sim.world.has(pupil, TrainingOrder)).toBe(true);
  sim.world.mut(pupil, TrainingOrder).drillTicksLeft = 0;
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('missing terrain');
  const p = sim.world.get(pupil, Position);
  const node = nodeOfPosition(p.x, p.y);
  const { pass, plan } = plannerContextAt(sim, pupil, terrain.nodeAtClamped(node.hx, node.hy));
  planTraining(plan, settlerIdentity(sim.world, sim.content, pupil), pass.spacing, pass.idle, undefined);
}

function postGraduates(sim: Simulation, enabled: boolean): void {
  sim.enqueue(playerCommand(SEAT, { kind: 'setAssistantPostGraduates', player: SEAT, enabled }));
  sim.step();
}

/** Half-cell steps between `e` and the school's door. */
function stepsFromSchoolDoor(sim: Simulation, e: Entity, house: Entity): number {
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('missing terrain');
  const p = sim.world.get(e, Position);
  const node = nodeOfPosition(p.x, p.y);
  const here = terrain.nodeAtClamped(node.hx, node.hy);
  return hexNodeDistance(terrain, here, interactionCell(sim.world, ctxOf(sim), terrain, house, here));
}

describe('school graduates', () => {
  it('waits by the school when the assistant does not post graduates', () => {
    const { sim, pupil, house } = school(COLLECTOR, CARPENTER);
    building(sim, SAWMILL, { x: 4, y: 4 });
    graduate(sim, pupil, house, CARPENTER);
    expect(sim.world.get(pupil, Settler).jobType).toBe(CARPENTER);
    expect(sim.world.has(pupil, JobAssignment)).toBe(false);
    expect(sim.world.get(pupil, GraduateWait).school).toBe(house);
  });

  it('walks back to the school yard once idle elsewhere', () => {
    const { sim, pupil, house } = school(COLLECTOR, CARPENTER);
    graduate(sim, pupil, house, CARPENTER);
    const away = sim.world.mut(pupil, Position);
    away.x = fx.fromInt(2);
    away.y = fx.fromInt(2);
    expect(stepsFromSchoolDoor(sim, pupil, house)).toBeGreaterThan(YARD_RADIUS_NODES);
    for (let i = 0; i < WALK_BACK_TICKS; i++) sim.step();
    expect(stepsFromSchoolDoor(sim, pupil, house)).toBeLessThanOrEqual(YARD_RADIUS_NODES);
    expect(sim.world.has(pupil, GraduateWait)).toBe(true);
  });

  it('stays where a move order sends it', () => {
    const { sim, pupil, house } = school(COLLECTOR, CARPENTER);
    graduate(sim, pupil, house, CARPENTER);
    sim.enqueue(playerCommand(SEAT, { kind: 'moveUnit', entity: pupil, x: 4, y: 4 }));
    sim.step();
    expect(sim.world.has(pupil, GraduateWait)).toBe(false);
  });

  it('stops waiting once the school is gone', () => {
    const { sim, pupil, house } = school(COLLECTOR, CARPENTER);
    graduate(sim, pupil, house, CARPENTER);
    sim.world.destroy(house);
    for (let i = 0; i < WALK_BACK_TICKS; i++) sim.step();
    expect(sim.world.has(pupil, GraduateWait)).toBe(false);
  });

  it('posts a graduate to the nearest workplace with a free slot in its trade', () => {
    const { sim, pupil, house } = school(COLLECTOR, CARPENTER);
    postGraduates(sim, true);
    const far = building(sim, SAWMILL, { x: 20, y: 20 });
    const staffed = building(sim, SAWMILL, { x: 12, y: 10 });
    const near = building(sim, SAWMILL, { x: 8, y: 12 });
    const worker = settlerAt(sim, { jobType: CARPENTER, tribe: TRIBE });
    sim.world.add(worker, Owner, { player: SEAT });
    sim.world.add(worker, JobAssignment, { workplace: staffed });
    graduate(sim, pupil, house, CARPENTER);
    expect(sim.world.get(pupil, JobAssignment).workplace).toBe(near);
    expect(sim.world.has(pupil, GraduateWait)).toBe(false);
    expect(sim.world.has(far, JobAssignment)).toBe(false);
  });

  it('posts a graduate to a workplace nobody of its trade works at before a nearer staffed one', () => {
    const { sim, pupil, house } = school(COLLECTOR, CARPENTER);
    postGraduates(sim, true);
    const staffed = building(sim, TWIN_MILL, { x: 8, y: 12 });
    const empty = building(sim, TWIN_MILL, { x: 20, y: 20 });
    const worker = settlerAt(sim, { jobType: CARPENTER, tribe: TRIBE });
    sim.world.add(worker, Owner, { player: SEAT });
    sim.world.add(worker, JobAssignment, { workplace: staffed });
    graduate(sim, pupil, house, CARPENTER);
    expect(sim.world.get(pupil, JobAssignment).workplace).toBe(empty);
  });

  it('posts a graduate to a finished staffed workplace before a nearer empty site', () => {
    const { sim, pupil, house } = school(COLLECTOR, CARPENTER);
    postGraduates(sim, true);
    const site = building(sim, TWIN_MILL, { x: 8, y: 12 });
    sim.world.add(site, UnderConstruction, { labor: ZERO });
    const staffed = building(sim, TWIN_MILL, { x: 20, y: 20 });
    const worker = settlerAt(sim, { jobType: CARPENTER, tribe: TRIBE });
    sim.world.add(worker, Owner, { player: SEAT });
    sim.world.add(worker, JobAssignment, { workplace: staffed });
    graduate(sim, pupil, house, CARPENTER);
    expect(sim.world.get(pupil, JobAssignment).workplace).toBe(staffed);
  });

  it('posts a graduate to a workplace still under construction', () => {
    const { sim, pupil, house } = school(COLLECTOR, CARPENTER);
    postGraduates(sim, true);
    const site = building(sim, SAWMILL, { x: 8, y: 12 });
    sim.world.add(site, UnderConstruction, { labor: ZERO });
    graduate(sim, pupil, house, CARPENTER);
    expect(sim.world.get(pupil, JobAssignment).workplace).toBe(site);
    expect(sim.world.has(pupil, GraduateWait)).toBe(false);
  });

  it('skips a nearer workplace it cannot walk to', () => {
    const { sim, pupil, house } = school(
      COLLECTOR,
      CARPENTER,
      waterColumnMap(MAP_CELLS, MAP_CELLS, RIVER_COLUMN),
    );
    postGraduates(sim, true);
    building(sim, SAWMILL, { x: RIVER_COLUMN + 2, y: SCHOOL_AT.y });
    const landward = building(sim, SAWMILL, { x: 3, y: SCHOOL_AT.y });
    graduate(sim, pupil, house, CARPENTER);
    expect(sim.world.get(pupil, JobAssignment).workplace).toBe(landward);
  });

  it('stops waiting once the school is out of reach', () => {
    const { sim, pupil, house } = school(
      COLLECTOR,
      CARPENTER,
      waterColumnMap(MAP_CELLS, MAP_CELLS, RIVER_COLUMN),
    );
    graduate(sim, pupil, house, CARPENTER);
    const across = sim.world.mut(pupil, Position);
    across.x = fx.fromInt(RIVER_COLUMN + 4);
    for (let i = 0; i < WALK_BACK_TICKS; i++) sim.step();
    expect(sim.world.has(pupil, GraduateWait)).toBe(false);
  });

  it('leaves a graduate with no free slot waiting by the school', () => {
    const { sim, pupil, house } = school(COLLECTOR, CARPENTER);
    postGraduates(sim, true);
    graduate(sim, pupil, house, CARPENTER);
    expect(sim.world.has(pupil, JobAssignment)).toBe(false);
    expect(sim.world.get(pupil, GraduateWait).school).toBe(house);
  });

  it('starts a graduate on the method just taught, not the first product or an earlier course', () => {
    const { sim, pupil, house } = school(COLLECTOR, FORGED, undefined, 'good', [BREAD]);
    sim.world.mut(pupil, SettlerProgress).learned = { job: [], good: [PLANK] };
    postGraduates(sim, true);
    const forge = building(sim, FORGE, { x: 8, y: 12 });
    graduate(sim, pupil, house, FORGED, 'good');
    expect(sim.world.get(pupil, JobAssignment).workplace).toBe(forge);
    const counters = sim.world.get(pupil, ProductionCounters);
    expect(productionCountOf(counters, FORGED)).toBe(PRODUCTION_UNLIMITED);
    expect(productionCountOf(counters, PLANK)).toBe(0);
  });

  it('keeps the first product for a trade whose school teaches a single method', () => {
    const { sim, pupil, house } = school(COLLECTOR, FORGED, undefined, 'good');
    postGraduates(sim, true);
    const forge = building(sim, FORGE, { x: 8, y: 12 });
    graduate(sim, pupil, house, FORGED, 'good');
    expect(sim.world.get(pupil, JobAssignment).workplace).toBe(forge);
    const counters = sim.world.get(pupil, ProductionCounters);
    expect(productionCountOf(counters, PLANK)).toBe(PRODUCTION_UNLIMITED);
    expect(productionCountOf(counters, FORGED)).toBe(0);
  });

  it('posts a graduate past a nearer workplace that lacks its learned method', () => {
    const { sim, pupil, house } = school(COLLECTOR, FORGED, undefined, 'good', [BREAD]);
    postGraduates(sim, true);
    building(sim, SAWMILL, { x: 8, y: 12 });
    const forge = building(sim, FORGE, { x: 20, y: 20 });
    graduate(sim, pupil, house, FORGED, 'good');
    expect(sim.world.get(pupil, JobAssignment).workplace).toBe(forge);
  });

  it('never posts a collector', () => {
    const { sim, pupil, house } = school(CARPENTER, COLLECTOR);
    postGraduates(sim, true);
    building(sim, HEADQUARTERS, { x: 8, y: 12 });
    graduate(sim, pupil, house, COLLECTOR);
    expect(sim.world.get(pupil, Settler).jobType).toBe(COLLECTOR);
    expect(sim.world.has(pupil, JobAssignment)).toBe(false);
  });

  it('switches off again', () => {
    const { sim } = school(COLLECTOR, CARPENTER);
    postGraduates(sim, true);
    expect(sim.assistantPostsGraduates(SEAT)).toBe(true);
    postGraduates(sim, false);
    expect(sim.assistantPostsGraduates(SEAT)).toBe(false);
  });
});
