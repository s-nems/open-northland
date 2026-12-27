import {
  Building,
  Carrying,
  DeliveryFlag,
  JobAssignment,
  PathRequest,
  Position,
  UnderConstruction,
  WorkFlag,
  YardDeliveryRoute,
} from '../../../../components/index.js';
import type { Entity, World } from '../../../../ecs/world.js';
import type { NodeId } from '../../../../nav/terrain/index.js';
import { farmWorkGood } from '../../../economy/fields.js';
import { clearNavState } from '../../../movement/nav-state.js';
import { atomicDuration } from '../../../readviews/animations.js';
import { isTempleFuel } from '../../../readviews/buildings.js';
import { nearestRankedCell } from '../../../spatial/walk-rank.js';
import {
  haulingCartHoldGood,
  liftsWithHaulingCart,
  pullsHaulingCart,
} from '../../../vehicles/hauling-cart.js';
import { dropCarryAtOwnTile } from '../../atomics/effects/goods/index.js';
import {
  atOrWalk,
  cartStandOrCell,
  PILEUP_ATOMIC_ID,
  startAtomic,
  startCartUnload,
  startDrop,
} from '../../atomics/start.js';
import { enterBuilding } from '../../enter-building.js';
import { type PlannerContext, planRank } from '../../planner/context.js';
import type { PlannerSpacing } from '../../planner/spacing.js';
import { interactionCell, nearestFreeYardNode } from '../../targets/index.js';
import { deliveryTargetFor } from './delivery-targets.js';
import { isBoundToStorageSink } from './store-policy.js';

/**
 * Drop a stamped yard route that no longer holds - the settler still carries the routed good, is still
 * bound to that flag, and the flag still stands - before the planner re-runs its ladder. A still-valid
 * route whose walk failed is marked `failed` instead, so the drive resumes the yard ring search strictly
 * after the proven-unreachable tile.
 */
export function reconcileYardRoute(world: World, e: Entity): void {
  const route = world.tryGet(e, YardDeliveryRoute);
  if (route === undefined) return;
  if (!yardRouteHolds(world, e, route)) {
    world.remove(e, YardDeliveryRoute);
    return;
  }
  if (yardWalkFailed(world, e, route)) {
    world.mut(e, YardDeliveryRoute).failed = true;
    clearNavState(world, e);
  }
}

/** Whether {@link reconcileYardRoute} keeps `e`'s `route` whole: it reads `e`'s load, work flag and path
 *  request, and the route flag's {@link DeliveryFlag}. */
export function yardRouteSettled(world: World, e: Entity): boolean {
  const route = world.tryGet(e, YardDeliveryRoute);
  return route === undefined || (yardRouteHolds(world, e, route) && !yardWalkFailed(world, e, route));
}

function yardRouteHolds(
  world: World,
  e: Entity,
  route: Readonly<{ flag: Entity; goodType: number }>,
): boolean {
  const load = world.tryGet(e, Carrying);
  const workFlag = world.tryGet(e, WorkFlag);
  return (
    load !== undefined &&
    load.amount > 0 &&
    load.goodType === route.goodType &&
    workFlag !== undefined &&
    workFlag.flag === route.flag &&
    world.has(route.flag, DeliveryFlag)
  );
}

function yardWalkFailed(
  world: World,
  e: Entity,
  route: Readonly<{ goal: NodeId; failed: boolean }>,
): boolean {
  const request = world.tryGet(e, PathRequest);
  return !route.failed && request?.failed === true && request.goal === route.goal;
}

