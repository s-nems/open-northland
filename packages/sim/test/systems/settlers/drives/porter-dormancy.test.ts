import { MISSION_BEHAVIOUR } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  addPerson,
  Building,
  JobAssignment,
  MoveGoal,
  Owner,
  Position,
  ResourceFootprint,
  Stockpile,
  setMissionBehaviour,
  setStockAmount,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { cellAnchorNode, fx, type NodeId, ONE, Simulation } from '../../../../src/index.js';
import { positionOfNode } from '../../../../src/nav/halfcell.js';
import { bindHaulFlag } from '../../../../src/systems/economy/work-flag.js';
import { unstampResourceFootprint } from '../../../../src/systems/footprint/resources.js';
import { plannerSystem } from '../../../../src/systems/index.js';
import { removeLandscapes } from '../../../../src/systems/landscape/edits.js';
import { playedIdentity } from '../../../../src/systems/readviews/index.js';
import {
  markPorterDormant,
  porterDormant,
} from '../../../../src/systems/settlers/drives/economy/porter-dormancy.js';
import type { PlannerContext } from '../../../../src/systems/settlers/planner/context.js';
import { collectTargets } from '../../../../src/systems/settlers/targets/index.js';
import {
  noteUnreachableGoal,
  UNREACHABLE_GOAL_MEMO_TICKS,
} from '../../../../src/systems/settlers/unreachable-goals.js';
import { navigationLimitFor } from '../../../../src/systems/signposts/index.js';
import { GossipCandidates } from '../../../../src/systems/social/index.js';
import { collectSupplyTally } from '../../../../src/systems/stores/index.js';
import { standingHouse } from '../../../fixtures/buildings.js';
import { testContent } from '../../../fixtures/content.js';
import { ctxOf } from '../../../fixtures/context.js';
import { idleReplanTick } from '../../../fixtures/idle-replan.js';
import { grassCellMap as grassMap } from '../../../fixtures/terrain.js';

/**
 * The porter rung's dormancy gate (economy/porter-dormancy.ts): a porter whose pickup scan found
 * nothing skips the identical re-scan, and - the property under test - WAKES on every input change
 * that could flip the answer. A missed wake is invisible to a single-pass test (the porter just
 * idles), so each case runs several empty planner passes first (going dormant) and then proves the
 * porter still reacts to the change. The elision itself is perf-only (byte-identical by design) and
 * is covered by the goldens plus the `cachesCoherent` dormancy verifier.
 */

const PLANK = 2;
const CARRIER = 36; // fixture job with NO allowedAtomics - it can't harvest, only haul
const HEADQUARTERS = 1; // passive store with a plank slot (capacity 150)
const HQ_PLANK_CAPACITY = 150;
const VIKING = 1;

function porterAt(sim: Simulation, x: number, y: number, boundTo: Entity): Entity {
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
  sim.world.add(e, JobAssignment, { workplace: boundTo });
  return e;
}

function hqAt(sim: Simulation, x: number, y: number, planks = 0): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  sim.world.add(e, Building, { ...standingHouse(sim.content, HEADQUARTERS, VIKING), built: ONE, level: 0 });
  sim.world.add(e, Stockpile, { amounts: new Map(planks > 0 ? [[PLANK, planks]] : []) });
  return e;
}

function groundPileAt(sim: Simulation, x: number, y: number, planks: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  sim.world.add(e, Stockpile, { amounts: new Map([[PLANK, planks]]) });
  return e;
}

/** Empty planner passes that take the porter through its failed scan into dormancy. */
function idlePasses(sim: Simulation, n = 3): void {
  for (let i = 0; i < n; i++) plannerSystem(sim.world, ctxOf(sim));
}

/** One planner pass on the porter's idle re-plan tick, so it reaches the porter rung rather than
 *  waiting out its idle period. */
function planDue(sim: Simulation, porter: Entity, from = sim.tick): void {
  plannerSystem(sim.world, { ...ctxOf(sim), tick: idleReplanTick(sim.world, porter, from) });
}

/** The terrain node at cell (x, y)'s anchor - throws when the sim has no map. */
function anchorCell(sim: Simulation, x: number, y: number): NodeId {
  const n = cellAnchorNode(x, y);
  const node = sim.terrain?.nodeAt(n.hx, n.hy);
  if (node === undefined) throw new Error('simulation has no terrain');
  return node;
}

