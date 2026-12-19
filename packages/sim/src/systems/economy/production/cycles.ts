import type { Recipe } from '@open-northland/data';
import {
  actionPacePct,
  Building,
  consumeGoods,
  ownerOf,
  Production,
  type ProductionCycle,
  pacedTicks,
  recordBuildingOutput,
  recordGoods,
  STANDARD_RULE_FACTOR,
  Stockpile,
  setStockAmount,
} from '../../../components/index.js';
import { ONE } from '../../../core/fixed.js';
import type { Entity, World } from '../../../ecs/world.js';
import type { SystemContext } from '../../context.js';
import { birthHerdAnimal, herdRoom, speciesHerdOf } from '../../livestock/index.js';
import { workplaceRecipeEnabled } from '../../progression/index.js';
import { livestockTribeOfGood, vehicleHouseOfGood } from '../../readviews/index.js';
import { recipesByProductOf, stockCapacity } from '../../stores/index.js';
import { batchPlays } from '../work-slowdown.js';

/** The herd the original breeds from: exactly two grown animals of the species, no more and no fewer
 *  in the original. A third adult is slaughtered instead. */
export const BREEDING_PAIR = 2;

/**
 * How many more cycles of `recipe`'s product the workplace could start right now, beyond the same-product
 * batches already in flight. Reserving output room at start is the capacity enforcement: a cycle that could
 * not deposit is never started, so the stockpile never overflows. In-flight batches are counted by product
 * key, so an authored multi-output recipe reserves only under its product - a simplification; pipeline
 * recipes are single-output. Does not check `built >= ONE` or worker presence.
 */
export function startableCycleCount(
  world: World,
  ctx: SystemContext,
  building: Entity,
  recipe: Recipe,
): number {
  if (isYardBuilt(ctx, recipe)) return 0;
  if (!workplaceRecipeEnabled(world, ctx, building, recipe)) return 0;
  // Both halves are already >= 0, so the combined count needs no further clamp.
  const cycles = Math.min(
    inputStockForCycles(world, building, recipe),
    outputRoomForCycles(world, ctx, building, recipe),
  );
  if (cycles <= 0) return cycles;
  return Math.min(cycles, breedableCycles(world, ctx, building, recipe));
}

/**
 * How many cycles of `recipe` the herd allows: every one for an ordinary recipe, none unless the farm
 * holds exactly the {@link BREEDING_PAIR} of the species it breeds, and then only as many calves as the
 * whole herd still has room for.
 */
function breedableCycles(world: World, ctx: SystemContext, building: Entity, recipe: Recipe): number {
  const species = recipe.outputs[0]?.goodType;
  if (species === undefined || livestockTribeOfGood(ctx.content, species) === null) {
    return Number.POSITIVE_INFINITY;
  }
  if (speciesHerdOf(world, ctx, building, species).adults !== BREEDING_PAIR) return 0;
  return Math.max(0, herdRoom(world, ctx, building, species));
}

/** A recipe whose product is a vehicle good: the workshop's worker raises a yard site for it instead of
 *  running a cycle (`systems/settlers/drives/economy/vehicle-yard`), so no cycle of it ever starts. */
export function isYardBuilt(ctx: SystemContext, recipe: Recipe): boolean {
  const product = recipe.outputs[0]?.goodType;
  return product !== undefined && vehicleHouseOfGood(ctx.content, product) !== undefined;
}

/** How many cycles of `recipe` the stocked INPUTS cover - the input half of {@link startableCycleCount}. */
function inputStockForCycles(world: World, building: Entity, recipe: Recipe): number {
  const stock = world.get(building, Stockpile).amounts;
  let cycles = Number.POSITIVE_INFINITY;
  const inputs = recipe.inputs;
  for (let i = 0; i < inputs.length; i++) {
    const input = inputs[i];
    if (input === undefined) continue;
    cycles = Math.min(cycles, Math.floor((stock.get(input.goodType) ?? 0) / input.amount));
  }
  return cycles;
}

/**
 * How many more cycles of `recipe`'s product the workplace has shelf room for - the output-capacity half
 * of {@link startableCycleCount}, read without the input-stock and tech gates.
 */
