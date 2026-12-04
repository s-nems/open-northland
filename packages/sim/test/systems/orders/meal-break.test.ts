import { MISSION_BEHAVIOUR } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  addCurrentAtomic,
  Building,
  CurrentAtomic,
  DeferredOrder,
  Equipment,
  EquipOrder,
  MealBreak,
  MealBreakRetry,
  MoveGoal,
  NoRegeneration,
  OrderQueue,
  Owner,
  PlayerOrder,
  Position,
  Resting,
  SettlerNeeds,
  SIGNPOST_SPACING_NODES,
  Signpost,
  Stockpile,
  setMissionBehaviour,
} from '../../../src/components/index.js';
import type { Command } from '../../../src/core/commands/index.js';
import { type Fixed, fx } from '../../../src/core/fixed.js';
import type { Entity } from '../../../src/ecs/world.js';
import { cellAnchorNode, ONE, Simulation } from '../../../src/index.js';
import {
  NEED_CRITICAL_THRESHOLD,
  NEED_DRIVE_THRESHOLD,
  needBar,
  needLevel,
} from '../../../src/systems/index.js';
import { sendUnit } from '../../../src/systems/orders/index.js';
import { MEAL_BREAK_RETRY_TICKS } from '../../../src/systems/orders/meal-break.js';
import { standingHouse } from '../../fixtures/buildings.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { settlerAt } from '../../fixtures/settler.js';
import { grassCellMap as grassMap } from '../../fixtures/terrain.js';

/** Hunger at the level the HUD marks takes a settler off its player orders to eat, then the orders go on. */

const VIKING = 1;
const HUMAN_PLAYER = 0;
const WOODCUTTER = 1;
const SCOUT = 27;
const SOLDIER = 31;
const HEADQUARTERS = 1;
const FOOD = 3;
const MEAD = 13;
const FOOD_POTION = 14; // fixture `potion_food_small`
const LARDER = 5;
const WALK_BUDGET = 1200;
const EAT_ATOMIC = 10;
const EAT_TICKS = 5; // fixture `viking_eat` length
/** Ticks of drain before a walker given this much hunger reaches the critical level: well into its walk. */
const TICKS_TO_CRITICAL = 40;
const NEARLY_CRITICAL: Fixed = fx.sub(NEED_CRITICAL_THRESHOLD, needBar(TICKS_TO_CRITICAL));
/** A pile column a walker from column 2 reaches only after the grace an order earns has run out. */
const POTION_BEYOND_GRACE_X = 24;

function freshSim(width = 96, height = 8): Simulation {
  return new Simulation({ seed: 1, content: testContent(), map: grassMap(width, height) });
}

function ownedSettler(sim: Simulation, x: number, y: number, jobType: number, needs = {}): Entity {
  const e = settlerAt(sim, { jobType, needs, position: { x: fx.fromInt(x), y: fx.fromInt(y) } });
  sim.world.add(e, Owner, { player: HUMAN_PLAYER });
  return e;
}

function larderAt(sim: Simulation, x: number, y: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  sim.world.add(e, Building, { ...standingHouse(sim.content, HEADQUARTERS, VIKING), built: ONE, level: 0 });
  sim.world.add(e, Owner, { player: HUMAN_PLAYER });
  sim.world.add(e, Stockpile, { amounts: new Map([[FOOD, LARDER]]) });
  return e;
}

function pileAt(sim: Simulation, x: number, y: number, goodType: number): void {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(y) });
  sim.world.add(e, Stockpile, { amounts: new Map([[goodType, 1]]) });
}

function walk(e: Entity, cx: number, cy: number, queued = false): Command {
  const n = cellAnchorNode(cx, cy);
  return { kind: 'moveUnit', entity: e, x: n.hx, y: n.hy, ...(queued ? { queued } : {}) };
}