describe('porter dormancy', () => {
  it('invalidates a dormant pickup scan when a script removes a landscape blocker', () => {
    const sim = new Simulation({
      seed: 1,
      content: testContent(),
      map: {
        ...grassMap(6, 1),
        landscapes: {
          types: [{ typeId: 1, walk: [{ dx: 0, dy: 0 }], build: [], groups: ['blocker'] }],
          placements: [{ id: 0, typeId: 1, hx: 4, hy: 0, level: 0 }],
        },
      },
    });
    const hq = hqAt(sim, 5, 0);
    const porter = porterAt(sim, 0, 0, hq);
    if (sim.terrain === undefined) throw new Error('mapped fixture');
    const ctx = ctxOf(sim);
    const plan: PlannerContext = {
      world: sim.world,
      ctx,
      terrain: sim.terrain,
      entity: porter,
      here: sim.terrain.nodeAt(0, 0),
      tribe: VIKING,
      jobType: CARRIER,
      identity: playedIdentity(VIKING, CARRIER),
      experience: new Map(),
      owner: undefined,
      limit: null,
      targets: collectTargets(sim.world, ctx, sim.terrain),
      supply: collectSupplyTally(sim.world),
      gossipCandidates: new GossipCandidates(sim.world, sim.content),
    };
    markPorterDormant(plan);
    expect(porterDormant(plan)).toBe(true);
    removeLandscapes(sim.world, ctx, sim.terrain, { hx: 4, hy: 0 }, 0);
    expect(porterDormant(plan)).toBe(false);
  });

  it("invalidates a dormant pickup scan when the porter's flag moves", () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(30, 1) });
    const hq = hqAt(sim, 0, 0);
    const porter = porterAt(sim, 1, 0, hq);
    bindHaulFlag(sim.world, ctxOf(sim), porter, { x: fx.fromInt(20), y: fx.fromInt(0) });
    if (sim.terrain === undefined) throw new Error('mapped fixture');
    const ctx = ctxOf(sim);
    const plan: PlannerContext = {
      world: sim.world,
      ctx,
      terrain: sim.terrain,
      entity: porter,
      here: anchorCell(sim, 1, 0),
      tribe: VIKING,
      jobType: CARRIER,
      identity: playedIdentity(VIKING, CARRIER),
      experience: new Map(),
      owner: undefined,
      limit: null,
      targets: collectTargets(sim.world, ctx, sim.terrain),
      supply: collectSupplyTally(sim.world),
      gossipCandidates: new GossipCandidates(sim.world, sim.content),
    };
    markPorterDormant(plan);
    expect(porterDormant(plan)).toBe(true);
    bindHaulFlag(sim.world, ctxOf(sim), porter, { x: fx.fromInt(5), y: fx.fromInt(0) }); // a position write only
    expect(porterDormant(plan)).toBe(false);
  });

  it('invalidates a confined dormant scan when a block leaves the ground its reach searched', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(6, 1) });
    sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
    sim.step();
    const hq = hqAt(sim, 5, 0);
    sim.world.add(hq, Owner, { player: 0 });
    const porter = porterAt(sim, 0, 0, hq);
    sim.world.add(porter, Owner, { player: 0 });
    const trunk = sim.world.create();
    sim.world.add(trunk, Position, positionOfNode(4, 0));
    sim.world.add(trunk, ResourceFootprint, { walk: [{ dx: 0, dy: 0 }], build: [], work: [] });
    if (sim.terrain === undefined) throw new Error('mapped fixture');
    const ctx = ctxOf(sim);
    const plan: PlannerContext = {
      world: sim.world,
      ctx,
      terrain: sim.terrain,
      entity: porter,
      here: anchorCell(sim, 0, 0),
      tribe: VIKING,
      jobType: CARRIER,
      identity: playedIdentity(VIKING, CARRIER),
      experience: new Map(),
      owner: 0,
      limit: navigationLimitFor(sim.world, sim.content, sim.terrain, porter),
      targets: collectTargets(sim.world, ctx, sim.terrain),
      supply: collectSupplyTally(sim.world),
      gossipCandidates: new GossipCandidates(sim.world, sim.content),
    };
    markPorterDormant(plan);
    expect(porterDormant(plan)).toBe(true);
    unstampResourceFootprint(sim.world, trunk);
    expect(porterDormant(plan)).toBe(false);
  });

  it("invalidates a dormant pickup scan when a script lifts the porter's walk range", () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(6, 1) });
    const hq = hqAt(sim, 5, 0);
    const porter = porterAt(sim, 0, 0, hq);
    if (sim.terrain === undefined) throw new Error('mapped fixture');
    const ctx = ctxOf(sim);
    const plan: PlannerContext = {
      world: sim.world,
      ctx,
      terrain: sim.terrain,
      entity: porter,
      here: anchorCell(sim, 0, 0),
      tribe: VIKING,
      jobType: CARRIER,
      identity: playedIdentity(VIKING, CARRIER),
      experience: new Map(),
      owner: undefined,
      limit: null,
      targets: collectTargets(sim.world, ctx, sim.terrain),
      supply: collectSupplyTally(sim.world),
      gossipCandidates: new GossipCandidates(sim.world, sim.content),
    };
    markPorterDormant(plan);
    expect(porterDormant(plan)).toBe(true);
    setMissionBehaviour(sim.world, porter, MISSION_BEHAVIOUR.UNLIMITED_WALK_RANGE, true);
    expect(porterDormant(plan)).toBe(false);
  });

  it('a dormant porter still reacts when a new ground pile appears', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(6, 1) });
    const hq = hqAt(sim, 5, 0);
    const porter = porterAt(sim, 0, 0, hq);
    idlePasses(sim); // nothing to fetch - the porter goes dormant
    expect(sim.world.has(porter, MoveGoal)).toBe(false);

    groundPileAt(sim, 3, 0, 2); // the Stockpile add bumps the membership generation - a wake
    planDue(sim, porter);
    expect(sim.world.has(porter, MoveGoal)).toBe(true);
  });

  it('a dormant porter still reacts when an in-place stock write frees its sink', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(6, 1) });
    const hq = hqAt(sim, 5, 0, HQ_PLANK_CAPACITY); // the porter's post, full of planks - no sink
    const porter = porterAt(sim, 0, 0, hq);
    groundPileAt(sim, 3, 0, 2); // a pile it would fetch, were the plank deliverable
    idlePasses(sim); // undeliverable everywhere - the porter goes dormant
    expect(sim.world.has(porter, MoveGoal)).toBe(false);

    // The elision is real: a bare Map write defeating the readonly view (bypassing World.mut, which
    // every system stock write reaches through setStockAmount) is invisible to the dormant porter and
    // to the sink ledger its pickup probe reads - and the ledger's verifier catches exactly this
    // incoherence, so a future unlogged write cannot slip past invariant-checked runs.
    (sim.world.get(hq, Stockpile).amounts as Map<number, number>).set(PLANK, 0);
    planDue(sim, porter);
    expect(sim.world.has(porter, MoveGoal)).toBe(false);
    expect(sim.world.verifyCaches().some((m) => m.includes('storeSinks'))).toBe(true);

    // Logged through the seam (the value generation the dormancy version tracks), the freed sink
    // wakes the porter.
    setStockAmount(sim.world, hq, PLANK, 0);
    planDue(sim, porter);
    expect(sim.world.has(porter, MoveGoal)).toBe(true);
  });

  it('a porter whose memo vetoed the only pile is not left dormant past the memo expiry', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(6, 1) });
    const hq = hqAt(sim, 5, 0);
    const porter = porterAt(sim, 0, 0, hq);
    groundPileAt(sim, 3, 0, 2);
    // The pile's cell is a goal this porter's route just failed on - the scan finds nothing, and no
    // other tracked input will change before the memo runs out.
    noteUnreachableGoal(sim.world, ctxOf(sim), porter, anchorCell(sim, 3, 0));
    idlePasses(sim);
    expect(sim.world.has(porter, MoveGoal)).toBe(false); // vetoed - nothing to fetch for now

    // Expiry is a pure tick read (no component write bumps the scan version), so the gate must not
    // have banked this scan: past the memo window the porter re-scans and fetches the pile.
    planDue(sim, porter, UNREACHABLE_GOAL_MEMO_TICKS);
    expect(sim.world.has(porter, MoveGoal)).toBe(true);
  });

  it('a dormant porter re-scans after being displaced (its confinement circle moved with it)', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(6, 1) });
    const hq = hqAt(sim, 5, 0);
    const porter = porterAt(sim, 0, 0, hq);
    idlePasses(sim);
    expect(sim.world.has(porter, MoveGoal)).toBe(false);

    groundPileAt(sim, 3, 0, 2);
    // A pile appearing and the porter moving in the same window must not mask each other: shift the
    // porter (node change), then plan - the entry mismatches on both fields and the scan re-runs.
    sim.world.mut(porter, Position).x = fx.fromInt(1);
    planDue(sim, porter);
    expect(sim.world.has(porter, MoveGoal)).toBe(true);
  });
});
