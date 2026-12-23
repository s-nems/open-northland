import { describe, expect, it } from 'vitest';
import {
  Anger,
  AttackOrder,
  Engagement,
  Livestock,
  MoveGoal,
  Owner,
  PathRequest,
  Position,
  StayPoint,
  Stranded,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { fx, positionOfNode, Simulation } from '../../../src/index.js';
import {
  ANIMAL_SPACING_NODES,
  animalWanderSystem,
  LIVESTOCK_GRAZE_LEASH_NODES,
  LIVESTOCK_WANDER_PERIOD_TICKS,
  manhattan,
} from '../../../src/systems/index.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { addSettlerOfTribe } from '../../fixtures/settler.js';
import { grassCellMap as grassMap } from '../../fixtures/terrain.js';

/**
 * Tests for the AnimalWanderSystem: claimed livestock's calm grazing steps and the un-stacking sidestep
 * every standing animal takes. Scenarios use the fixture bear (stayPointRange 6, see fixtures/content.ts)
 * claimed by player 0, and all coordinates are half-cell node coords.
 */

const BEAR = 10; // the fixture animal: stayPointRange 6, searchForLeader, maximumLeaderDistance 3
const BEE = 11; // a solitary fixture animal: no maximumDistanceToStayPoint at all
/** Many calm-cadence periods over, so a frozen creature cannot pass by luck. */
const SETTLE_TICKS = 20 * LIVESTOCK_WANDER_PERIOD_TICKS;
/** Ticks of the full schedule, past several stay decisions and the planner's stranded retry window. */
const STEP_TICKS = 400;

/** A claimed animal standing at half-cell node (x, y), anchored to a stay point at node `anchor`. */
function grazerAt(sim: Simulation, x: number, y: number, anchor = { x, y }, tribe = BEAR): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(x, y));
  addSettlerOfTribe(sim, e, {
    tribe,
    jobType: null,
    hunger: fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('the fixture sim needs a terrain graph');
  sim.world.add(e, StayPoint, { cell: terrain.nodeAt(anchor.x, anchor.y) });
  sim.world.add(e, Livestock, {});
  sim.world.add(e, Owner, { player: 0 });
  return e;
}

/** Run the wander pass until it hands `e` a goal, up to `ticks` rolls. */
function rollUntilGoal(sim: Simulation, e: Entity, ticks = SETTLE_TICKS): boolean {
  for (let i = 0; i < ticks; i++) {
    animalWanderSystem(sim.world, ctxOf(sim));
    if (sim.world.has(e, MoveGoal)) return true;
  }
  return false;
}

describe('animalWanderSystem: the grazing drive', () => {
  it('eventually sends an idle animal to a node a step away', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(20, 20) });
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('the fixture sim needs a terrain graph');
    const bear = grazerAt(sim, 10, 10);

    expect(rollUntilGoal(sim, bear)).toBe(true);
    const goal = sim.world.get(bear, MoveGoal).cell;
    expect(manhattan(terrain, goal, terrain.nodeAt(10, 10))).toBeLessThanOrEqual(LIVESTOCK_GRAZE_LEASH_NODES);
  });

  it('keeps a CLAIMED animal on the short grazing leash, not its species territory', () => {
    const sim = new Simulation({ seed: 7, content: testContent(), map: grassMap(30, 30) });
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('the fixture sim needs a terrain graph');
    const anchorCell = terrain.nodeAt(15, 15);
    // The claim (Livestock + Owner), not the species, shrinks the leash from its territory radius (6) to
    // the grazing leash.
    const claimed = grazerAt(sim, 15, 15);

    let goals = 0;
    for (let i = 0; i < SETTLE_TICKS; i++) {
      animalWanderSystem(sim.world, ctxOf(sim));
      const goal = sim.world.tryGet(claimed, MoveGoal);
      if (goal === undefined) continue;
      goals++;
      expect(manhattan(terrain, goal.cell, anchorCell)).toBeLessThanOrEqual(LIVESTOCK_GRAZE_LEASH_NODES);
      const c = terrain.coordsOf(goal.cell);
      const p = sim.world.mut(claimed, Position);
      const centre = positionOfNode(c.x, c.y);
      p.x = centre.x;
      p.y = centre.y;
      sim.world.remove(claimed, MoveGoal);
    }
    expect(goals).toBeGreaterThan(0); // it still grazes - the calm cadence idles, it doesn't freeze
  });

  it('sidesteps standers off a shared node - the lowest id keeps the spot, the rest fan out', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(20, 20) });
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('the fixture sim needs a terrain graph');
    const shared = terrain.nodeAt(10, 10);
    const keeper = grazerAt(sim, 10, 10);
    const second = grazerAt(sim, 10, 10);
    const third = grazerAt(sim, 10, 10);

    animalWanderSystem(sim.world, ctxOf(sim)); // one pass: the sidestep is immediate, no rng roll

    expect(sim.world.has(keeper, MoveGoal)).toBe(false); // the keeper holds the spot
    const secondGoal = sim.world.get(second, MoveGoal).cell;
    const thirdGoal = sim.world.get(third, MoveGoal).cell;
    for (const goal of [secondGoal, thirdGoal]) {
      expect(manhattan(terrain, goal, shared)).toBeGreaterThanOrEqual(ANIMAL_SPACING_NODES);
      expect(manhattan(terrain, goal, shared)).toBeLessThanOrEqual(2);
    }
    // Distinct fields, not merely distinct nodes - the spots themselves hold the spacing.
    expect(manhattan(terrain, secondGoal, thirdGoal)).toBeGreaterThanOrEqual(ANIMAL_SPACING_NODES);
  });

  it('sidesteps an animal standing half a cell from another - adjacent nodes read as one field', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(20, 20) });
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('the fixture sim needs a terrain graph');
    const keeper = grazerAt(sim, 10, 10);
    const crowding = grazerAt(sim, 11, 10); // Manhattan 1: inside the keeper's field

    animalWanderSystem(sim.world, ctxOf(sim));

    expect(sim.world.has(keeper, MoveGoal)).toBe(false); // the keeper holds the field
    const goal = sim.world.get(crowding, MoveGoal).cell;
    expect(manhattan(terrain, goal, terrain.nodeAt(10, 10))).toBeGreaterThanOrEqual(ANIMAL_SPACING_NODES);
  });

  it("never grazes into a standing animal's field (the node or its half-cell surroundings)", () => {
    const sim = new Simulation({ seed: 11, content: testContent(), map: grassMap(30, 30) });
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('the fixture sim needs a terrain graph');
    // The fixture BEE holds its node forever (no territory), a permanent stander in the bear's range.
    const post = grazerAt(sim, 12, 10, { x: 12, y: 10 }, BEE);
    const bear = grazerAt(sim, 10, 10);
    const postNode = terrain.nodeAt(12, 10);

    for (let i = 0; i < 2000; i++) {
      animalWanderSystem(sim.world, ctxOf(sim));
      expect(sim.world.has(post, MoveGoal)).toBe(false);
      const goal = sim.world.tryGet(bear, MoveGoal);
      if (goal === undefined) continue;
      expect(manhattan(terrain, goal.cell, postNode)).toBeGreaterThanOrEqual(ANIMAL_SPACING_NODES);
      const c = terrain.coordsOf(goal.cell);
      const p = sim.world.mut(bear, Position);
      const centre = positionOfNode(c.x, c.y);
      p.x = centre.x;
      p.y = centre.y;
      sim.world.remove(bear, MoveGoal);
    }
  });

  it('lets a creature displaced past its leash step back toward the anchor', () => {
    const sim = new Simulation({ seed: 5, content: testContent(), map: grassMap(30, 30) });
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('the fixture sim needs a terrain graph');
    const anchorCell = terrain.nodeAt(10, 10);
    // Pushed well past the leash: every in-range step is refused, so only a homeward one is left.
    const bear = grazerAt(sim, 24, 10, { x: 10, y: 10 });
    const startGap = manhattan(terrain, terrain.nodeAt(24, 10), anchorCell);

    expect(rollUntilGoal(sim, bear)).toBe(true);
    const goal = sim.world.get(bear, MoveGoal).cell;
    expect(manhattan(terrain, goal, anchorCell)).toBeLessThan(startGap);
  });

  it('holds a fight against the graze roll (an engaged, provoked or ordered creature is left alone)', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(20, 20) });
    const engaged = grazerAt(sim, 5, 5);
    sim.world.add(engaged, Engagement, { repathAt: 0 });
    const provoked = grazerAt(sim, 12, 12);
    sim.world.add(provoked, Anger, { until: 10_000 });
    const ordered = grazerAt(sim, 16, 4);
    sim.world.add(ordered, AttackOrder, { target: engaged });

    for (let i = 0; i < SETTLE_TICKS; i++) animalWanderSystem(sim.world, ctxOf(sim));

    // combatSystem skips acquisition for a travelling unit, so a graze goal here would walk a
    // creature out of its own fight.
    expect(sim.world.has(engaged, MoveGoal)).toBe(false);
    expect(sim.world.has(provoked, MoveGoal)).toBe(false);
    expect(sim.world.has(ordered, MoveGoal)).toBe(false);
  });
});

describe('a creature whose route the router refused', () => {
  it('sheds the dead route and grazes again - wildlife runs the same stranded recovery as a settler', () => {
    // The grazing and wildlife drives both skip a travelling creature, and nothing on the nav side
    // retries a failed request, so the planner's stale-intent janitor is what un-parks the animal
    // (`settlers/planner/replan.ts`). It sweeps `Settler`, not `Person`: a creature left out of that
    // sweep would stand frozen for the rest of the game.
    const sim = new Simulation({ seed: 5, content: testContent(), map: grassMap(20, 20) });
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('the fixture sim needs a terrain graph');
    const bear = grazerAt(sim, 10, 10);
    sim.world.add(bear, MoveGoal, { cell: terrain.nodeAt(12, 10) });
    sim.world.add(bear, PathRequest, {
      start: terrain.nodeAt(10, 10),
      goal: terrain.nodeAt(12, 10),
      failed: true,
    });

    // Well past the planner's stranded retry window, so the park-then-shed has had its turn.
    for (let i = 0; i < STEP_TICKS; i++) sim.step();

    expect(sim.world.has(bear, PathRequest)).toBe(false);
    expect(sim.world.has(bear, Stranded)).toBe(false);
  });
});
