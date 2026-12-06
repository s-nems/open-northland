import {
  BUILDING_KIND,
  type ContentSet,
  type GoodQuantity,
  type Recipe,
  weaponClassOf,
} from '@open-northland/data';
import { Building, UnderConstruction, Upgrading } from '../../components/index.js';
import { isCarrierJobId } from '../../core/content-index/jobs.js';
import { contentIndex, type WorkerPost } from '../../core/content-index.js';
import { ONE } from '../../core/fixed.js';
import type { Entity, World } from '../../ecs/world.js';
import type { ContentContext, SystemContext } from '../context.js';
import { isTempleFuel } from '../readviews/buildings.js';
import { exportedGoodForm, isFoodKeptAtHome } from '../readviews/food.js';
import { livestockTribeOfGood } from '../readviews/tribes/livestock.js';
import { recipeTablesOf } from './recipe-cost.js';

// What a building type declares: its products, job slots, and stored goods. Which slots run the craft
// and who fills them is ./operators.ts.

/**
 * The union of a building type's per-product recipes at the match's production cost: inputs summed, one
 * output line per product. An operator fetches against its own rotation's narrower `operatorRecipes`
 * instead.
 */
export function mergedRecipeOf(world: World, ctx: ContentContext, building: Entity): Recipe | undefined {
  const b = world.tryGet(building, Building);
  if (b === undefined) return undefined;
  return recipeTablesOf(world, ctx.content).mergedRecipeByBuilding.get(b.buildingType);
}

/**
 * Whether a fetch may lift `goodType` out of `store`: a workshop's stock of a good its own recipe
 * consumes is the reserve it needs to run, so nobody else may take it, and a house keeps some stock for
 * itself ({@link keepsOwnStock}). Authored rule, keyed on recipe inputs, so a slot no recipe consumes
 * stays strippable.
 */
export function mayFetchGoodFrom(
  world: World,
  ctx: ContentContext,
  store: Entity,
  goodType: number,
): boolean {
  return (
    !recipeConsumes(mergedRecipeOf(world, ctx, store)?.inputs, goodType) &&
    !keepsOwnStock(world, ctx, store, goodType)
  );
}

/** Whether `house` keeps its stock of `goodType` for itself: a home's food ({@link isFoodKeptAtHome}) and
 *  a temple's fuel ({@link isTempleFuel}). */
export function keepsOwnStock(world: World, ctx: ContentContext, house: Entity, goodType: number): boolean {
  return isFoodKeptAtHome(world, ctx, house, goodType) || isTempleFuel(world, ctx, house, goodType);
}

/** {@link mayFetchGoodFrom}'s test with the recipe already in hand; undefined inputs mean no recipe. */
export function recipeConsumes(inputs: readonly GoodQuantity[] | undefined, goodType: number): boolean {
  if (inputs === undefined) return false;
  for (const input of inputs) {
    if (input.goodType === goodType) return true;
  }
  return false;
}

/**
 * A building's per-product recipe table keyed by product good type, at the match's production cost.
 * Iteration follows the type's `recipes` content order, so map order is deterministic.
 */
export function recipesByProductOf(
  world: World,
  ctx: SystemContext,
  building: Entity,
): ReadonlyMap<number, Recipe> | undefined {
  const b = world.tryGet(building, Building);
  if (b === undefined) return undefined;
  return recipeTablesOf(world, ctx.content).recipeByProductByBuilding.get(b.buildingType);
}

/**
 * The goods a building's type produces (`logicproduction`), empty for a passive store. The asset pipeline
 * synthesizes a recipe for every producing building (`fillBuildingRecipes`), so a field producer must be
 * keyed on the good's `farming` block (`farmWorkGood`), never on recipe absence.
 */
export function buildingProduces(world: World, ctx: ContentContext, building: Entity): readonly number[] {
  const b = world.tryGet(building, Building);
  if (b === undefined) return EMPTY_PRODUCES;
  return contentIndex(ctx.content).buildings.get(b.buildingType)?.produces ?? EMPTY_PRODUCES;
}

const EMPTY_PRODUCES: readonly number[] = [];

/**
 * Whether `building` turns `goodType` out rather than keeping it: a good its type either produces
 * (`logicproduction`) or makes by a recipe. The `produces` half is wider than the recipes on purpose -
 * the animal farm's wool, leather and meat come off the breeder's slaughter clip, not from a recipe of
 * its own - and the recipe half covers a synthetic catalog that declares recipes alone. A species good
 * is neither: its row counts the animals grazing outside, so nobody may carry one off a shelf.
 */
export function isWorkplaceOutput(
  world: World,
  ctx: SystemContext,
  building: Entity,
  goodType: number,
): boolean {
  if (livestockTribeOfGood(ctx.content, goodType) !== null) return false;
  if (buildingProduces(world, ctx, building).includes(goodType)) return true;
  return mergedRecipeOf(world, ctx, building)?.outputs.some((o) => o.goodType === goodType) === true;
}

/** Whether a building type is a storehouse or the headquarters, the houses a storage minimum binds. */
export function isStorehouseType(content: ContentSet, buildingType: number): boolean {
  return contentIndex(content).buildings.get(buildingType)?.kind === BUILDING_KIND.storage;
}

/** Whether a building type takes general deliveries into store: it runs no recipe and fills no stock of
 *  its own. Homes, farms and towers pass too; {@link isStorehouseType} names the storehouses alone. */
