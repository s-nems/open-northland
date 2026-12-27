import { BUILDING_KIND } from '@open-northland/data';
import {
  Building,
  buildingCostFactor,
  consumeGoods,
  GateControl,
  type GoodsLine,
  Health,
  markBuildingFinished,
  markBuildingUpgraded,
  OwnPool,
  ownerOf,
  Palisade,
  PalisadeBlocking,
  Position,
  RoadSite,
  recordGoods,
  recordLedgerCount,
  Settler,
  STANDARD_RULE_FACTOR,
  Stockpile,
  setStockAmount,
  stockpileEntries,
  UnderConstruction,
  Upgrading,
  WallFoundation,
  writeProductionCount,
} from '../../components/index.js';
import { upgradedLook } from '../../core/content-index/looks.js';
import { buildingLevelOf, contentIndex } from '../../core/content-index.js';
import { type Fixed, fx, ONE, ULP } from '../../core/fixed.js';
import type { DeepReadonly, Entity, World } from '../../ecs/world.js';
import { nodeOfPosition } from '../../nav/halfcell.js';
import type { System, SystemContext } from '../context.js';
import { toolWorkFactorPct } from '../equipment/index.js';
import { interactionNodeId } from '../footprint/interaction.js';
import { ruledBuildingPool } from '../match/strength-rules.js';
import { evictSettlersFromFootprint } from '../movement/evict.js';
import { EnemyProximity } from '../palisades/enemy-near.js';
import { settleClosedWall, travellerOnClosing } from '../palisades/index.js';
import { buildStepsPerSwing, jobExperiencePercent } from '../progression/index.js';
import { houseHitpointsOf, houseLookOf, houseNationOf, templeFuelSlotOf } from '../readviews/index.js';
import { cancelRoadSitesUnder, finishRoadSite } from '../roads/sites.js';
import { retargetHomeErrands } from '../settlers/drives/home-upgrade.js';
import { assignedWorkers } from '../stores/assigned-workers.js';
import {
  constructionBillOf,
  constructionMaterialsPresent,
  constructionTotalUnits,
  deliveredConstructionFraction,
  isWorkplaceOperator,
  markFinishedBarracksCoin,
} from '../stores/index.js';
import { createVehicle } from '../vehicles/create.js';
import { evictVehiclesFromFootprint } from '../vehicles/evict.js';
import { awakeSitesOf } from './awake-sites.js';
import { destroyBerryBushesInReserved } from './berries.js';
import { evictCarcassesFromFootprint } from './carcasses.js';
import { retireCompletedSiteErrands, siteCrew } from './completed-site-errands.js';
import { destroyFieldsUnderBuilding } from './fields.js';
import { evictLooseGoodsFromFootprint } from './goods-evict.js';
import { scatterSpilledStock, spilledStockOf } from './goods-spill.js';
import { destroyInertDecorInReserved } from './inert-decor.js';
import { unbindWorkersOf } from './jobs/index.js';
import { clearRepairedDamage } from './repair.js';
import { dropLapsedClaim, holdsSiteClaim, isSoloSite } from './site-claim.js';
import { destroySaplingsInReserved } from './tree-growth.js';
import { clearUpgradeGround } from './upgrade-ground.js';

/**
 * Raise placed foundations into finished buildings: a site finishes once builder labor and the delivered
 * material are both complete.
 *
 * Source basis: the level chain (`upgradeTarget`, the record's `LogicType` table) and the per-building max
 * HP (`logichitpoints`) are extracted. Consuming the cost at completion and a directly-placed higher tier
 * paying its whole cumulative chain bill are approximations. No construction-HP rule is readable
 * (`atomicanimations.ini`'s build atomic carries no CHANGE_HITPOINTS event), so the built-proportional
 * ceiling and the pool a finish opens with are approximations around one observed fact: a fresh foundation
 * falls to a single blow.
 */
