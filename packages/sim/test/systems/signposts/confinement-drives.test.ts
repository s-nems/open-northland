import { describe, expect, it } from 'vitest';
import {
  addPerson,
  Building,
  Carrying,
  CurrentAtomic,
  JobAssignment,
  LostWay,
  MoveGoal,
  Owner,
  Position,
  SettlerNeeds,
  Stockpile,
  WorkFlag,
} from '../../../src/components/index.js';
import { type Fixed, fx, ONE } from '../../../src/core/fixed.js';
import type { Entity } from '../../../src/ecs/world.js';
import { Simulation } from '../../../src/index.js';
import { CUT_OFF_CHECK_TICKS } from '../../../src/systems/settlers/drives/cut-off.js';
import { standingHouse } from '../../fixtures/buildings.js';
import { testContent } from '../../fixtures/content.js';
import { stepToIdleReplan } from '../../fixtures/idle-replan.js';
import { justAbove, NEED_DRIVE_THRESHOLD } from '../../fixtures/needs.js';
import { grassCellMap as grassMap } from '../../fixtures/terrain.js';
import { woodAt } from '../conflict/orders/support.js';
import { stampPost } from './support.js';

/**
 * Signpost confinement over the AUTONOMOUS drives: with `setSignpostNavigation` on, every searched
 * target - a needs satisfier (food store / temple), a hauler pickup (ground pile / workplace output),
 * a carried-load sink, and a job opening - is gated to the settler's allowed area, while an in-area
 * twin of the same target is still taken. Source basis: observed original guidepost behaviour
 * (settlers do not act outside the network); each drive's confinement is the same shared
 * `navigationLimitFor` rule the move-order/gatherer tests pin (see navigation.test.ts).
 *
 * Geometry: the walk range is 50 hex nodes = 25 tiles E/W. IN-AREA fixtures sit at tile 6; OUT-OF-AREA
 * ones at tile 40 on a 192-tile strip, beyond the range with no signposts to extend it.
 */

const VIKING = 1;
const WOODCUTTER = 1;
/** The fixture's `needsReligionFlag` trade - the only kind of settler that walks to a temple. */
const SMITH = 13;
const CARPENTER = 2; // the sawmill's worker job
const CARRIER = 24; // the original's real carrier id (the golden fixture also declares one at 36)
const HEADQUARTERS = 1; // passive store: food + plank slots, a carrier transport slot
const SAWMILL = 2; // workplace: recipe wood→plank, one carpenter slot
const TEMPLE_TYPE = 3;
const PLANK = 2;
const FOOD = 3;
const IN_AREA = 6;
const OUT_OF_AREA = 40;
// Just over the shared the drive threshold needs threshold - enough to trigger the eat/pray drive on the next tick.
const URGENT: Fixed = justAbove(NEED_DRIVE_THRESHOLD);

function confinedSim(): Simulation {
  const sim = new Simulation({ seed: 5, content: testContent(), map: grassMap(192, 8) });
  sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
  sim.step();
  return sim;
}

