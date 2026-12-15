import type { ContentSet } from '@open-northland/data';
import {
  actionPacePct,
  bootsDegreeOfUse,
  Carrying,
  Equipment,
  type EquipmentData,
  FULL_PACE_PCT,
  pacedTicks,
  SettlerNeeds,
} from '../../components/index.js';
import { ONE } from '../../core/fixed.js';
import type { Entity, World } from '../../ecs/world.js';
import type { AgeClass } from '../lifecycle/ageclass.js';
import { needLevel } from '../lifecycle/needs/levels.js';
import { NEED_DRIVE_THRESHOLD } from '../lifecycle/needs/scale.js';
import { cartDragTicks } from '../vehicles/drag.js';
import { haulingCartSpeedLossPercent } from '../vehicles/hauling-cart.js';
import { heldWalkTraits } from './walk-traits.js';

/**
 * How many ticks a human's step from one lattice node to the next takes, the original's per-step move
 * cost. Original behavior: a step starts when the walker leaves a node,
 * reads that node's resistance (its `lmpr` roughness, 1 on a road), and completes after exactly `cost`
 * ticks, where
 *
 *   cost = 2 * roughness + (speed amulet ? 0 : 2) + (shoes ? 0 : 2) + (carrying a good ? 1 : 0)
 *        + (stamina <= 2000 ? 2 : 0)
 *   cost = cost * 2 when the script's slow bit is set, then cost - 2 when its fast bit is set
 *   cost = max(3, cost)
 *
 * Before script flags: double for a baby or add two for a child,
 * then add floor(combined equipment weight / 2), except for heroes. The original applies
 * them in that order. Our rule: the walker's own pace scales the cost last, ahead of the floor, so no pace
 * walks faster than the original's fastest step and a slow one has no ceiling.
 * Turning is paced separately; navigation still chooses this sim's routes, not the original's paths.
 */
export function walkStepTicks(roughness: number, m: WalkStepModifiers): number {
  let cost =
    ROUGHNESS_TICKS_PER_LEVEL * roughness +
    BASE_STEP_TICKS -
    m.stepTicksSaved +
    (m.shoes ? 0 : BAREFOOT_STEP_TICKS) +
    (m.carrying ? CARRYING_STEP_TICKS : 0) +
    (m.tired ? TIRED_STEP_TICKS : 0);
  if (m.age === 'baby') cost *= 2;
  else if (m.age === 'child') cost += 2;
  cost += Math.floor(m.equipmentWeight / EQUIPMENT_WEIGHT_PER_STEP_TICK);
  if (m.walksSlowly) cost *= SCRIPT_SLOW_FACTOR;
  if (m.walksFast) cost -= SCRIPT_FAST_TICKS;
  cost += cartDragTicks(cost, m.cartSpeedLossPercent);
  cost = pacedTicks(cost, m.pacePct);
  return cost < MIN_STEP_TICKS ? MIN_STEP_TICKS : cost;
}

/** The per-step state {@link walkStepTicks} paces by, read once when the step starts. */
export interface WalkStepModifiers {
  /** A live (unspent) pair of boots in the boots slot. */
  readonly shoes: boolean;
  /** Ticks carried items take off the base step: the speed amulet's 2. */
  readonly stepTicksSaved: number;
  /** Hauling a good. */
  readonly carrying: boolean;
  /** The drag of the laden hauling cart in hand, in percent of the step (`haulingCartSpeedLossPercent`);
   *  zero on foot. */
  readonly cartSpeedLossPercent: number;
  /** Fatigue at or past the drive level, the stamina the original tests against 2000. */
  readonly tired: boolean;
  readonly walksSlowly: boolean;
  readonly walksFast: boolean;
  readonly age: AgeClass;
  /** Combined weapon/armor weight; zero for a hero. */
  readonly equipmentWeight: number;
  /** The walker's own walking pace in percent (`ActionPace`). */
  readonly pacePct: number;
}