export function outputRoomForCycles(
  world: World,
  ctx: SystemContext,
  building: Entity,
  recipe: Recipe,
): number {
  const stock = world.get(building, Stockpile).amounts;
  const product = recipe.outputs[0]?.goodType;
  const cycles = world.tryGet(building, Production)?.cycles;
  let inFlight = 0;
  if (cycles !== undefined && product !== undefined) {
    for (let i = 0; i < cycles.length; i++) if (cycles[i]?.goodType === product) inFlight++;
  }
  let room = Number.POSITIVE_INFINITY;
  const outputs = recipe.outputs;
  for (let i = 0; i < outputs.length; i++) {
    const output = outputs[i];
    if (output === undefined) continue;
    const have = stock.get(output.goodType) ?? 0;
    const capacity = stockCapacity(world, ctx, building, output.goodType);
    // Every same-product batch already grinding still owes a deposit of `amount`.
    room = Math.min(room, Math.floor((capacity - have) / output.amount) - inFlight);
  }
  return Math.max(0, room);
}

/**
 * The stocked output goods whose full shelves stopped this workplace, one per blocked recipe, or none when
 * it can still start any cycle. Only a unit physically leaving frees a slot, so these are the goods an
 * unblocking haul may carry. Recipe iteration follows the type's fixed content order, so the list is
 * canonical.
 */
export function shelfBlockedOutputs(world: World, ctx: SystemContext, building: Entity): readonly number[] {
  const b = world.tryGet(building, Building);
  if (b === undefined || b.built < ONE) return NO_GOODS;
  const recipes = recipesByProductOf(world, ctx, building);
  if (recipes === undefined) return NO_GOODS;
  const stock = world.get(building, Stockpile).amounts;
  let blocked: number[] | null = null;
  for (const recipe of recipes.values()) {
    if (isYardBuilt(ctx, recipe)) continue; // built on a yard, never shelved
    if (!workplaceRecipeEnabled(world, ctx, building, recipe)) continue; // locked: shipping a unit would not help
    if (inputStockForCycles(world, building, recipe) < 1) continue; // starved: the fetch rung owns this one
    if (outputRoomForCycles(world, ctx, building, recipe) > 0) return NO_GOODS;
    const good = stockedOutput(stock, recipe);
    if (good === null) continue;
    blocked ??= [];
    blocked.push(good);
  }
  return blocked ?? NO_GOODS;
}

const NO_GOODS: readonly number[] = [];

/** The first output of `recipe` the workplace actually holds a unit of - what a haul could carry out. */
function stockedOutput(stock: ReadonlyMap<number, number>, recipe: Recipe): number | null {
  for (const output of recipe.outputs) {
    if ((stock.get(output.goodType) ?? 0) > 0) return output.goodType;
  }
  return null;
}

/** Whether a workplace may begin another cycle of `recipe`'s product now. */
export function canStartCycle(world: World, ctx: SystemContext, building: Entity, recipe: Recipe): boolean {
  return startableCycleCount(world, ctx, building, recipe) > 0;
}

/** Keep a partially stocked input for the next open recipe until its remaining units arrive. */
export function waitingForRecipeInput(
  world: World,
  ctx: SystemContext,
  building: Entity,
  recipe: Recipe,
): boolean {
  const stock = world.get(building, Stockpile).amounts;
  return (
    workplaceRecipeEnabled(world, ctx, building, recipe) &&
    outputRoomForCycles(world, ctx, building, recipe) > 0 &&
    recipe.inputs.some((input) => {
      const have = stock.get(input.goodType) ?? 0;
      return have > 0 && have < input.amount;
    })
  );
}

/** Whether `building`'s stock plus the units `inbound` counts on their way cover one cycle of `recipe`. */
export function cycleCoveredWith(
  world: World,
  building: Entity,
  recipe: Recipe,
  inbound: (goodType: number) => number,
): boolean {
  const stock = world.get(building, Stockpile).amounts;
  return recipe.inputs.every((input) => {
    const have = stock.get(input.goodType) ?? 0;
    return have >= input.amount || have + inbound(input.goodType) >= input.amount;
  });
}

