import { describe, expect, it } from 'vitest';
import {
  addPerson,
  Building,
  Carrying,
  CurrentAtomic,
  JobAssignment,
  MoveGoal,
  PickupClaim,
  Position,
  RoadSite,
  Stockpile,
  setStockAmount,
  UnderConstruction,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import {
  cellAnchorNode,
  fx,
  ONE,
  positionOfNode,
  type ScriptLandscapeType,
  Simulation,
} from '../../../src/index.js';
import { WORKPLACE_COLLECT_RADIUS } from '../../../src/systems/economy/haul-flag.js';
import { createPalisade, plannerSystem } from '../../../src/systems/index.js';
import { standingHouse } from '../../fixtures/buildings.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { grassCellMap as grassMap } from '../../fixtures/terrain.js';

/**
 * Tests for the STORE CARRIER: an **employed** carrier (bound to a store's transport slot - the
 * planner's haul rung requires both the trade and the binding; a loose carrier or any other idle
 * settler does no hauling at all) ferries a workplace's finished output goods out to a store that
 * can stock them (goods never teleport - the source stockpile loses exactly what the carrier gains,
 * then the existing carry→pileup chain deposits it).
 *
 * Fixture wiring (see fixtures/content.ts): the SAWMILL (buildingType 2) has recipe wood→plank and a
 * plank output slot; the HEADQUARTERS (buildingType 1) is a passive store with a plank slot (cap 150),
 * no recipe, and a carrier transport slot a carrier is posted to
 * (the end-to-end runs below rely on it; the planner-level tests bind explicitly).
 */

const PLANK = 2;
const CARRIER = 36; // fixture job with NO allowedAtomics - it can't harvest, only haul
const SAWMILL = 2; // workplace: recipe wood->plank
const HEADQUARTERS = 1; // passive store with a plank slot
const GRANARY = 6; // passive store with ONLY a wheat slot - it can never take a plank
const FARMER = 18; // a non-carrier trade with nothing to do on a bare strip
const HUNTER = 15; // a gathering trade, posted to the store by hand (the fixture HQ seats no hunter slot)
const WOOD = 1; // the HQ stocks it, so a loose wood pile is deliverable
const WHEAT = 6; // the granary stocks it alone
const VIKING = 1;
const WALL_GFX = 691; // a wall row of the test's own, outside the fixture's landscape catalog

// The WHOLE component namespace, not a hand-picked subset: a missed store leaks across the in-test
// reruns (the sim AGENTS.md's most-rediscovered trap).

/** A `width`×`height` CELL strip of grass, upsampled to the half-cell navigation lattice. */

function carrierAt(sim: Simulation, x: number, y: number, boundTo?: Entity): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  addPerson(sim.world, e, {
    tribe: VIKING,
    jobType: CARRIER,
    hunger: fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  if (boundTo !== undefined) sim.world.add(e, JobAssignment, { workplace: boundTo });
  return e;
}

/** A sawmill (workplace) holding `planks` finished planks ready to be hauled away. */
function sawmillAt(sim: Simulation, x: number, y: number, planks: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  sim.world.add(e, Building, { ...standingHouse(sim.content, SAWMILL, VIKING), built: ONE, level: 0 });
  sim.world.add(e, Stockpile, { amounts: new Map([[PLANK, planks]]) });
  return e;
}

function hqAt(sim: Simulation, x: number, y: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  sim.world.add(e, Building, { ...standingHouse(sim.content, HEADQUARTERS, VIKING), built: ONE, level: 0 });
  sim.world.add(e, Stockpile, { amounts: new Map() });
  return e;
}

function granaryAt(sim: Simulation, x: number, y: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  sim.world.add(e, Building, { ...standingHouse(sim.content, GRANARY, VIKING), built: ONE, level: 0 });
  sim.world.add(e, Stockpile, { amounts: new Map() });
  return e;
}

function settlerWithJob(sim: Simulation, x: number, y: number, jobType: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  addPerson(sim.world, e, {
    tribe: VIKING,
    jobType,
    hunger: fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  return e;
}

describe('carrier - choosing what to haul', () => {
  it('sets a MoveGoal to a workplace holding haulable output when empty-handed and not on it', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const hq = hqAt(sim, 4, 0); // a place to deliver them - and the carrier's post
    const carrier = carrierAt(sim, 0, 0, hq);
    const mill = sawmillAt(sim, 3, 0, 2); // 2 planks waiting

    plannerSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(carrier, MoveGoal)).toBe(true);
    const millNode = cellAnchorNode(3, 0); // the mill's anchor node on the half-cell lattice
    expect(sim.world.get(carrier, MoveGoal).cell).toBe(sim.terrain?.nodeAt(millNode.hx, millNode.hy));
    void mill;
  });

  it('starts a pickup atomic when standing on a workplace with haulable output', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const hq = hqAt(sim, 4, 0);
    const carrier = carrierAt(sim, 3, 0, hq);
    const mill = sawmillAt(sim, 3, 0, 2); // same cell

    plannerSystem(sim.world, ctxOf(sim));

    const atomic = sim.world.get(carrier, CurrentAtomic);
    expect(atomic.effect).toEqual({ kind: 'pickup', goodType: PLANK, amount: 1, from: mill });
  });

  it('does not haul when no store can take the good (a wheat-only granary is no plank sink)', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const granary = granaryAt(sim, 4, 0); // the carrier's post - but it has no plank slot
    const carrier = carrierAt(sim, 0, 0, granary);
    sawmillAt(sim, 3, 0, 2); // planks present, but nowhere that can stock them
    plannerSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(carrier, MoveGoal)).toBe(false);
    expect(sim.world.has(carrier, CurrentAtomic)).toBe(false);
  });

  it('never delivers a workplace output back into the producing workplace (no livelock)', () => {
    // The sawmill could nominally stock a plank (it has a plank slot and room), but it is the
    // PRODUCER, so it is never picked as the deposit target - and with the carrier's own post unable
    // to take planks, there is nowhere valid to deliver → nothing is hauled.
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const granary = granaryAt(sim, 4, 0);
    const carrier = carrierAt(sim, 0, 0, granary);
    sawmillAt(sim, 3, 0, 2);
    plannerSystem(sim.world, ctxOf(sim));
    expect(sim.world.has(carrier, MoveGoal)).toBe(false);
  });

  it('never shuttles a carried good into an existing loose pile (no full-store shuffle livelock)', () => {
    // Regression: a delivery SINK must be a TYPED store (Building/Vehicle), never a bare loose pile. A
    // loose pile has no store type, so its capacity reads as uncapped; if a carrier could "deliver" its
    // load there when every real store is full (or absent), a porter would immediately re-collect it and
    // the good would shuttle pile→back→pile forever. So the distant pile is never a sink and never grows.
    // The orphaned (unbound) carrier still can't stand frozen holding the plank, so it sets it down on its
    // OWN tile and goes idle - an unbound carrier never re-collects (transport is a worked assignment), so
    // that own-tile heap is stable, not a shuttle.
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    const carrier = carrierAt(sim, 0, 0);
    sim.world.add(carrier, Carrying, { goodType: PLANK, amount: 1 });
    const pile = sim.world.create(); // a bare hand-dropped heap of the same good - no Building marker
    sim.world.add(pile, Position, { x: fx.fromInt(3), y: fx.fromInt(0) });
    sim.world.add(pile, Stockpile, { amounts: new Map([[PLANK, 3]]) });

    for (let i = 0; i < 60; i++) sim.step();

    expect(sim.world.get(pile, Stockpile).amounts.get(PLANK)).toBe(3); // the distant pile was never a sink
    expect(sim.world.has(carrier, Carrying)).toBe(false); // set its load down rather than stand holding it
    // The plank landed once on the carrier's own tile and stayed there - no re-collect, no shuttle.
    const ownHeap = sim.world.get(carrier, Position);
    const dropped = [...sim.world.query(Stockpile, Position)].find(
      (e) => e !== pile && sim.world.get(e, Position).x === ownHeap.x,
    );
    expect(dropped !== undefined && sim.world.get(dropped, Stockpile).amounts.get(PLANK)).toBe(1);
  });

  it('a porter skips a good its store is full of and hauls the deliverable one (limit reached → next good)', () => {
    // A warehouse FULL of wood (150/150) but with room for planks; a porter bound to it; two loose piles -
    // wood (nearer, but the store is full of it) and plank (farther, deliverable). "Limit is limit": the
    // porter must STOP collecting wood entirely and fetch the plank instead - not loop, not stall.
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const wh = sim.world.create();
    sim.world.add(wh, Position, { x: fx.fromInt(7), y: fx.fromInt(0) });
    sim.world.add(wh, Building, { ...standingHouse(sim.content, 7, VIKING), built: ONE, level: 0 }); // warehouse, stocks 1..6
    sim.world.add(wh, Stockpile, { amounts: new Map([[WOOD, 150]]) }); // full for wood (cap 150)
    const porter = carrierAt(sim, 0, 0);
    sim.world.add(porter, JobAssignment, { workplace: wh }); // bound → a porter
    const woodPile = sim.world.create();
    sim.world.add(woodPile, Position, { x: fx.fromInt(2), y: fx.fromInt(0) });
    sim.world.add(woodPile, Stockpile, { amounts: new Map([[WOOD, 3]]) });
    const plankPile = sim.world.create();
    sim.world.add(plankPile, Position, { x: fx.fromInt(4), y: fx.fromInt(0) });
    sim.world.add(plankPile, Stockpile, { amounts: new Map([[PLANK, 3]]) });

    for (let i = 0; i < 450; i++) sim.step();

    expect(sim.world.get(wh, Stockpile).amounts.get(PLANK) ?? 0).toBe(3); // all the plank was hauled in
    expect(sim.world.get(woodPile, Stockpile).amounts.get(WOOD)).toBe(3); // the full good was left untouched
    expect(sim.world.has(porter, Carrying)).toBe(false); // the porter isn't stuck holding a surplus
  });

  it('a porter works for its own store alone: it leaves a pile only another store takes', () => {
    // The wood lies beside the granary's porter and the HQ would stock it, but the granary takes wheat only:
    // the porter lifts the wheat pile beyond the wood, never carrying for the HQ.
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(12, 1) });
    hqAt(sim, 11, 0);
    const granary = granaryAt(sim, 0, 0);
    const carrier = carrierAt(sim, 1, 0, granary);
    const wood = sim.world.create();
    sim.world.add(wood, Position, { x: fx.fromInt(2), y: fx.fromInt(0) });
    sim.world.add(wood, Stockpile, { amounts: new Map([[WOOD, 3]]) });
    const wheat = sim.world.create();
    sim.world.add(wheat, Position, { x: fx.fromInt(4), y: fx.fromInt(0) });
    sim.world.add(wheat, Stockpile, { amounts: new Map([[WHEAT, 3]]) });

    plannerSystem(sim.world, ctxOf(sim));

    const wheatNode = cellAnchorNode(4, 0);
    expect(sim.world.tryGet(carrier, MoveGoal)?.cell).toBe(sim.terrain?.nodeAt(wheatNode.hx, wheatNode.hy));
  });

  it("a porter leaves a workshop's output another store takes, even with no pile to lift", () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(12, 1) });
    hqAt(sim, 11, 0);
    const granary = granaryAt(sim, 0, 0);
    const carrier = carrierAt(sim, 1, 0, granary);
    sawmillAt(sim, 3, 0, 2);

    plannerSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(carrier, MoveGoal)).toBe(false);
  });

  it('a porter lifts the good of a mixed pile its own store takes, past one only another store takes', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(12, 1) });
    hqAt(sim, 11, 0);
    const granary = granaryAt(sim, 0, 0);
    const carrier = carrierAt(sim, 2, 0, granary);
    const pile = sim.world.create();
    sim.world.add(pile, Position, { x: fx.fromInt(2), y: fx.fromInt(0) });
    sim.world.add(pile, Stockpile, {
      amounts: new Map([
        [WOOD, 3],
        [WHEAT, 3],
      ]),
    });

    plannerSystem(sim.world, ctxOf(sim));

    expect(sim.world.tryGet(carrier, PickupClaim)?.goodType).toBe(WHEAT);
  });

  it('a gathering trade posted to a store never ferries a loose pile - the carrier beside it does', () => {
    // A store seats gathering trades beside its transport slot (the real `headquarters` declares carrier,
    // collector, fisher and hunter), so the post alone does not make a settler a porter: the gathering
    // trades bring in their own harvest. Both men are posted to the same store and share one pile, so the
    // trade is the only thing that separates them.
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const hq = hqAt(sim, 7, 0);
    const hunter = settlerWithJob(sim, 0, 0, HUNTER);
    sim.world.add(hunter, JobAssignment, { workplace: hq });
    const carrier = carrierAt(sim, 1, 0, hq);
    const pile = sim.world.create();
    sim.world.add(pile, Position, { x: fx.fromInt(4), y: fx.fromInt(0) });
    sim.world.add(pile, Stockpile, { amounts: new Map([[WOOD, 3]]) });

    plannerSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(hunter, MoveGoal)).toBe(false);
    expect(sim.world.has(hunter, CurrentAtomic)).toBe(false);
    // The pile really is haulable: the carrier walks to that exact tile.
    const pileNode = cellAnchorNode(4, 0);
    expect(sim.world.tryGet(carrier, MoveGoal)?.cell).toBe(sim.terrain?.nodeAt(pileNode.hx, pileNode.hy));
  });

  it('a porter lifts only ground piles within its collect radius of the store it works for', () => {
    // The near pile lies beside the porter but past the radius from its store; the far one lies inside it.
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(32, 1) });
    const hq = hqAt(sim, 0, 0);
    const outside = Math.ceil(WORKPLACE_COLLECT_RADIUS / 2) + 2;
    const carrier = carrierAt(sim, outside + 1, 0, hq);
    for (const cell of [outside, Math.floor(WORKPLACE_COLLECT_RADIUS / 2) - 1]) {
      const pile = sim.world.create();
      sim.world.add(pile, Position, { x: fx.fromInt(cell), y: fx.fromInt(0) });
      sim.world.add(pile, Stockpile, { amounts: new Map([[WOOD, 1]]) });
    }

    plannerSystem(sim.world, ctxOf(sim));

    const inside = cellAnchorNode(Math.floor(WORKPLACE_COLLECT_RADIUS / 2) - 1, 0);
    expect(sim.world.tryGet(carrier, MoveGoal)?.cell).toBe(sim.terrain?.nodeAt(inside.hx, inside.hy));
  });

  it('a porter leaves a ground pile past its collect radius where it lies, even right beside it', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(32, 1) });
    const hq = hqAt(sim, 0, 0);
    const outside = Math.ceil(WORKPLACE_COLLECT_RADIUS / 2) + 2;
    const carrier = carrierAt(sim, outside + 1, 0, hq);
    const pile = sim.world.create();
    sim.world.add(pile, Position, { x: fx.fromInt(outside), y: fx.fromInt(0) });
    sim.world.add(pile, Stockpile, { amounts: new Map([[WOOD, 1]]) });

    plannerSystem(sim.world, ctxOf(sim));

    const pileNode = cellAnchorNode(outside, 0);
    expect(sim.world.has(carrier, PickupClaim)).toBe(false);
    expect(sim.world.tryGet(carrier, MoveGoal)?.cell).not.toBe(sim.terrain?.nodeAt(pileNode.hx, pileNode.hy));
  });

  it('a porter passes wall and road sites holding delivered material for the ground pile beyond', () => {
    // A builder drops its wood into the site it is raising; that stock is the site's, not a heap to bring
    // in. The pickup cannot lift it either, so a porter sent there would walk back and forth for nothing.
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(10, 1) });
    const hq = hqAt(sim, 9, 0);
    const carrier = carrierAt(sim, 0, 0, hq);
    const wallType: ScriptLandscapeType = {
      typeId: WALL_GFX,
      walk: [],
      build: [],
      groups: [],
      wall: { maxHitpoints: 100, repairPerStrike: 1, construction: [{ goodType: WOOD, amount: 1 }] },
    };
    const wall = createPalisade(sim.world, wallType, { x: 4, y: 0, tribe: VIKING, underConstruction: true });
    if (wall === null) throw new Error('wall site');
    setStockAmount(sim.world, wall, WOOD, 1);
    const road = sim.world.create();
    sim.world.add(road, Position, positionOfNode(8, 0));
    sim.world.add(road, RoadSite, {
      tribe: VIKING,
      construction: [{ goodType: WOOD, amount: 1 }],
      reservation: null,
    });
    sim.world.add(road, Stockpile, { amounts: new Map([[WOOD, 1]]) });
    sim.world.add(road, UnderConstruction, { labor: fx.fromInt(0) });
    const pile = sim.world.create();
    sim.world.add(pile, Position, { x: fx.fromInt(6), y: fx.fromInt(0) });
    sim.world.add(pile, Stockpile, { amounts: new Map([[WOOD, 1]]) });

    plannerSystem(sim.world, ctxOf(sim));

    const pileNode = cellAnchorNode(6, 0);
    expect(sim.world.tryGet(carrier, MoveGoal)?.cell).toBe(sim.terrain?.nodeAt(pileNode.hx, pileNode.hy));
  });

  it('an UNEMPLOYED settler and a LOOSE carrier never haul (transport is a worked assignment)', () => {
    // Planks wait at the sawmill and the HQ could take them - but hauling belongs to the carrier
    // trade AND to a post: a settler of another idle trade (the fixture farmer, nothing to farm
    // here) and a carrier with no binding both stand idle. Planner-level (plannerSystem only), so the
    // carrier is deliberately left unposted.
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    hqAt(sim, 4, 0);
    const loose = carrierAt(sim, 0, 0); // carrier trade, no post
    const farmer = settlerWithJob(sim, 1, 0, FARMER);
    sawmillAt(sim, 3, 0, 2);
    plannerSystem(sim.world, ctxOf(sim));
    for (const e of [loose, farmer]) {
      expect(sim.world.has(e, MoveGoal)).toBe(false);
      expect(sim.world.has(e, CurrentAtomic)).toBe(false);
    }
  });
});

describe('carrier - end-to-end haul through the real schedule', () => {
  it('empties the sawmill over a longer run - all planks reach the HQ, none created or lost', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(4, 1) });
    const hq = hqAt(sim, 2, 0);
    const carrier = carrierAt(sim, 0, 0, hq);
    const mill = sawmillAt(sim, 1, 0, 3);

    for (let i = 0; i < 400; i++) sim.step();

    expect(sim.world.get(mill, Stockpile).amounts.get(PLANK) ?? 0).toBe(0); // sawmill drained
    expect(sim.world.get(hq, Stockpile).amounts.get(PLANK) ?? 0).toBe(3); // exactly the 3 it held
    expect(sim.world.has(carrier, Carrying)).toBe(false);
  });
});