export const constructionSystem: System = (world, ctx) => {
  // A finished vehicle site is destroyed, so launches wait for the walk to end.
  const launches: Entity[] = [];
  // Awake sites only, in ascending id: the pass scales with what is being worked, and two sites finishing
  // on one tick settle their plots in a canonical order.
  const awake = awakeSitesOf(world, ctx);
  const sites = awake.take(ctx);
  const enemies = ctx.terrain === undefined ? null : new EnemyProximity(world, ctx, ctx.terrain);
  for (let i = 0; i < sites.length; i++) {
    const e = sites[i] as Entity;
    advanceSite(world, ctx, e, launches, enemies);
    awake.settle(e);
  }
  for (const site of launches) launchVehicle(world, ctx, site);
};

function advanceSite(
  world: World,
  ctx: SystemContext,
  e: Entity,
  launches: Entity[],
  enemies: EnemyProximity | null,
): void {
  if (!world.has(e, UnderConstruction) || !world.has(e, Stockpile)) return;
  const wall = world.tryGet(e, Palisade);
  if (isSoloSite(world, e)) dropLapsedClaim(world, e);
  // A site drained to 0 HP earlier this tick is rubble awaiting the cleanupSystem; raising it here
  // would resurrect it swing after swing.
  const health = world.tryGet(e, Health);
  if (health !== undefined && health.hitpoints <= 0) return;
  const building = world.tryGet(e, Building);
  if (building !== undefined) {
    // A type missing from content has an empty bill and a zero labor total, which would read as
    // complete and finish the site for free.
    if (!contentIndex(ctx.content).buildings.has(building.buildingType)) return;
    if (advanceBuildingSite(world, ctx, e, building, constructionBillOf(world, ctx, e)) === 'launch') {
      launches.push(e);
    }
  } else if (wall !== undefined) {
    advanceWallSite(world, ctx, e, wall, constructionBillOf(world, ctx, e), enemies);
  } else if (world.has(e, RoadSite)) {
    advanceRoadSite(world, ctx, e);
  }
}

type BuildingState = NonNullable<(typeof Building)['__value']>;
type PalisadeState = NonNullable<(typeof Palisade)['__value']>;

/** Advance one building site this tick. `cost` is the site's bill, spent into the structure on
 *  completion. A completed vehicle site answers `launch` for the caller to turn into its vehicle. */
function advanceBuildingSite(
  world: World,
  ctx: SystemContext,
  e: Entity,
  building: DeepReadonly<BuildingState>,
  cost: ReadonlyArray<{ goodType: number; amount: number }>,
): 'launch' | undefined {
  const labor = world.get(e, UnderConstruction).labor;
  // A free (empty-cost) type has nothing to install, so its labor requirement is waived.
  const laborComplete = constructionTotalUnits(world, ctx, e) === 0 || labor >= ONE;
  if (laborComplete && constructionMaterialsPresent(world, ctx, e)) {
    consumeMaterials(world, e, spentBill(ctx, building.buildingType, cost));
    const type = contentIndex(ctx.content).buildings.get(building.buildingType);
    if (type?.kind === BUILDING_KIND.vehicle && type.vehicleType !== undefined) return 'launch';
    finishBuilding(world, ctx, e, building);
    return;
  }
  const before = building.built;
  const next = builtProgress(world, ctx, e, labor);
  if (next === before) return; // mut only on a real move, or every idle site would churn version keys
  world.mut(e, Building).built = next;
  // An upgrade site keeps the standing building's Health; ramping by `built` would drop a whole house to
  // 1 HP (approximation - the original's upgrade HP behavior is unobserved).
  if (!world.has(e, Upgrading)) rampHealth(world, e, before, next);
}

/** Advance one wall site this tick. A hammered segment stands once no traveller is on its walk cells; whoever
 *  idles there is pushed off as it rises. A wall foundation also waits until no enemy of its owner is near. */
function advanceWallSite(
  world: World,
  ctx: SystemContext,
  e: Entity,
  wall: DeepReadonly<PalisadeState>,
  cost: ReadonlyArray<{ goodType: number; amount: number }>,
  enemies: EnemyProximity | null,
): void {
  const labor = world.get(e, UnderConstruction).labor;
  if (labor >= ONE && constructionMaterialsPresent(world, ctx, e)) {
    if (ctx.terrain !== undefined && travellerOnClosing(world, ctx.terrain, e)) return;
    if (world.has(e, WallFoundation)) {
      const owner = ownerOf(world, e);
      if (owner !== undefined && enemies?.nearAnchored(owner, e) === true) return;
    }
    consumeMaterials(world, e, cost);
    finishWall(world, ctx, e);
    return;
  }
  const before = wall.built;
  const next = builtProgress(world, ctx, e, labor);
  if (next === before) return;
  world.mut(e, Palisade).built = next;
  rampHealth(world, e, before, next);
}