/** Deposit a carried load, or hold/drop it deterministically when no eligible sink exists. */
export function planDelivery(
  plan: PlannerContext,
  spacing: PlannerSpacing,
  load: { goodType: number; amount: number },
): void {
  const { world, ctx, terrain, entity, here, targets } = plan;
  const worker = plan;
  const store = deliveryTargetFor(plan, load.goodType);

  if (store === null) {
    world.remove(entity, YardDeliveryRoute);
    const workplace = world.tryGet(entity, JobAssignment)?.workplace;
    // A settler posted to a passive store sheds an undeliverable surplus through an instant set-down that
    // costs no atomic; producers keep their load and wait inside instead, and so does a carrier with the
    // load in its hauling cart, which no hand sets down.
    if (
      workplace !== undefined &&
      isBoundToStorageSink(world, ctx, entity) &&
      !pullsHaulingCart(world, entity) &&
      farmWorkGood(world, ctx, workplace) === null &&
      dropCarryAtOwnTile(world, ctx, entity) > 0
    ) {
      return;
    }
    if (
      workplace !== undefined &&
      world.has(workplace, Building) &&
      !world.has(workplace, UnderConstruction) &&
      world.has(workplace, Position)
    ) {
      enterBuilding(world, entity, workplace, here, interactionCell(world, ctx, terrain, workplace, here));
      return;
    }
    // A settler still bound to a living sink keeps its load, since dropping only churns: it would
    // re-collect and re-drop. Only an orphaned settler - unbound, or bound to a destroyed workplace -
    // sets the load down.
    if (workplace === undefined || !world.isAlive(workplace)) startDrop(world, ctx, entity);
    return;
  }

  // A route naming a different flag or good than the sink just chosen is spent; the flag branch re-stamps.
  const toFlag = world.has(store, DeliveryFlag);
  const priorYard = world.tryGet(entity, YardDeliveryRoute);
  const sameYard =
    priorYard !== undefined && priorYard.flag === store && priorYard.goodType === load.goodType
      ? priorYard
      : undefined;
  if (priorYard !== undefined && sameYard === undefined) world.remove(entity, YardDeliveryRoute);

  let cell: NodeId | null;
  if (toFlag) {
    // A flag is a marker, not a stock sink: the load goes to a free tile of its yard.
    cell =
      sameYard !== undefined && !sameYard.failed
        ? sameYard.goal
        : nearestFreeYardNode(
            targets.yard,
            world,
            terrain,
            store,
            load.goodType,
            here,
            sameYard?.goal,
            plan.limit ?? undefined,
          );
  } else if (world.has(store, UnderConstruction)) {
    // A stand on the carrier's own land first: a ship site's stands may lie on two shores.
    const stands = spacing.workCells(store);
    const land = terrain.componentOf(here);
    const rank = planRank(plan);
    cell =
      nearestRankedCell(terrain, rank, stands, (stand) => terrain.componentOf(stand) === land) ??
      nearestRankedCell(terrain, rank, stands);
  } else {
    cell = interactionCell(world, ctx, terrain, store, here);
  }
  if (cell === null) return;
  stampDeliveryErrand(plan, store, load.goodType, load.amount);
  if (toFlag) {
    world.add(entity, YardDeliveryRoute, { flag: store, goodType: load.goodType, goal: cell, failed: false });
  }
  atOrWalk(world, entity, here, toFlag ? cell : cartStandOrCell(plan, store, cell), () => {
    world.remove(entity, YardDeliveryRoute);
    if (liftsWithHaulingCart(world, entity)) {
      const aboard = haulingCartHoldGood(world, ctx.content, entity, load.goodType);
      startCartUnload(world, ctx, entity, worker.identity, store, aboard);
      return;
    }
    startAtomic(
      world,
      entity,
      PILEUP_ATOMIC_ID,
      { kind: 'pileup', store },
      atomicDuration(ctx.content, worker.identity, PILEUP_ATOMIC_ID),
      store,
    );
  });
}

/** A supply errand remains committed on its delivery leg to a site, the carrier's own workplace or a
 *  temple's fuel shelf, with no source stock held anymore. */
export function stampDeliveryErrand(
  plan: PlannerContext,
  store: Entity,
  goodType: number,
  amount: number,
): void {
  const { world, ctx, entity, supply } = plan;
  if (
    world.has(store, UnderConstruction) ||
    world.tryGet(entity, JobAssignment)?.workplace === store ||
    isTempleFuel(world, ctx, store, goodType)
  ) {
    supply.stampSupplyRun(entity, { site: store, goodType, amount });
  }
}
