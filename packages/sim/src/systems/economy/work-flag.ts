import {
  Building,
  CurrentAtomic,
  DEFAULT_WORK_FLAG_RADIUS,
  DeliveryFlag,
  HaulFlag,
  HUNTER_WORK_FLAG_RADIUS,
  JobAssignment,
  Position,
  ReplantMisses,
  removeCurrentAtomic,
  WorkFlag,
  YardDeliveryRoute,
} from '../../components/index.js';
import { contentIndex } from '../../core/content-index.js';
import type { Fixed } from '../../core/fixed.js';
import type { Entity, World } from '../../ecs/world.js';
import { nodeOfPosition, positionOfNode } from '../../nav/halfcell.js';
import type { NodeId, TerrainGraph } from '../../nav/terrain/index.js';
import type { ContentContext, SystemContext } from '../context.js';
import { buildingFlagBodyNodes } from '../footprint/geometry.js';
import { nearestWorkFlagPlacement, noteWorkFlagMove, onShoreOf } from '../footprint/index.js';
import { clearNavState } from '../movement/nav-state.js';
import { isFisherJob, isHunterJob } from '../readviews/jobs.js';
import { heldJobOf } from '../readviews/people/stage.js';
import { canonicalById, entityNode } from '../spatial/nodes.js';
import { farmWorkGood } from './fields.js';

// The work-flag lifecycle, for a field worker's `WorkFlag` and a posted worker's `HaulFlag`. Minting and
// removal go through `bindFreshFlag`, `bindHaulFlag` and `removeWorkFlag`, so a worker's `DeliveryFlag`
// exists exactly while a live worker references it. A barracks rally point mints its marker through
// `mintFlagMarker` too, but holds the binding itself (RallyPoint on the building, `orders/rally-point.ts`),
// so its flag answers to no worker and dies with the barracks. Authored: auto-planting a flag the moment a
// settler becomes a gatherer is a convention of this engine rather than observed behavior.

/** The field worker's flag while its marker entity still exists; a stale binding reads as undefined. */
export function liveWorkFlag(world: World, e: Entity): { flag: Entity; radius: number } | undefined {
  const wf = world.tryGet(e, WorkFlag);
  return wf !== undefined && world.has(wf.flag, Position) ? wf : undefined;
}

/** The settler's own live flag: its work flag, else the flag its post took. */
export function liveFlagOf(world: World, e: Entity): { flag: Entity; radius: number } | undefined {
  return liveWorkFlag(world, e) ?? liveHaulFlag(world, e);
}

function workFlagRadiusFor(ctx: ContentContext, jobType: number | null): number {
  return isHunterJob(ctx.content, jobType) ? HUNTER_WORK_FLAG_RADIUS : DEFAULT_WORK_FLAG_RADIUS;
}

/**
 * The one place a work flag is created: mint a {@link DeliveryFlag} marker at `pos` and bind gatherer `e` to
 * it, re-pointing a stale {@link WorkFlag} or adding a new one.
 */
export function bindFreshFlag(
  world: World,
  ctx: SystemContext,
  e: Entity,
  pos: { x: Fixed; y: Fixed },
): void {
  world.remove(e, YardDeliveryRoute);
  const flag = mintFlagMarker(world, pos);
  const radius = workFlagRadiusFor(ctx, heldJobOf(world, ctx.content, e));
  if (world.has(e, WorkFlag)) {
    const wf = world.mut(e, WorkFlag);
    wf.flag = flag;
    wf.radius = radius;
  } else world.add(e, WorkFlag, { flag, radius });
}

export function mintFlagMarker(world: World, pos: { x: Fixed; y: Fixed }): Entity {
  const flag = world.create();
  world.add(flag, Position, { x: pos.x, y: pos.y });
  world.add(flag, DeliveryFlag, {});
  return flag;
}

/** The posted worker's flag while its marker entity still exists. */
export function liveHaulFlag(world: World, e: Entity): { flag: Entity; radius: number } | undefined {
  const hf = world.tryGet(e, HaulFlag);
  return hf !== undefined && world.has(hf.flag, Position) ? hf : undefined;
}

/** Plant posted worker `e`'s flag at `pos` with its trade's radius, or move the one it has, and drop its
 *  route so it re-plans around the new area. */