/** Lay a road site once its one strike and its stone are in. */
function advanceRoadSite(world: World, ctx: SystemContext, e: Entity): void {
  if (world.get(e, UnderConstruction).labor < ONE || !constructionMaterialsPresent(world, ctx, e)) return;
  consumeMaterials(world, e, constructionBillOf(world, ctx, e));
  retireCompletedSiteErrands(world, ctx, e);
  finishRoadSite(world, ctx, e);
}

/** A site's `built` fraction: its labor, capped by the delivered material. */
function builtProgress(world: World, ctx: SystemContext, e: Entity, labor: Fixed): Fixed {
  const delivered = deliveredConstructionFraction(world, ctx, e);
  return labor < delivered ? labor : delivered;
}

/** Raise a wall site: it starts blocking and settles the ground it closes. A stone wall gate opens for
 *  its own side by itself from the start (owner ruling). */
function finishWall(world: World, ctx: SystemContext, e: Entity): void {
  retireCompletedSiteErrands(world, ctx, e);
  const wall = world.mut(e, Palisade);
  wall.built = ONE;
  wall.reservation = null;
  if (wall.piece === true && wall.gate !== null && !world.has(e, GateControl)) {
    world.add(e, GateControl, { mode: 'automatic' });
  }
  world.remove(e, UnderConstruction);
  if (world.has(e, WallFoundation)) world.remove(e, WallFoundation);
  world.add(e, PalisadeBlocking, {});
  if (ctx.terrain !== undefined) settleClosedWall(world, ctx, ctx.terrain, e);
  fillHealth(world, e);
}

/**
 * Flip one building site to finished. An upgrade site additionally adopts the target tier and merges
 * its stashed pre-upgrade inventory back into the stockpile, so the build hold's surplus and the old
 * inventory coexist rather than replace one another.
 */
function finishBuilding(
  world: World,
  ctx: SystemContext,
  e: Entity,
  building: DeepReadonly<BuildingState>,
): void {
  retireCompletedSiteErrands(world, ctx, e);
  const upgrading = world.tryGet(e, Upgrading);
  const previousDoor =
    upgrading !== undefined && ctx.terrain !== undefined
      ? interactionNodeId(world, ctx, ctx.terrain, e)
      : null;
  let adoptedTier = false;
  if (upgrading !== undefined) {
    const index = contentIndex(ctx.content);
    const target = index.buildings.get(upgrading.target);
    const look = houseLookOf(ctx.content, building);
    const raisedLook =
      target === undefined || look === undefined ? undefined : upgradedLook(index.looks, look, target.typeId);
    // Malformed content only (the upgrade command refuses a tier with no look): the site then finishes as
    // its old tier, reported as a plain finish.
    if (target !== undefined && raisedLook !== undefined) {
      adoptedTier = true;
      preserveProductionChoices(world, ctx, e, building.buildingType, target.typeId);
      // The type swap changes every buildingType-derived answer, so it goes through the mut seam and
      // version-keyed caches re-scan.
      const raised = buildingLevelOf(index, target.typeId) - buildingLevelOf(index, building.buildingType);
      // The upgrade ground is cleared for the body the house takes, so the type and look swap first.
      const b = world.mut(e, Building);
      b.buildingType = target.typeId;
      b.look = raisedLook.id;
      b.level += raised;
      clearUpgradeGround(world, ctx, e, target.typeId);
      // The new tier's pool replaces any the map gave the house.
      world.remove(e, OwnPool);
      const health = world.tryMut(e, Health);
      const max = ruledBuildingPool(world, houseHitpointsOf(ctx.content, b));
      if (health !== undefined && max !== undefined) health.max = max;
    }
    // Canonical good order, so the merge cannot depend on the stashed map's insertion order.
    const amounts = world.get(e, Stockpile).amounts;
    for (const [goodType, amount] of stockpileEntries({ amounts: upgrading.savedStock })) {
      setStockAmount(world, e, goodType, (amounts.get(goodType) ?? 0) + amount);
    }
    world.remove(e, Upgrading);
  }
  world.mut(e, Building).built = ONE;
  world.remove(e, UnderConstruction);
  if (upgrading === undefined) {
    markBuildingFinished(world, e, ctx.tick);
    recordLedgerCount(world, ownerOf(world, e), 'buildingsFinished');
  } else {
    markBuildingUpgraded(world, e, ctx.tick);
  }
  fillHealth(world, e);
  if (adoptedTier) retargetHomeErrands(world, ctx, e, previousDoor);
  settleFootprint(world, ctx, e);
  markFinishedBarracksCoin(world, ctx, e);
  ctx.events.emit(
    adoptedTier
      ? { kind: 'buildingUpgraded', entity: e, level: building.level }
      : { kind: 'buildingFinished', entity: e },
  );
}

