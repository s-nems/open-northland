import type { Recipe } from '@open-northland/data';
import {
  Building,
  GraduateWait,
  JobAssignment,
  ProductionCounters,
  productionCountOf,
  Settler,
  writeProductionCount,
  writeProductionGoods,
} from '../../../components/index.js';
import { buildingChainBaseOf, contentIndex } from '../../../core/content-index.js';
import type { Entity, World } from '../../../ecs/world.js';
import type { SystemContext } from '../../context.js';
import { isWorkplaceOperator } from '../../stores/operators.js';
import { releaseHaulingCart } from '../../vehicles/hauling-cart.js';
import { removeWorkFlag, syncWorkFlagToJob } from '../work-flag.js';

/** How a binding was made: the goods a graduate was taught ({@link startOnProducts}), and the post `e`
 *  moves straight from, if any. */
export interface EmploymentOrigin {
  readonly preferred?: readonly number[];
  readonly from?: Entity | undefined;
}

/**
 * Bind `e` to `workplace` and retire what the previous employment owned: a collector bound to a building
 * banks into its stock instead of a flag yard, and production counters set at another post would
 * mis-steer this one, which offers a different product and store set. A craft operator starts on the
 * workplace's first product, or on the `preferred` goods it makes ({@link startOnProducts}). Owner rule:
 * a move straight `from` a workplace of the same upgrade chain keeps the counters
 * ({@link carryProductionChoices}).
 */
export function bindEmployment(
  world: World,
  ctx: SystemContext,
  e: Entity,
  workplace: Entity,
  origin: EmploymentOrigin = {},
): void {
  const { preferred = [], from } = origin;
  world.add(e, JobAssignment, { workplace });
  world.remove(e, GraduateWait); // a posted graduate stops waiting by its school
  removeWorkFlag(world, e);
  if (from !== undefined && carryProductionChoices(world, ctx, e, from, workplace)) return;
  world.remove(e, ProductionCounters);
  startOnProducts(world, ctx, e, workplace, preferred);
}

/**
 * Keep `e`'s counters across a move from `from` to `to` when both lie on one upgrade chain, as an upgrade
 * keeps them: a product `to` adds starts stopped and a product it lacks drops out, and the craft
 * rotation restarts. Returns false, leaving the counters for a fresh start, when the workplaces differ
 * in kind or none of the kept products is live at `to`. A gatherer's counters are by trade and carry as
 * they are.
 */
function carryProductionChoices(
  world: World,
  ctx: SystemContext,
  e: Entity,
  from: Entity,
  to: Entity,
): boolean {
  const index = contentIndex(ctx.content);
  const fromType = world.tryGet(from, Building)?.buildingType;
  const toType = world.tryGet(to, Building)?.buildingType;
  if (fromType === undefined || toType === undefined) return false;
  if (buildingChainBaseOf(index, fromType) !== buildingChainBaseOf(index, toType)) return false;
  const jobType = world.get(e, Settler).jobType;
  if (jobType === null) return false;
  const newProducts = operatorProducts(world, ctx, to, jobType);
  if (newProducts === undefined) return true;
  const oldProducts = operatorProducts(world, ctx, from, jobType);
  const selection = world.tryGet(e, ProductionCounters);
  const counts = [...newProducts.keys()].map(
    (good) => [good, oldProducts?.has(good) === true ? productionCountOf(selection, good) : 0] as const,
  );
  if (!counts.some(([, count]) => count > 0)) return false;
  world.remove(e, ProductionCounters);
  for (const [good, count] of counts) writeProductionCount(world, e, good, count);
  return true;
}

/** The product a fresh hire starts on in place of its workplace's first one, by stable content ids
 *  (authored). Owner rule: a breeder starts on cattle where the original starts it on sheep. */
const FRESH_HIRE_PRODUCT_BY_BUILDING_ID: Readonly<Record<string, string>> = {
  work_animal_farm: 'cattle',
};