export function bindHaulFlag(
  world: World,
  ctx: ContentContext,
  e: Entity,
  pos: { x: Fixed; y: Fixed },
): void {
  const live = liveHaulFlag(world, e);
  if (live !== undefined) {
    relocateWorkFlag(world, live.flag, pos, e);
    return;
  }
  removeWorkFlag(world, e); // a stale binding's marker id
  // A farmer's flag bounds his plot, so it takes the farm's field radius.
  const workplace = world.tryGet(e, JobAssignment)?.workplace;
  const farm = workplace === undefined ? null : farmWorkGood(world, ctx, workplace);
  const radius = farm?.farming.fieldRadius ?? workFlagRadiusFor(ctx, heldJobOf(world, ctx.content, e));
  world.add(e, HaulFlag, { flag: mintFlagMarker(world, pos), radius });
  clearNavState(world, e);
}

/**
 * Move an existing flag marker to `pos` and re-plan its owner. Three pieces of a gatherer's delivery state
 * cache the old position - the sticky {@link YardDeliveryRoute} goal, an in-flight `pileup` into this
 * flag, and the live nav goal - so all three are dropped and it re-plans next tick. A posted worker banks
 * at its post, so it only drops its nav goal. Omitting `owner` scans for the one {@link WorkFlag} or
 * {@link HaulFlag} referencing `flag`, which the placement push-out needs since it starts from the marker.
 */
export function relocateWorkFlag(
  world: World,
  flag: Entity,
  pos: { x: Fixed; y: Fixed },
  owner?: Entity,
): void {
  const p = world.mut(flag, Position);
  p.x = pos.x;
  p.y = pos.y;
  noteWorkFlagMove(world); // the flag-block overlay keys on its own counter, not a component generation
  // Each match mutates only its own state, so the scan's store order is permitted.
  const candidates = owner !== undefined ? [owner] : [...world.query(WorkFlag), ...world.query(HaulFlag)];
  for (const e of candidates) {
    if (world.tryGet(e, HaulFlag)?.flag === flag) {
      clearNavState(world, e);
      continue;
    }
    if (world.tryGet(e, WorkFlag)?.flag !== flag) continue;
    const atomic = world.tryGet(e, CurrentAtomic);
    if (atomic?.effect.kind === 'pileup' && atomic.effect.store === flag) removeCurrentAtomic(world, e);
    world.remove(e, YardDeliveryRoute);
    clearNavState(world, e);
  }
}

/**
 * Push every work flag standing inside `building`'s family body out to the nearest legal field of its shore,
 * so a `placeBuilding` over already-flagged ground cannot seal one inside walls no flag may be planted on.
 *
 * The body is the family-wide {@link buildingFlagBodyNodes}, not the walk-blocked set the settler twin uses:
 * flag legality is family-body-wide, so a construction finish or a home tier upgrade encloses no cell that
 * was not already flag-blocked the moment the {@link Building} appeared, and only `placeBuilding` needs this
 * pass. Flags relocate in canonical ascending-id order and each search re-reads the live blocker set, so an
 * earlier evictee's new cell already blocks the next pick and no claimed-set has to be threaded.
 *
 * Authored: push-out, chosen over refusing the placement so the building rule keeps ignoring markers; the
 * original's handling of a house raised over a standing flag is unobserved.
 */
export function evictWorkFlagsFromFootprint(world: World, ctx: SystemContext, building: Entity): void {
  const terrain = ctx.terrain;
  if (terrain === undefined) return;
  const b = world.tryGet(building, Building);
  const p = world.tryGet(building, Position);
  if (b === undefined || p === undefined) return;
  const anchor = nodeOfPosition(p.x, p.y);
  const body = buildingFlagBodyNodes(ctx.content, terrain, b, anchor.hx, anchor.hy);
  evictWorkFlagsFromCells(world, ctx, terrain, body);
}

/** Push every work flag on `body` out to the nearest legal field of its shore `accept` also takes, as
 *  {@link evictWorkFlagsFromFootprint} does for a building. */
export function evictWorkFlagsFromCells(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  body: ReadonlySet<NodeId>,
  accept?: (node: NodeId) => boolean,
): void {
  if (body.size === 0) return;
  // The common case, no flag on the plot, early-outs before any nearest-field scan.
  const enclosed = [...world.query(DeliveryFlag, Position)].filter((e) =>
    body.has(entityNode(world, terrain, e)),
  );
  if (enclosed.length === 0) return;
  for (const flag of canonicalById(enclosed)) {
    const from = entityNode(world, terrain, flag);
    const onShore = onShoreOf(terrain, from);
    const node = nearestWorkFlagPlacement(world, ctx, terrain, from, {
      accept: (to) => onShore(to) && (accept === undefined || accept(to)),
    });
    if (node === null) continue; // no legal field on its shore - the flag stays put
    const c = terrain.coordsOf(node);
    relocateWorkFlag(world, flag, positionOfNode(c.x, c.y));
  }
}