const ROUGHNESS_TICKS_PER_LEVEL = 2;
const BASE_STEP_TICKS = 2;
/** Ticks of the reference human step: a rested, barefoot, unladen walker crossing land (roughness 2),
 *  one half-column. */
export const REFERENCE_STEP_TICKS = 8;
const BAREFOOT_STEP_TICKS = 2;
const CARRYING_STEP_TICKS = 1;
const TIRED_STEP_TICKS = 2;
const SCRIPT_SLOW_FACTOR = 2;
const SCRIPT_FAST_TICKS = 2;
/** The combined equipment weight that adds one tick to a step, rounded down. */
export const EQUIPMENT_WEIGHT_PER_STEP_TICK = 2;
/** The original's floor on any step cost. */
export const MIN_STEP_TICKS = 3;

/** The highest roughness the owned corpus writes (`lmpr` snow). */
export const ROUGHNESS_MAX_ON_MAPS = 5;

/** The longest step an ordinary human takes: barefoot, laden, due for sleep, script-slowed, off snow.
 *  A hauling cart's drag lies outside it; obstruction scales by the captured leg cost anyway. */
export const MAX_STEP_TICKS = walkStepTicks(ROUGHNESS_MAX_ON_MAPS, {
  shoes: false,
  stepTicksSaved: 0,
  carrying: true,
  cartSpeedLossPercent: 0,
  tired: true,
  walksSlowly: true,
  walksFast: false,
  age: 'adult',
  equipmentWeight: 0,
  pacePct: FULL_PACE_PCT,
});

/** The modifiers of an ordinary walker with nothing on: the one every test map's default step reads. */
export const UNMODIFIED_STEP: WalkStepModifiers = {
  shoes: false,
  stepTicksSaved: 0,
  carrying: false,
  cartSpeedLossPercent: 0,
  tired: false,
  walksSlowly: false,
  walksFast: false,
  age: 'adult',
  equipmentWeight: 0,
  pacePct: FULL_PACE_PCT,
};

/** Whether `e` wears a live pair of boots: a boots slot holding a good not yet worn to ONE. The original
 *  checks the same two facts, a shoe type set and a condition above zero. */
export function hasLiveBoots(
  world: World,
  e: Entity,
  equipment: Readonly<EquipmentData> | undefined = world.tryGet(e, Equipment),
): boolean {
  const degreeOfUse = bootsDegreeOfUse(world, e, equipment);
  return degreeOfUse !== null && degreeOfUse < ONE;
}

/** Whether `e` hauls a good: in the original, a carried good type is set. */
export function isCarryingGood(world: World, e: Entity): boolean {
  return world.has(e, Carrying);
}

/** {@link WalkStepModifiers} a reader fills in place. */
export type WalkStepModifiersScratch = { -readonly [K in keyof WalkStepModifiers]: WalkStepModifiers[K] };

export function emptyWalkStepModifiers(): WalkStepModifiersScratch {
  return { ...UNMODIFIED_STEP };
}

/** Read `e`'s step modifiers for the step about to start into `out`, a scratch a hot caller reuses. */
export function walkStepModifiersOf(
  world: World,
  e: Entity,
  content: ContentSet,
  tick: number,
  out: WalkStepModifiersScratch = emptyWalkStepModifiers(),
): WalkStepModifiers {
  heldWalkTraits(world, content, e, out);
  const needs = world.tryGet(e, SettlerNeeds);
  const equipment = world.tryGet(e, Equipment);
  out.shoes = equipment?.boots != null && hasLiveBoots(world, e, equipment);
  out.carrying = isCarryingGood(world, e);
  out.cartSpeedLossPercent = haulingCartSpeedLossPercent(world, content, e);
  out.tired = needs !== undefined && needLevel(needs, 'fatigue', tick) >= NEED_DRIVE_THRESHOLD;
  out.pacePct = actionPacePct(world, e, 'walk');
  return out;
}