/**
 * Original behavior: a fresh hire makes its workplace's first product, unlimited, and every other one is
 * stopped at `0`. The explicit stops keep a product the operator earns later stopped until the player
 * picks it; an upgrade stops the products it adds the same way. Authored: the `preferred` goods the
 * workplace makes, when there are any, take the first product's place, and otherwise the workplace's
 * {@link FRESH_HIRE_PRODUCT_BY_BUILDING_ID} row does.
 */
function startOnProducts(
  world: World,
  ctx: SystemContext,
  e: Entity,
  workplace: Entity,
  preferred: readonly number[],
): void {
  const jobType = world.get(e, Settler).jobType;
  if (jobType === null) return;
  const products = operatorProducts(world, ctx, workplace, jobType);
  if (products === undefined || products.size < 2) return;
  const chosen = preferred.filter((good) => products.has(good));
  const opening = defaultProduct(world, ctx, workplace, products);
  if (chosen.length === 0 && opening !== undefined) chosen.push(opening);
  if (chosen.length > 0) writeProductionGoods(world, e, products.keys(), new Set(chosen));
}

/** The product a fresh hire at `workplace` starts on: its authored row when the workplace makes that
 *  good, else the first of `products`. */
function defaultProduct(
  world: World,
  ctx: SystemContext,
  workplace: Entity,
  products: ReadonlyMap<number, Recipe>,
): number | undefined {
  const index = contentIndex(ctx.content);
  const buildingType = world.tryGet(workplace, Building)?.buildingType;
  const buildingId = buildingType === undefined ? undefined : index.buildings.get(buildingType)?.id;
  const slug = buildingId === undefined ? undefined : FRESH_HIRE_PRODUCT_BY_BUILDING_ID[buildingId];
  const authored = slug === undefined ? undefined : index.goodTypeBySlug.get(slug);
  if (authored !== undefined && products.has(authored)) return authored;
  const [first] = products.keys();
  return first;
}

/** The per-product recipes a `jobType` operator crafts at `workplace`; undefined when it operates none. */
function operatorProducts(
  world: World,
  ctx: SystemContext,
  workplace: Entity,
  jobType: number,
): ReadonlyMap<number, Recipe> | undefined {
  const buildingType = world.tryGet(workplace, Building)?.buildingType;
  if (buildingType === undefined || !isWorkplaceOperator(world, ctx, workplace, jobType)) return undefined;
  return contentIndex(ctx.content).recipeByProductByBuilding.get(buildingType);
}

/** Whether a `jobType` operator at `workplace` crafts any of `goods`. */
export function craftsAnyAt(
  world: World,
  ctx: SystemContext,
  workplace: Entity,
  jobType: number,
  goods: readonly number[],
): boolean {
  const products = operatorProducts(world, ctx, workplace, jobType);
  return products !== undefined && goods.some((good) => products.has(good));
}

/**
 * Unbind `e` from its workplace and give back what the post had taken over: a gathering trade gets its
 * own flag again, the one its post took or else a yard at its feet, and the counters die with the
 * employment they were set under. The exact inverse of {@link bindEmployment}, so the player's release
 * order and a razed workplace leave a settler in one state.
 *
 * The counters go with this binding, so a later post never inherits them.
 */
export function releaseEmployment(world: World, ctx: SystemContext, e: Entity): void {
  releaseHaulingCart(world, ctx, e); // the post's cart stays behind with it
  world.remove(e, JobAssignment);
  const jobType = world.tryGet(e, Settler)?.jobType;
  if (jobType != null) syncWorkFlagToJob(world, ctx, e, jobType);
  world.remove(e, ProductionCounters);
}

/**
 * Release every settler bound to `building` before it is destroyed, so no {@link JobAssignment} dangles on
 * a dead entity. The released settler keeps its trade and loses only the post: employment is directed, so a
 * trade taken away here is one nothing gives back.
 *
 * Matches are collected before mutating because `world.remove` deletes from the `JobAssignment` store that
 * `world.query` may be iterating.
 */
export function unbindWorkersOf(world: World, ctx: SystemContext, building: Entity): void {
  const bound: Entity[] = [];
  for (const e of world.query(Settler, JobAssignment)) {
    if (world.get(e, JobAssignment).workplace === building) bound.push(e);
  }
  for (const e of bound) releaseEmployment(world, ctx, e);
}