/** Stop every product an upgrade adds for the workplace's operators, so they start making the new products
 * only after the player raises their counters. The retained products keep their counters. */
function preserveProductionChoices(
  world: World,
  ctx: SystemContext,
  building: Entity,
  oldType: number,
  newType: number,
): void {
  const recipes = contentIndex(ctx.content).recipeByProductByBuilding;
  const oldProducts = recipes.get(oldType);
  const newProducts = recipes.get(newType);
  if (oldProducts === undefined || newProducts === undefined) return;
  const added = [...newProducts.keys()].filter((good) => !oldProducts.has(good));
  if (added.length === 0) return;
  if (![...oldProducts.keys()].some((good) => newProducts.has(good))) return;
  for (const worker of assignedWorkers(world, building)) {
    const jobType = world.tryGet(worker, Settler)?.jobType;
    if (jobType == null || !isWorkplaceOperator(world, ctx, building, jobType)) continue;
    for (const good of added) writeProductionCount(world, worker, good, 0);
  }
}

/**
 * A finished vehicle site frees its plot and puts the vehicle it was for on the anchor node for the
 * site's owner and tribe (docs/formats/VEHICLES.md "Construction"). The site leaves without a
 * `buildingDestroyed`: nothing collapses, and a surplus a supplier delivered past the bill heaps on the
 * ground like a razed store's.
 */
function launchVehicle(world: World, ctx: SystemContext, site: Entity): void {
  const house = world.get(site, Building);
  const { buildingType } = house;
  const tribe = houseNationOf(ctx.content, house);
  const vehicleType = contentIndex(ctx.content).buildings.get(buildingType)?.vehicleType;
  if (vehicleType === undefined || tribe === undefined) return;
  const p = world.get(site, Position);
  const { hx, hy } = nodeOfPosition(p.x, p.y);
  const owner = ownerOf(world, site);
  const spill = spilledStockOf(world, site);
  const crewLands = landsStoodOn(world, ctx, siteCrew(world, site));
  // The yard spends its rotation turn when its drive releases the worker's SiteAssignment.
  unbindWorkersOf(world, ctx, site);
  world.destroy(site);
  scatterSpilledStock(world, ctx, spill);
  createVehicle(
    world,
    ctx,
    { vehicleType, tribe, ...(owner !== undefined ? { owner } : {}), x: hx, y: hy },
    crewLands,
  );
}

/** The land components `settlers` stand on; one aboard a vehicle or mid-step over water counts none. */
function landsStoodOn(world: World, ctx: SystemContext, settlers: readonly Entity[]): ReadonlySet<number> {
  const lands = new Set<number>();
  const terrain = ctx.terrain;
  if (terrain === undefined) return lands;
  for (const e of settlers) {
    const p = world.tryGet(e, Position);
    if (p === undefined) continue;
    const { hx, hy } = nodeOfPosition(p.x, p.y);
    const node = terrain.nodeAtClamped(hx, hy);
    if (terrain.isWalkable(node)) lands.add(terrain.componentOf(node));
  }
  return lands;
}