/**
 * Whether `jobType` may harvest `goodType`: the good needs a harvest atomic the trade is granted, and a
 * field-farmed good is never flag-harvested.
 */
export function jobCanHarvestGood(ctx: ContentContext, jobType: number, goodType: number): boolean {
  const index = contentIndex(ctx.content);
  const good = index.goods.get(goodType);
  const harvest = good?.atomics.harvest;
  if (harvest === undefined || good?.farming !== undefined) return false;
  return index.atomicsByJob.get(jobType)?.has(harvest) ?? false;
}

/**
 * Sync a settler's work flag to its new `jobType`: an unposted field gatherer or fisher keeps its live flag,
 * the one its post took included, or gets a fresh one at its feet, and every other job drops the flag
 * rather than stranding an owner-less one on the map. A building-employed collector banks directly into its
 * workplace instead.
 */
export function syncWorkFlagToJob(world: World, ctx: SystemContext, e: Entity, jobType: number): void {
  const usesFlag = !world.has(e, JobAssignment);
  if (jobUsesWorkFlag(ctx, jobType) && usesFlag) {
    if (liveWorkFlag(world, e) !== undefined || keepPostFlag(world, e)) {
      // Keep the flag, re-fitting its radius to the new trade.
      world.mut(e, WorkFlag).radius = workFlagRadiusFor(ctx, jobType);
      return;
    }
    plantWorkFlagAtFeet(world, ctx, e);
  } else {
    removeWorkFlag(world, e);
  }
}

/** Turn the flag a settler's former post took into its work flag, since the flag is the worker's: one
 *  released from its post, or retrained into a flag trade, works on from that spot. Says whether one was
 *  kept. */
function keepPostFlag(world: World, e: Entity): boolean {
  const post = liveHaulFlag(world, e);
  const kept = post === undefined ? undefined : { flag: post.flag, radius: post.radius };
  world.remove(e, HaulFlag); // a stale binding as well
  if (kept === undefined) return false;
  world.add(e, WorkFlag, kept);
  return true;
}

/**
 * Plant a fresh work flag on the legal field of the gatherer's shore nearest his node. A spawn or
 * profession change can happen while the settler stands inside a resource or building body, so
 * auto-placement applies the same free-field rule as the manual command.
 */
function plantWorkFlagAtFeet(world: World, ctx: SystemContext, e: Entity): void {
  const terrain = ctx.terrain;
  if (terrain === undefined || !world.has(e, Position)) return;
  const p = world.get(e, Position);
  const n = nodeOfPosition(p.x, p.y);
  const from = terrain.nodeAtClamped(n.hx, n.hy);
  const node = nearestWorkFlagPlacement(world, ctx, terrain, from, { accept: onShoreOf(terrain, from) });
  if (node === null) return;
  const c = terrain.coordsOf(node);
  bindFreshFlag(world, ctx, e, positionOfNode(c.x, c.y));
}

/** The single un-bind point: destroy the flag marker and remove the {@link WorkFlag} or {@link HaulFlag}
 *  binding. */
export function removeWorkFlag(world: World, e: Entity): void {
  const hf = world.tryGet(e, HaulFlag);
  if (hf !== undefined) {
    if (world.isAlive(hf.flag)) world.destroy(hf.flag);
    world.remove(e, HaulFlag);
  }
  const wf = world.tryGet(e, WorkFlag);
  if (wf !== undefined) {
    if (world.isAlive(wf.flag)) world.destroy(wf.flag);
    world.remove(e, WorkFlag);
    world.remove(e, YardDeliveryRoute);
  }
  world.remove(e, ReplantMisses); // a record of misses from a flag that is gone
}

/**
 * Whether a job is a flag-gathering trade: only a gatherer carries a work flag. A field-farmed good is
 * excluded from the harvest set, since its harvester is a farmer banking the crop in the farm's own store
 * (`logicstock 4 25 0`) and a flag would hijack every sheaf delivery - the flag rung outranks the store.
 */
export function jobCanHarvest(ctx: ContentContext, jobType: number): boolean {
  return contentIndex(ctx.content).harvestJobs.has(jobType);
}

/** A field gatherer or land fisher whose catch is collected at its movable delivery flag. */
export function jobUsesWorkFlag(ctx: ContentContext, jobType: number): boolean {
  return jobCanHarvest(ctx, jobType) || isFisherJob(ctx.content, jobType);
}