function standsAt(sim: Simulation, e: Entity, cx: number, cy: number): boolean {
  const p = sim.world.get(e, Position);
  return fx.toInt(p.x) === cx && fx.toInt(p.y) === cy && !sim.world.has(e, PlayerOrder);
}

function hunger(sim: Simulation, e: Entity): Fixed {
  return needLevel(sim.world.get(e, SettlerNeeds), 'hunger', sim.tick);
}

/** Step until `done`, reporting whether a meal break ever held the settler on the way. */
function stepUntil(sim: Simulation, e: Entity, done: () => boolean, budget = WALK_BUDGET): boolean {
  let broke = false;
  for (let t = 0; t < budget && !done(); t++) {
    sim.step();
    broke ||= sim.world.has(e, MealBreak);
  }
  return broke;
}

describe('meal break', () => {
  it('a starving scout eats between its queued signposts, then erects them all', () => {
    const sim = freshSim();
    const larder = larderAt(sim, 6, 6);
    const scout = ownedSettler(sim, 2, 2, SCOUT, { hunger: NEED_CRITICAL_THRESHOLD });
    const spots = [8, 8 + SIGNPOST_SPACING_NODES, 8 + 2 * SIGNPOST_SPACING_NODES];
    spots.forEach((x, i) => {
      sim.enqueueSetup({ kind: 'placeSignpost', entity: scout, x, y: 4, ...(i > 0 ? { queued: true } : {}) });
    });
    const broke = stepUntil(sim, scout, () => [...sim.world.query(Signpost)].length === spots.length);
    expect(broke).toBe(true);
    expect([...sim.world.query(Signpost)]).toHaveLength(spots.length);
    expect(sim.world.get(larder, Stockpile).amounts.get(FOOD)).toBeLessThan(LARDER);
    expect(hunger(sim, scout)).toBeLessThan(NEED_DRIVE_THRESHOLD);
  });

  it('holds the queue while it walks to food, its next order kept at the head', () => {
    const sim = freshSim();
    larderAt(sim, 30, 6);
    const e = ownedSettler(sim, 2, 2, WOODCUTTER, { hunger: NEED_CRITICAL_THRESHOLD });
    sim.world.add(e, OrderQueue, {
      orders: [walk(e, 40, 2) as Extract<Command, { kind: 'moveUnit' }>],
      owner: HUMAN_PLAYER,
    });
    sim.step();
    expect(sim.world.has(e, MealBreak)).toBe(true);
    expect(sim.world.get(e, OrderQueue).orders).toHaveLength(1);
    expect(sim.world.has(e, PlayerOrder)).toBe(false);
    expect(sim.world.has(e, MoveGoal)).toBe(true); // to the larder
  });

  it('turns off a long walk once hunger reaches the critical level, eats, and walks the order out', () => {
    const sim = freshSim();
    const larder = larderAt(sim, 20, 6);
    const e = ownedSettler(sim, 2, 2, WOODCUTTER, { hunger: NEARLY_CRITICAL });
    sim.enqueueSetup(walk(e, 60, 2));
    const broke = stepUntil(sim, e, () => standsAt(sim, e, 60, 2) && !sim.world.has(e, OrderQueue));
    expect(broke).toBe(true);
    expect(standsAt(sim, e, 60, 2)).toBe(true);
    expect(sim.world.get(larder, Stockpile).amounts.get(FOOD)).toBeLessThan(LARDER);
  });

  it('a soldier whose regeneration is prohibited marches on hungry', () => {
    const sim = freshSim();
    const larder = larderAt(sim, 20, 6);
    const e = ownedSettler(sim, 2, 2, SOLDIER, { hunger: NEARLY_CRITICAL });
    sim.world.add(e, NoRegeneration, { prohibited: true });
    sim.enqueueSetup(walk(e, 60, 2));
    const broke = stepUntil(sim, e, () => standsAt(sim, e, 60, 2));
    expect(broke).toBe(false);
    expect(standsAt(sim, e, 60, 2)).toBe(true);
    expect(sim.world.get(larder, Stockpile).amounts.get(FOOD)).toBe(LARDER);
  });

  it('a soldier allowed to regenerate breaks off like a civilian', () => {
    const sim = freshSim();
    larderAt(sim, 20, 6);
    const e = ownedSettler(sim, 2, 2, SOLDIER, { hunger: NEARLY_CRITICAL });
    sim.enqueueSetup(walk(e, 60, 2));
    expect(stepUntil(sim, e, () => standsAt(sim, e, 60, 2))).toBe(true);
  });

  it('stops on the way to drink its mead, then walks its order and the one queued behind it', () => {
    const sim = freshSim();
    const larder = larderAt(sim, 20, 6);
    const e = ownedSettler(sim, 2, 2, WOODCUTTER, { hunger: NEARLY_CRITICAL });
    const misc = [{ goodType: MEAD, degreeOfUse: fx.fromInt(0) }, null, null, null];
    sim.world.add(e, Equipment, { boots: null, tool: null, weapon: null, armor: null, misc });
    sim.enqueueSetup(walk(e, 60, 2));
    sim.enqueueSetup(walk(e, 60, 5, true));
    let drank = false;
    let reachedFirst = false;
    const broke = stepUntil(sim, e, () => {
      drank ||= sim.world.tryGet(e, CurrentAtomic)?.effect.kind === 'drink';
      const p = sim.world.get(e, Position);
      reachedFirst ||= fx.toInt(p.x) === 60 && fx.toInt(p.y) === 2;
      return standsAt(sim, e, 60, 5) && !sim.world.has(e, OrderQueue);
    });
    expect(drank && reachedFirst).toBe(true);
    expect(broke).toBe(false);
    expect(standsAt(sim, e, 60, 5)).toBe(true);
    expect(sim.world.get(e, Equipment).misc[0]?.degreeOfUse).toBeGreaterThan(fx.fromInt(0));
    expect(sim.world.get(larder, Stockpile).amounts.get(FOOD)).toBe(LARDER);
  });

  it('fatigue waits for the orders to run out', () => {
    const sim = freshSim();
    const e = ownedSettler(sim, 2, 2, WOODCUTTER, { fatigue: ONE });
    sim.enqueueSetup(walk(e, 30, 2));
    sim.enqueueSetup(walk(e, 30, 5, true));
    const broke = stepUntil(sim, e, () => standsAt(sim, e, 30, 5) && !sim.world.has(e, OrderQueue));
    expect(broke).toBe(false);
    expect(standsAt(sim, e, 30, 5)).toBe(true);
  });

  it('with nothing in reach to eat it walks on and leaves the next break for later', () => {
    const sim = freshSim();
    const e = ownedSettler(sim, 2, 2, WOODCUTTER, { hunger: NEARLY_CRITICAL });
    sim.enqueueSetup(walk(e, 60, 2));
    stepUntil(sim, e, () => sim.world.has(e, MealBreakRetry));
    const retry = sim.world.get(e, MealBreakRetry).retryAt;
    expect(retry).toBeGreaterThan(sim.tick);
    expect(retry).toBeLessThanOrEqual(sim.tick + MEAL_BREAK_RETRY_TICKS);
    const broke = stepUntil(sim, e, () => standsAt(sim, e, 60, 2) || sim.tick >= retry);
    expect(broke).toBe(false);
    expect(sim.world.has(e, OrderQueue) || sim.world.has(e, PlayerOrder) || standsAt(sim, e, 60, 2)).toBe(
      true,
    );
  });

  it('an order given during the break calls the break and the waiting orders off', () => {
    const sim = freshSim();
    larderAt(sim, 30, 6);
    const e = ownedSettler(sim, 2, 2, WOODCUTTER, { hunger: NEED_CRITICAL_THRESHOLD });
    sim.world.add(e, OrderQueue, {
      orders: [walk(e, 40, 2) as Extract<Command, { kind: 'moveUnit' }>],
      owner: HUMAN_PLAYER,
    });
    sim.step();
    expect(sim.world.has(e, MealBreak)).toBe(true);
    sim.enqueueSetup(walk(e, 2, 6));
    sim.step();
    expect(sim.world.has(e, MealBreak)).toBe(false);
    expect(sim.world.has(e, OrderQueue)).toBe(false);
    expect(sim.world.has(e, CurrentAtomic)).toBe(false);
    expect(sim.world.has(e, PlayerOrder)).toBe(true);
  });
  it('obeys a walk the player orders a starving settler, and breaks for food once the grace runs out', () => {
    const sim = freshSim();
    larderAt(sim, 20, 6);
    const e = ownedSettler(sim, 2, 2, WOODCUTTER, { hunger: NEED_CRITICAL_THRESHOLD });
    sim.enqueueSetup(walk(e, 80, 2));
    const graceEnd = sim.tick + 1 + MEAL_BREAK_RETRY_TICKS;
    const brokeEarly = stepUntil(sim, e, () => sim.tick >= graceEnd - 1);
    expect(brokeEarly).toBe(false);
    expect(sim.world.has(e, PlayerOrder)).toBe(true);
    expect(stepUntil(sim, e, () => sim.world.has(e, MealBreak))).toBe(true);
  });

  it('fetches the food potion the player orders a starving settler instead of walking off to food', () => {
    const sim = freshSim();
    const larder = larderAt(sim, 60, 6);
    pileAt(sim, POTION_BEYOND_GRACE_X, 2, FOOD_POTION);
    const e = ownedSettler(sim, 2, 2, WOODCUTTER, { hunger: NEED_CRITICAL_THRESHOLD });
    sim.enqueueSetup({ kind: 'equipGood', entity: e, group: 'misc', slot: 0, goodType: FOOD_POTION });
    stepUntil(sim, e, () => sim.tick > 1 && !sim.world.has(e, EquipOrder));
    expect(sim.world.get(e, Equipment).misc[0]?.goodType).toBe(FOOD_POTION);
    expect(hunger(sim, e)).toBeLessThan(NEED_DRIVE_THRESHOLD);
    expect(sim.world.get(larder, Stockpile).amounts.get(FOOD)).toBe(LARDER);
  });

  it("never breaks a map script's walk", () => {
    const sim = freshSim();
    const larder = larderAt(sim, 20, 6);
    const e = ownedSettler(sim, 2, 2, WOODCUTTER, { hunger: NEARLY_CRITICAL });
    const n = cellAnchorNode(60, 2);
    sendUnit(sim.world, ctxOf(sim), e, n.hx, n.hy);
    const broke = stepUntil(sim, e, () => standsAt(sim, e, 60, 2));
    expect(broke).toBe(false);
    expect(standsAt(sim, e, 60, 2)).toBe(true);
    expect(sim.world.get(larder, Stockpile).amounts.get(FOOD)).toBe(LARDER);
  });

  it('an attack-move it broke off marches on to its own goal after the meal', () => {
    const sim = freshSim();
    larderAt(sim, 20, 6);
    const e = ownedSettler(sim, 2, 2, SOLDIER, { hunger: NEARLY_CRITICAL });
    const n = cellAnchorNode(60, 2);
    sim.enqueueSetup({ kind: 'attackMoveUnit', entity: e, x: n.hx, y: n.hy });
    let resumedMarch = false;
    const broke = stepUntil(sim, e, () => {
      if (sim.world.has(e, MealBreak)) return false;
      resumedMarch ||=
        sim.world.has(e, MealBreakRetry) === false &&
        hunger(sim, e) < NEED_DRIVE_THRESHOLD &&
        sim.world.tryGet(e, PlayerOrder)?.attackMove !== undefined;
      return standsAt(sim, e, 60, 2);
    });
    expect(broke).toBe(true);
    expect(resumedMarch).toBe(true);
    expect(standsAt(sim, e, 60, 2)).toBe(true);
  });

  it('a walk order steps a settler out of the building it waited in', () => {
    const sim = freshSim();
    const larder = larderAt(sim, 4, 2);
    const e = ownedSettler(sim, 4, 2, WOODCUTTER);
    sim.world.add(e, Resting, { at: larder });
    sim.enqueueSetup(walk(e, 30, 2));
    sim.step();
    expect(sim.world.has(e, PlayerOrder)).toBe(true);
    expect(sim.world.has(e, Resting)).toBe(false);
  });
  it('a refused order leaves the meal break as it was', () => {
    const sim = freshSim();
    const larder = larderAt(sim, 30, 6);
    const e = ownedSettler(sim, 2, 2, WOODCUTTER, { hunger: NEED_CRITICAL_THRESHOLD });
    sim.world.add(e, OrderQueue, {
      orders: [walk(e, 40, 2) as Extract<Command, { kind: 'moveUnit' }>],
      owner: HUMAN_PLAYER,
    });
    sim.step();
    expect(sim.world.has(e, MealBreak)).toBe(true);
    sim.enqueueSetup({ kind: 'openChest', entity: e, chest: larder }); // not a chest
    sim.step();
    expect(sim.world.has(e, MealBreak)).toBe(true);
    expect(sim.world.has(e, MealBreakRetry)).toBe(false);
    expect(sim.world.has(e, PlayerOrder)).toBe(false);
  });

  it("a script's walk parked behind a clip stays the script's", () => {
    const sim = freshSim();
    const e = ownedSettler(sim, 2, 2, WOODCUTTER);
    addCurrentAtomic(sim.world, e, {
      atomicId: EAT_ATOMIC,
      duration: EAT_TICKS,
      effect: { kind: 'idle' },
      targetEntity: null,
      targetTile: null,
    });
    const n = cellAnchorNode(30, 2);
    sendUnit(sim.world, ctxOf(sim), e, n.hx, n.hy);
    expect(sim.world.get(e, DeferredOrder).scripted).toBe(true);
    for (let t = 0; t <= EAT_TICKS && !sim.world.has(e, PlayerOrder); t++) sim.step();
    expect(sim.world.get(e, PlayerOrder).scripted).toBe(true);
  });

  it("a script's attack-move parked behind a clip stays the script's march", () => {
    const sim = freshSim();
    const e = ownedSettler(sim, 2, 2, WOODCUTTER);
    addCurrentAtomic(sim.world, e, {
      atomicId: EAT_ATOMIC,
      duration: EAT_TICKS,
      effect: { kind: 'idle' },
      targetEntity: null,
      targetTile: null,
    });
    const n = cellAnchorNode(30, 2);
    sendUnit(sim.world, ctxOf(sim), e, n.hx, n.hy, { attackMove: true });
    expect(sim.world.get(e, DeferredOrder)).toMatchObject({
      scripted: true,
      command: { kind: 'attackMoveUnit' },
    });
    for (let t = 0; t <= EAT_TICKS && !sim.world.has(e, PlayerOrder); t++) sim.step();
    expect(sim.world.get(e, PlayerOrder)).toMatchObject({ scripted: true, attackMove: expect.anything() });
  });

  it('a unit a script controls keeps to its walk', () => {
    const sim = freshSim();
    larderAt(sim, 20, 6);
    const e = ownedSettler(sim, 2, 2, WOODCUTTER, { hunger: NEARLY_CRITICAL });
    sim.enqueueSetup(walk(e, 60, 2));
    sim.step();
    setMissionBehaviour(sim.world, e, MISSION_BEHAVIOUR.NOT_CONTROLLABLE, true);
    expect(stepUntil(sim, e, () => standsAt(sim, e, 60, 2))).toBe(false);
    expect(standsAt(sim, e, 60, 2)).toBe(true);
  });
});