/**
 * Clear a finished body's plot: settlers, piles, carcasses and decor can occupy it during a build, and a
 * larger tier's reserved zone can grow over decor the smaller placement never covered. Work flags need no
 * re-pass: flag legality is family-body-wide from the moment the Building appears.
 */
function settleFootprint(world: World, ctx: SystemContext, e: Entity): void {
  evictSettlersFromFootprint(world, ctx, e);
  evictVehiclesFromFootprint(world, ctx, e);
  evictLooseGoodsFromFootprint(world, ctx, e);
  evictCarcassesFromFootprint(world, ctx, e);
  destroyBerryBushesInReserved(world, ctx, e);
  destroyInertDecorInReserved(world, ctx, e);
  destroySaplingsInReserved(world, ctx, e);
  destroyFieldsUnderBuilding(world, ctx, e);
  cancelRoadSitesUnder(world, ctx, e, true);
}

/**
 * The `debugCompleteConstruction` command's effect: finish a site without either gate and without
 * consuming the material cost, so anything already delivered stays as surplus.
 */
export function forceFinishConstruction(world: World, ctx: SystemContext, site: Entity): void {
  if (!world.has(site, UnderConstruction)) return;
  const building = world.tryGet(site, Building);
  if (building !== undefined) finishBuilding(world, ctx, site, building);
  else if (world.has(site, Palisade)) finishWall(world, ctx, site);
  else if (world.has(site, RoadSite)) {
    retireCompletedSiteErrands(world, ctx, site);
    finishRoadSite(world, ctx, site);
  }
}

/** Ramp a site's {@link Health} for a rise from `before` to `after`: the pool gains what the ceiling gained
 *  and is clamped to it, so a build that shrank never leaves the pool above the ceiling. */
function rampHealth(world: World, e: Entity, before: Fixed, after: Fixed): void {
  const health = world.tryMut(e, Health);
  if (health === undefined) return;
  const ceiling = poolCeiling(after, health.max);
  const gained = Math.max(0, ceiling - poolCeiling(before, health.max));
  health.hitpoints = Math.min(ceiling, health.hitpoints + gained);
}

/** The hitpoints an undamaged site at `builtFraction` stands at, floored at 1 so a foundation is never a
 *  0-HP entity the CleanupSystem reaps on the tick it is placed. Exact integer arithmetic:
 *  `built · max / ONE` truncated, where `built` is a 0..ONE Fixed and `max` a plain integer. */
function poolCeiling(builtFraction: Fixed, max: number): number {
  return builtFraction >= ONE ? max : Math.max(1, Math.trunc((builtFraction * max) / ONE));
}

function fillHealth(world: World, e: Entity): void {
  const health = world.tryMut(e, Health);
  if (health !== undefined) health.hitpoints = health.max;
  clearRepairedDamage(world, e);
}

/** The part of a finished site's bill its structure takes: all of it, except a temple's fuel, which stays
 *  in its store as the first its fire burns (owner ruling). */
function spentBill(
  ctx: SystemContext,
  buildingType: number,
  cost: ReadonlyArray<{ goodType: number; amount: number }>,
): ReadonlyArray<{ goodType: number; amount: number }> {
  const fuel = templeFuelSlotOf(ctx.content, buildingType)?.goodType;
  return fuel === undefined ? cost : cost.filter((line) => line.goodType !== fuel);
}

/** Spend the `cost` materials into the structure; the caller has verified
 *  {@link constructionMaterialsPresent}. */
function consumeMaterials(world: World, building: Entity, cost: readonly GoodsLine[]): void {
  consumeGoods(world, building, cost);
  const owner = ownerOf(world, building);
  for (const line of cost) recordGoods(world, owner, 'goodsConsumed', line.goodType, line.amount);
}

/**
 * Construction steps one unit of construction material takes to install, so the steps to raise a
 * building scale with its size through its material cost: the 4-unit base home takes 120. Original
 * behavior.
 */
export const STEPS_PER_UNIT = 30;