function ownedSettler(
  sim: Simulation,
  x: number,
  y: number,
  jobType: number | null,
  needs: { hunger?: Fixed; piety?: Fixed } = {},
): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  addPerson(sim.world, e, {
    tribe: VIKING,
    jobType,
    hunger: needs.hunger ?? fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: needs.piety ?? fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  sim.world.add(e, Owner, { player: 0 });
  return e;
}

function buildingAt(sim: Simulation, buildingType: number, x: number, y: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  sim.world.add(e, Building, { ...standingHouse(sim.content, buildingType, VIKING), built: ONE, level: 0 });
  return e;
}

function storeAt(sim: Simulation, x: number, y: number, amounts: readonly [number, number][]): Entity {
  const e = buildingAt(sim, HEADQUARTERS, x, y);
  sim.world.add(e, Stockpile, { amounts: new Map(amounts) });
  return e;
}

/** A sawmill workplace (its planner rungs read a Stockpile, so every fixture mill carries one). */
function sawmillAt(sim: Simulation, x: number, y: number, planks = 0): Entity {
  const e = buildingAt(sim, SAWMILL, x, y);
  sim.world.add(e, Stockpile, { amounts: new Map(planks > 0 ? [[PLANK, planks]] : []) });
  return e;
}

/** A loose ground pile (Stockpile + Position, no Building) - a porter's pickup target. */
function pileAt(sim: Simulation, x: number, y: number, goodType: number, amount: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  sim.world.add(e, Stockpile, { amounts: new Map([[goodType, amount]]) });
  return e;
}

/** Whether the settler committed to anything this tick - a walk or an atomic. */
function acted(sim: Simulation, e: Entity): boolean {
  return sim.world.has(e, MoveGoal) || sim.world.has(e, CurrentAtomic);
}

describe('confinement gates the needs satisfiers', () => {
  it('a hungry settler ignores an out-of-area food store but reaches an in-area one', () => {
    const sim = confinedSim();
    const u = ownedSettler(sim, 2, 2, WOODCUTTER, { hunger: URGENT });
    storeAt(sim, OUT_OF_AREA, 2, [[FOOD, 5]]);
    sim.step();
    expect(acted(sim, u)).toBe(false); // no known food - the need falls through to (absent) work

    storeAt(sim, IN_AREA, 2, [[FOOD, 5]]);
    stepToIdleReplan(sim, u);
    expect(acted(sim, u)).toBe(true); // the in-area larder is a known target
  });

  it('a devout settler ignores an out-of-area temple but reaches an in-area one', () => {
    const sim = confinedSim();
    const u = ownedSettler(sim, 2, 2, SMITH, { piety: URGENT });
    buildingAt(sim, TEMPLE_TYPE, OUT_OF_AREA, 2);
    sim.step();
    expect(acted(sim, u)).toBe(false);

    buildingAt(sim, TEMPLE_TYPE, IN_AREA, 2);
    stepToIdleReplan(sim, u);
    expect(acted(sim, u)).toBe(true);
  });
});

describe('confinement gates the hauler pickups', () => {
  it('a porter leaves an out-of-area ground pile but fetches an in-area one', () => {
    const sim = confinedSim();
    const hq = storeAt(sim, 2, 2, []);
    const porter = ownedSettler(sim, 2, 2, CARRIER);
    sim.world.add(porter, JobAssignment, { workplace: hq });
    pileAt(sim, OUT_OF_AREA, 2, PLANK, 3);
    sim.step();
    expect(sim.world.has(porter, MoveGoal)).toBe(false);

    pileAt(sim, IN_AREA, 2, PLANK, 3);
    stepToIdleReplan(sim, porter);
    expect(sim.world.has(porter, MoveGoal)).toBe(true);
  });

  it('a porter leaves an IN-area pile alone when every capable sink is out of area - no pickup→shed livelock', () => {
    const sim = confinedSim();
    // The porter's bound store takes only wheat (the granary), so the plank pile's only capable sink
    // is the out-of-area store - the exact fetch/delivery disagreement that livelocked: the old pickup
    // consulted the global sink table (plank IS storable somewhere), lifted the pile, found no in-area
    // delivery target, shed it, and lifted it again. The deliverableGoodProbe must refuse the lift.
    const GRANARY = 6;
    const granary = buildingAt(sim, GRANARY, 2, 2);
    sim.world.add(granary, Stockpile, { amounts: new Map() });
    const porter = ownedSettler(sim, 2, 2, CARRIER);
    sim.world.add(porter, JobAssignment, { workplace: granary });
    pileAt(sim, IN_AREA, 2, PLANK, 3);
    storeAt(sim, OUT_OF_AREA, 2, []); // the only plank-capable store - beyond the porter's area
    for (let t = 0; t < 30; t++) {
      sim.step();
      expect(sim.world.has(porter, Carrying), `tick ${sim.tick}`).toBe(false);
    }

    // A pile its own store DOES take (wheat) is deliverable - the same porter goes and lifts that one.
    const WHEAT = 6;
    pileAt(sim, IN_AREA, 2, WHEAT, 3);
    let lifted = false;
    for (let t = 0; t < 200 && !lifted; t++) {
      sim.step();
      lifted =
        sim.world.has(porter, Carrying) || sim.world.tryGet(porter, CurrentAtomic)?.effect.kind === 'pickup';
    }
    expect(lifted).toBe(true);
  });

  it('a store carrier leaves an out-of-area workplace output but hauls an in-area one', () => {
    const sim = confinedSim();
    const hq = storeAt(sim, 2, 2, []); // the plank sink (its slot makes the output deliverable)
    const carrier = ownedSettler(sim, 2, 2, CARRIER);
    sim.world.add(carrier, JobAssignment, { workplace: hq });
    sawmillAt(sim, OUT_OF_AREA, 2, 2);
    sim.step();
    expect(sim.world.has(carrier, MoveGoal)).toBe(false);

    sawmillAt(sim, IN_AREA, 2, 2);
    stepToIdleReplan(sim, carrier);
    expect(sim.world.has(carrier, MoveGoal)).toBe(true);
  });
});

describe('confinement gates the carried-load delivery sink', () => {
  it('a loaded settler sheds its load in place when the only capable store is out of area', () => {
    const sim = confinedSim();
    const u = ownedSettler(sim, 2, 2, WOODCUTTER);
    sim.world.add(u, Carrying, { goodType: PLANK, amount: 1 });
    storeAt(sim, OUT_OF_AREA, 2, []);
    sim.step();
    // No in-area sink: the no-sink branch sheds the load at the settler's feet (the drop atomic) -
    // it never sets out toward the out-of-area store.
    expect(sim.world.has(u, MoveGoal)).toBe(false);
    expect(sim.world.tryGet(u, CurrentAtomic)?.effect.kind).toBe('drop');
  });

  it('a loaded settler delivers to an in-area store', () => {
    const sim = confinedSim();
    const u = ownedSettler(sim, 2, 2, WOODCUTTER);
    sim.world.add(u, Carrying, { goodType: PLANK, amount: 1 });
    storeAt(sim, IN_AREA, 2, []);
    sim.step();
    expect(sim.world.has(u, MoveGoal)).toBe(true); // the in-area store is a known sink
    expect(sim.world.get(u, Carrying).amount).toBe(1);
  });
});

describe('a workplace beyond signpost reach', () => {
  it('binds, but the worker stands lost until signposts link the workplace and it gets there', () => {
    const sim = confinedSim();
    const u = ownedSettler(sim, 2, 2, WOODCUTTER);
    const far = sawmillAt(sim, OUT_OF_AREA, 2);
    sim.enqueueSetup({ kind: 'assignWorker', entity: u, building: far, jobPriority: [CARPENTER] });
    sim.step();
    expect(sim.world.get(u, JobAssignment).workplace).toBe(far);
    expect(sim.world.get(u, LostWay).cutOff).toBe(true);
    expect(sim.workStatus(u)).toEqual({ kind: 'workplaceOutOfReach' });

    const start = sim.world.get(u, Position).x;
    for (let t = 0; t < 2 * CUT_OFF_CHECK_TICKS; t++) sim.step();
    expect(sim.world.get(u, Position).x).toBe(start); // no walk to the far mill
    expect(sim.world.has(u, LostWay)).toBe(true);

    // A chain of posts under the link range: settler side, midway, mill side.
    for (const x of [2, (2 + OUT_OF_AREA) / 2, OUT_OF_AREA - 2]) stampPost(sim, x, 2);
    for (let t = 0; t < 2 * CUT_OFF_CHECK_TICKS && !sim.world.has(u, MoveGoal); t++) sim.step();
    expect(sim.world.has(u, MoveGoal)).toBe(true); // sets off for its workplace on its own
    expect(sim.world.has(u, LostWay)).toBe(false); // work taken is the way back
    for (let t = 0; t < 2 * CUT_OFF_CHECK_TICKS; t++) sim.step();
    expect(sim.world.get(u, Position).x).toBeGreaterThan(start + ONE); // eastwards, to the mill
    for (let t = 0; t < 10 * CUT_OFF_CHECK_TICKS && sim.world.has(u, MoveGoal); t++) sim.step();
    expect(sim.world.has(u, LostWay)).toBe(false);
    expect(sim.world.get(u, Position).x).toBeGreaterThan(fx.fromInt(OUT_OF_AREA - 4));
  });
});

describe('a work flag beyond signpost reach', () => {
  it('is planted, but the gatherer stands lost at once until signposts link the flag', () => {
    const sim = confinedSim();
    const u = ownedSettler(sim, 2, 2, WOODCUTTER);
    for (const dx of [-2, 0, 2]) woodAt(sim, OUT_OF_AREA + dx, 4);
    // The flag order takes half-cell nodes: the trees' tile row 4 is node row 8, a few nodes off.
    sim.enqueueSetup({ kind: 'setWorkFlag', entity: u, x: 2 * OUT_OF_AREA, y: 4 });
    sim.step();
    expect(sim.world.has(u, WorkFlag)).toBe(true);
    expect(sim.world.get(u, LostWay)).toMatchObject({
      cutOff: true,
      goal: sim.terrain?.nodeAt(2 * OUT_OF_AREA, 4),
    });
    expect(sim.events.current()).toContainEqual({ kind: 'settlerLost', entity: u });
    const start = sim.world.get(u, Position).x;
    for (let t = 0; t < 2 * CUT_OFF_CHECK_TICKS; t++) sim.step();
    expect(sim.world.get(u, Position).x).toBe(start); // no walk to the flag
    expect(sim.world.has(u, LostWay)).toBe(true);

    for (const x of [2, (2 + OUT_OF_AREA) / 2, OUT_OF_AREA - 2]) stampPost(sim, x, 2);
    const felling = (): boolean => sim.world.tryGet(u, CurrentAtomic)?.effect.kind === 'harvest';
    for (let t = 0; t < 12 * CUT_OFF_CHECK_TICKS && !felling(); t++) sim.step();
    expect(felling()).toBe(true);
    expect(sim.world.has(u, LostWay)).toBe(false);
  });
});

describe('a settler cut off from its work, with food in reach', () => {
  it('eats when hungry, keeps its mark and is told only once', () => {
    const sim = confinedSim();
    const u = ownedSettler(sim, 2, 2, WOODCUTTER);
    storeAt(sim, IN_AREA, 2, [[FOOD, 5]]);
    const far = sawmillAt(sim, OUT_OF_AREA, 2);
    sim.enqueueSetup({ kind: 'assignWorker', entity: u, building: far, jobPriority: [CARPENTER] });
    sim.step();
    expect(sim.events.current()).toContainEqual({ kind: 'settlerLost', entity: u });
    expect(sim.world.get(u, LostWay).cutOff).toBe(true);
    sim.world.mut(u, SettlerNeeds).hunger = URGENT;
    let notes = 0;
    let ate = false;
    for (let t = 0; t < 4 * CUT_OFF_CHECK_TICKS; t++) {
      sim.step();
      ate ||= sim.world.tryGet(u, CurrentAtomic)?.effect.kind === 'eat';
      for (const ev of sim.events.current()) if (ev.kind === 'settlerLost' && ev.entity === u) notes++;
    }
    expect(ate).toBe(true);
    expect(notes).toBe(0);
    expect(sim.world.get(u, LostWay).cutOff).toBe(true);
  });
});