/** Whether any product of `recipes` could start a cycle now (the ProductionSystem's dormancy gate). */
export function anyCycleStartable(
  world: World,
  ctx: SystemContext,
  building: Entity,
  recipes: ReadonlyMap<number, Recipe>,
): boolean {
  for (const recipe of recipes.values()) {
    if (canStartCycle(world, ctx, building, recipe)) return true;
  }
  return false;
}

/** Consume `recipe`'s inputs and append `operator`'s batch, `craftTicks` long at the full pace and run at
 *  the operator's own, played as many times as the work slowdown asks; the caller has verified
 *  {@link canStartCycle}. The ticks are clamped to the `>= 1` {@link ProductionCycle} requires. */
export function beginCycle(
  world: World,
  building: Entity,
  recipe: Recipe,
  goodType: number,
  craftTicks: number,
  operator: Entity | null,
): void {
  consumeGoods(world, building, recipe.inputs);
  const owner = ownerOf(world, building);
  for (const input of recipe.inputs) recordGoods(world, owner, 'goodsConsumed', input.goodType, input.amount);
  const clipTicks = Math.max(1, craftTicks);
  const duration =
    operator === null ? clipTicks : pacedTicks(clipTicks, actionPacePct(world, operator, 'work'));
  const cycle: ProductionCycle = {
    elapsed: 0,
    startedAt: undefined,
    duration,
    goodType,
    operator,
  };
  if (duration !== clipTicks) cycle.clipTicks = clipTicks;
  const plays = batchPlays(world);
  if (plays !== STANDARD_RULE_FACTOR) cycle.plays = plays;
  const prod = world.tryMut(building, Production);
  if (prod === undefined) world.add(building, Production, { cycles: [cycle] });
  else prod.cycles.push(cycle);
}

/** Start one cycle of the first startable product in content order - the unstaffed-by-design path, with
 *  no operator whose rotation could be consulted or whose clip could time the batch. */
export function startFirstStartable(
  world: World,
  ctx: SystemContext,
  building: Entity,
  recipes: ReadonlyMap<number, Recipe>,
): void {
  for (const [good, recipe] of recipes) {
    if (!canStartCycle(world, ctx, building, recipe)) continue;
    beginCycle(world, building, recipe, good, recipe.ticks, null);
    return;
  }
}

/**
 * Deposit a completed cycle's product into the workplace's stockpile and emit `goodProduced` per output.
 * Capacity is not re-checked: the room was reserved at cycle start and production is the only writer of a
 * workplace's own outputs. A recipe removed by a content rebase mid-cycle degrades to one unit of the
 * product.
 */
export function depositCycleOutput(
  world: World,
  ctx: SystemContext,
  building: Entity,
  cycle: ProductionCycle,
  recipes: ReadonlyMap<number, Recipe> | undefined,
): void {
  // A breeding cycle's product is an animal, not a unit on a shelf: it joins the herd, which the species
  // row counts by itself.
  if (livestockTribeOfGood(ctx.content, cycle.goodType) !== null) {
    if (birthHerdAnimal(world, ctx, building, cycle.goodType) !== null) {
      recordGoods(world, ownerOf(world, building), 'goodsProduced', cycle.goodType, 1);
      recordBuildingOutput(world, building, ctx.tick, cycle.goodType, 1);
      ctx.events.emit({ kind: 'goodProduced', building, goodType: cycle.goodType, amount: 1 });
    }
    return;
  }
  const stock = world.get(building, Stockpile).amounts;
  const outputs = recipes?.get(cycle.goodType)?.outputs ?? [{ goodType: cycle.goodType, amount: 1 }];
  const owner = ownerOf(world, building);
  for (const output of outputs) {
    const have = stock.get(output.goodType) ?? 0;
    setStockAmount(world, building, output.goodType, have + output.amount);
    recordGoods(world, owner, 'goodsProduced', output.goodType, output.amount);
    recordBuildingOutput(world, building, ctx.tick, output.goodType, output.amount);
    ctx.events.emit({
      kind: 'goodProduced',
      building,
      goodType: output.goodType,
      amount: output.amount,
    });
  }
}