/**
 * The labor of one construction step at `site`: `quantum / split`. The quantum is the step of the
 * standard bill, whose truncation the standard game keeps; a building cost factor splits it into that
 * many steps, spread exactly by {@link laborAfterSteps}, so a dearer bill takes the factor times the
 * swings and none more from rounding.
 */
interface LaborStep {
  readonly quantum: Fixed;
  readonly split: number;
}

function laborStepOf(world: World, ctx: SystemContext, site: Entity): LaborStep {
  // A wall segment rises in a single strike once its wood is in, and a road site once its stone is. Project
  // rule, approximation: the readable data gives no count, and the build-road clip is as long as the
  // build-wall one. A stone wall piece is a crew site and takes a building's steps.
  if (isSoloSite(world, site)) return SINGLE_STRIKE;
  const split = buildingCostFactor(world);
  const totalSteps = (constructionTotalUnits(world, ctx, site) / split) * STEPS_PER_UNIT;
  // At least 1 ULP per step so a huge-cost building still finishes: `trunc(ONE / totalSteps)` floors
  // to 0 once `totalSteps > ONE`.
  const quantum = totalSteps > 0 ? (Math.max(1, fx.div(ONE, fx.fromInt(totalSteps))) as Fixed) : ONE;
  return { quantum, split };
}

const SINGLE_STRIKE: LaborStep = { quantum: ONE, split: STANDARD_RULE_FACTOR };

/** `labor` after `steps` more steps of `step`. A split step lands on the nearest grid point at or below
 *  its exact share, counted from the steps `labor` already holds, so no truncation accumulates. */
function laborAfterSteps(labor: Fixed, step: LaborStep, steps: number): Fixed {
  if (step.split === STANDARD_RULE_FACTOR) return fx.add(labor, fx.mul(step.quantum, fx.fromInt(steps)));
  const done = Math.ceil(fx.mulInt(labor, step.split) / step.quantum);
  const next = fx.mulDiv(step.quantum, fx.fromInt(done + steps), fx.fromInt(step.split));
  // At least 1 ULP, as the standard step, so a huge bill still finishes.
  return next > labor ? next : fx.add(labor, ULP);
}

/**
 * Construction steps which can still install already-delivered material. Planner-tick claims subtract
 * from this count so a crew can work in parallel without assigning more builders than the current
 * material cap can use; a claim counts as one step, a bare-handed novice's swing.
 */
export function remainingConstructionSteps(world: World, ctx: SystemContext, site: Entity): number {
  const labor = world.tryGet(site, UnderConstruction)?.labor;
  if (labor === undefined) return 0;
  const delivered = deliveredConstructionFraction(world, ctx, site);
  const cap = fx.min(delivered, ONE);
  if (labor >= cap) return 0;
  const step = laborStepOf(world, ctx, site);
  return Math.ceil(fx.mulInt(fx.sub(cap, labor), step.split) / step.quantum);
}

/**
 * Advance a site's builder-work `labor` by one hammer swing of `builder` - the `construct` atomic's
 * effect. A swing installs the steps the builder's experience and tool are worth. A free (empty-cost)
 * type has nothing to install, so a single swing completes it. A wall segment takes the swing only from
 * the one builder holding its claim.
 */
export function advanceConstructionLabor(
  world: World,
  ctx: SystemContext,
  site: Entity,
  builder: Entity,
): boolean {
  const uc = world.tryMut(site, UnderConstruction);
  if (uc === undefined) return false;
  const before = uc.labor;
  if (isSoloSite(world, site) && !holdsSiteClaim(world, site, builder)) return false;
  const steps = buildStepsPerSwing(
    jobExperiencePercent(world, ctx, builder, null),
    toolWorkFactorPct(world, ctx, builder),
  );
  // Cap the swing at the delivered-material fraction, so `built = min(labor, delivered)` moves as swings
  // land rather than jumping when the next material arrives. Original behavior: the steps past the
  // delivered material are lost, not carried.
  const delivered = deliveredConstructionFraction(world, ctx, site);
  const cap = fx.min(delivered, ONE);
  const advanced = laborAfterSteps(uc.labor, laborStepOf(world, ctx, site), steps);
  uc.labor = fx.min(advanced, cap);
  return uc.labor > before;
}