export function isStorageBuildingType(content: ContentSet, buildingType: number): boolean {
  const index = contentIndex(content);
  return (
    !index.mergedRecipeByBuilding.has(buildingType) &&
    index.buildings.get(buildingType)?.refillsOwnStock !== true
  );
}

/** Whether a building type may mark goods as priority: a store that takes general deliveries and posts
 *  porters to fetch them (storehouses, the headquarters, the barracks, towers). */
export function keepsStorePriority(content: ContentSet, buildingType: number): boolean {
  const index = contentIndex(content);
  const row = index.buildings.get(buildingType);
  return row !== undefined && buildingRowKeepsPriority(row, (jobType) => index.jobs.get(jobType));
}

/** {@link keepsStorePriority} on a content row, for a reader holding the rows rather than the set. */
export function buildingRowKeepsPriority(
  row: Pick<ContentSet['buildings'][number], 'recipes' | 'refillsOwnStock' | 'workers'>,
  jobOf: (jobType: number) => { readonly id: string } | undefined,
): boolean {
  if (row.recipes.length > 0 || row.refillsOwnStock === true) return false;
  return row.workers.some((slot) => {
    const job = jobOf(slot.jobType);
    return job !== undefined && isCarrierJobId(job.id);
  });
}

/** Whether `building` tops its own produced goods up with no worker: the well and the hive. It carries no
 *  recipe, yet its stock is output, not a passive store's reserve. */
export function refillsOwnStock(world: World, ctx: ContentContext, building: Entity): boolean {
  const b = world.tryGet(building, Building);
  return b !== undefined && contentIndex(ctx.content).buildings.get(b.buildingType)?.refillsOwnStock === true;
}

/** The goods a finished self-filling house tops up: none for any other building, nor for one still going
 *  up or upgrading, which does not refill. */
export function refillingGoodsOf(world: World, ctx: ContentContext, building: Entity): readonly number[] {
  const b = world.tryGet(building, Building);
  if (b === undefined || b.built < ONE || !refillsOwnStock(world, ctx, building)) return EMPTY_PRODUCES;
  if (world.has(building, UnderConstruction) || world.has(building, Upgrading)) return EMPTY_PRODUCES;
  return buildingProduces(world, ctx, building);
}

/** The job types a building type's worker posts take (`logicworker <job> <count>`, a soldier class's as
 *  the soldier's). */
export function buildingWorkerJobs(world: World, ctx: ContentContext, building: Entity): ReadonlySet<number> {
  const typeId = knownBuildingTypeId(world, ctx, building);
  if (typeId === undefined) return EMPTY_JOBS;
  return contentIndex(ctx.content).workerJobsByBuilding.get(typeId) ?? EMPTY_JOBS;
}

/** A building type's worker posts ({@link WorkerPost}), in slot order. */
export function workerPostsOf(content: ContentSet, buildingType: number): readonly WorkerPost[] {
  return contentIndex(content).workerPostsByBuilding.get(buildingType) ?? EMPTY_POSTS;
}

/** Whether a man of trade `jobType`, played as `armedClass` (undefined for none), takes `post`: a class's
 *  post only a man of that class, whichever good of the class he holds, and any other post a man of
 *  none. */
export function takesPost(
  content: ContentSet,
  post: WorkerPost,
  jobType: number | null,
  armedClass: number | undefined,
): boolean {
  if (post.jobType !== jobType) return false;
  if (post.weaponGood === undefined) return armedClass === undefined;
  return armedClass !== undefined && weaponClassOf(content, post.jobType, post.weaponGood) === armedClass;
}

const EMPTY_POSTS: readonly WorkerPost[] = [];

function knownBuildingTypeId(world: World, ctx: ContentContext, building: Entity): number | undefined {
  const b = world.tryGet(building, Building);
  if (b === undefined) return undefined;
  return contentIndex(ctx.content).buildings.get(b.buildingType)?.typeId;
}

const EMPTY_JOBS: ReadonlySet<number> = new Set<number>();

/** The good types a building type's `stock` slots hold; undefined when it declares none. */
export function workplaceStoredGoods(
  world: World,
  ctx: SystemContext,
  building: Entity,
): ReadonlySet<number> | undefined {
  const b = world.tryGet(building, Building);
  if (b === undefined) return undefined;
  return contentIndex(ctx.content).storedGoodsByBuilding.get(b.buildingType);
}

/**
 * Whether a workplace whose {@link workplaceStoredGoods} are `stored` counts `goodType` as one of its
 * wares, including a dish banked in its edible form. Type-level on purpose: employment does not wait for
 * `built`, so a gatherer posted to a half-raised warehouse answers for the store it will be.
 */
export function workplaceStocksGood(
  ctx: SystemContext,
  stored: ReadonlySet<number>,
  goodType: number,
): boolean {
  return stored.has(goodType) || stored.has(exportedGoodForm(ctx, goodType));
}

/**
 * Whether a job is the transport trade, the original's carrier (`logicworker 24`), which ferries goods but
 * never operates a craft. Approximation: the readable rule files carry no transport flag, so this keys on
 * the content job's stable `'carrier'` id slug.
 */
export function isCarrierJob(ctx: ContentContext, jobType: number): boolean {
  const job = contentIndex(ctx.content).jobs.get(jobType);
  return job !== undefined && isCarrierJobId(job.id);
}
