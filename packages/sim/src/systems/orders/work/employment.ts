import { BUILDING_KIND, stagedPersonOf } from '@open-northland/data';
import {
  Age,
  Building,
  BuildMode,
  Carrying,
  cutAtomicForOrder,
  JobAssignment,
  ownerOf,
  Palisade,
  PickupClaim,
  PlayerOrder,
  ProductionCounters,
  RoadSite,
  Settler,
  SiteAssignment,
  SupplyRun,
  sameSide,
  UnderConstruction,
} from '../../../components/index.js';
import type { Command } from '../../../core/commands/index.js';
import { contentIndex } from '../../../core/content-index.js';
import type { Entity, World } from '../../../ecs/world.js';
import type { SystemContext } from '../../context.js';
import {
  applyTradeChange,
  bindEmployment,
  openingsQueryOf,
  releaseEmployment,
  workerOpening,
} from '../../economy/jobs/index.js';
import { builderCrewSize, needsRepair, repairCrewLimit } from '../../economy/repair.js';
import { releaseSiteClaim } from '../../economy/site-claim.js';
import { interactionNode } from '../../footprint/index.js';
import { clearNavState } from '../../movement/nav-state.js';
import { canChooseJob, needSubjectOf } from '../../progression/index.js';
import { isArmedClassJob, isHeroJob, personJobOf } from '../../readviews/index.js';
import { jobCanBuild, startDrop } from '../../settlers/atomics/start.js';
import { markIfPostedOutOfReach } from '../../settlers/drives/cut-off.js';
import { releaseTowerPost } from '../../settlers/drives/tower-post.js';
import { detachBeforeOrder } from '../../vehicles/crew.js';
import { groupPlacementOrder } from '../group-placement.js';
import {
  deferOrderDuringAtomic,
  isOrderableSettler,
  isTradeAssignable,
  mayChangeTrade,
  supersedeStandingOrders,
} from '../guards.js';
import { setProductionGoods } from './selection.js';

/**
 * Change one owned settler's profession - see the command doc. Resets it to a fresh idle worker of the new
 * trade ({@link reidleAsJob}) and drops the old workplace binding ({@link JobAssignment}).
 *
 * It leaves the settler unposted and nothing employs it again on its own, so a trade whose work runs
 * through a binding stays inert until the player also posts it somewhere ({@link assignWorker}). Trading
 * and posting are two decisions in this engine.
 *
 * A trade whose `needforjob` XP threshold this settler has not earned is refused: that gate is the tech
 * tree's manual seam.
 */
export function setJob(
  world: World,
  ctx: SystemContext,
  command: Extract<Command, { kind: 'setJob' }>,
): void {
  const e = command.entity;
  if (!mayChangeTrade(world, ctx.content, e)) return;
  if (!contentIndex(ctx.content).commandJobs.has(command.jobType)) return; // unknown job - skip
  if (isHeroJob(ctx.content, command.jobType)) return; // a hero is only ever spawned as one
  if (isArmedClassJob(ctx.content, command.jobType)) return; // a soldier's class is the weapon he takes up
  if (stagedPersonOf(ctx.content, command.jobType) !== undefined) return; // nor is a stage or a sex a trade
  if (!canChooseJob(world, ctx, needSubjectOf(world, e), command.jobType)) return; // unearned trade
  if (deferOrderDuringAtomic(world, ctx, e, command)) return;
  takeUpTrade(world, ctx, e, command.jobType);
  if (command.goods !== undefined)
    setProductionGoods(world, ctx, { kind: 'setProductionGoods', entity: e, goods: command.goods });
}

/** {@link setJob}'s change once its checks pass: drop the old post and re-idle `e` as `jobType`. */
export function takeUpTrade(world: World, ctx: SystemContext, e: Entity, jobType: number): void {
  if (world.has(e, JobAssignment)) {
    // The old post is not the new trade's - the player picks the next one - and its counters go with it.
    world.remove(e, JobAssignment);
    world.remove(e, ProductionCounters);
  }
  reidleAsJob(world, ctx, e, jobType);
}

/**
 * The authoritative half of a profession change: cancel whatever the settler was doing under the old trade
 * and set its load down before taking up `jobType`. Shared by the employment orders and the barracks drill.
 */
export function reidleAsJob(world: World, ctx: SystemContext, e: Entity, jobType: number): void {
  cancelActionAndRoute(world, ctx, e);
  // The old trade's haul goes down rather than into the new job. Before the trade change, so the arms a
  // disarmed soldier is about to take up are not swept into this drop.
  if (world.has(e, Carrying)) startDrop(world, ctx, e);
  applyTradeChange(world, ctx, e, jobType);
}

/**
 * Assign one owned settler to work at a specific `building` - see the command doc. Resolves the building's
 * open worker job in the command's `jobPriority` order, re-idles the settler as that job, and binds it to
 * the building. The priority expresses the RTS intent of a tradesman first and a hauler as fallback, so a
 * settler that has not earned the trade's `needforjob` repeats falls through to the hauler slot. An order
 * that seats nobody says why through `workerRefused`.
 */
export function assignWorker(
  world: World,
  ctx: SystemContext,
  command: Extract<Command, { kind: 'assignWorker' }>,
): void {
  const e = command.entity;
  if (!isTradeAssignable(world, ctx.content, e)) return;
  const b = command.building;
  if (!world.isAlive(b) || !world.has(b, Building)) return;
  const settler = world.get(e, Settler);
  const owner = ownerOf(world, e);
  const opening = workerOpening(openingsQueryOf(world, ctx, e), b, command.jobPriority);
  if ('refused' in opening) {
    ctx.events.emit({
      kind: 'workerRefused',
      entity: e,
      building: b,
      player: owner ?? null,
      reason: opening.refused,
      jobType: opening.jobType,
    });
    return;
  }
  const { jobType } = opening;

  // A change of trade drops the counters (`applyTradeChange`), so only a same-trade move carries them.
  const from = jobType === settler.jobType ? world.tryGet(e, JobAssignment)?.workplace : undefined;
  world.remove(e, JobAssignment); // drop any prior binding before re-binding to the chosen building
  reidleAsJob(world, ctx, e, jobType);
  bindEmployment(world, ctx, e, b, { from });
  markIfPostedOutOfReach(world, ctx, e);
}

/** Employ the group at one building - see the command doc and {@link groupPlacementOrder}. Each member
 *  leaves its vehicle first, as its own `assignWorker` order makes it, or keeps its seat and its old post
 *  when it may not leave. */
export function assignWorkerGroup(
  world: World,
  ctx: SystemContext,
  command: Extract<Command, { kind: 'assignWorkerGroup' }>,
): void {
  const building = command.building;
  const workplaceOf = (e: Entity): Entity | undefined => world.tryGet(e, JobAssignment)?.workplace;
  for (const { entity, jobPriority } of groupPlacementOrder(
    world,
    command.members,
    building,
    interactionNode(world, ctx, building),
    workplaceOf,
  )) {
    if (!detachBeforeOrder(world, ctx, entity)) continue;
    assignWorker(world, ctx, { kind: 'assignWorker', entity, building, jobPriority });
  }
}

/**
 * The player's half of {@link releaseEmployment} - see the command doc.
 *
 * A garrison is stood down through {@link releaseTowerPost}, so the explicit release and the one a walk
 * order performs cannot drift apart. The load stays in hand, as with {@link assignBuilder}.
 */
export function unassignWorker(
  world: World,
  ctx: SystemContext,
  command: Extract<Command, { kind: 'unassignWorker' }>,
): void {
  const e = command.entity;
  if (!isTradeAssignable(world, ctx.content, e)) return;
  if (!world.has(e, JobAssignment)) return; // already unposted
  releaseTowerPost(world, ctx, e); // steps him off the tower while the binding it reads is still there
  releaseEmployment(world, ctx, e);
  cancelActionAndRoute(world, ctx, e);
}

/**
 * Assign one owned builder to a specific construction `site` or damaged building, the original's "put a
 * builder on a foundation" and its repair twin - see the command doc. {@link jobCanBuild} admits only a
 * settler already holding a builder job, which is also why this order needs no women-take-no-trade gate.
 * A standing structure's repair crew takes no more than {@link repairCrewLimit}; a building's cap is the
 * original's. A vehicle's site is refused: only the workshop worker raising it builds a vehicle (owner
 * ruling).
 *
 * Unlike a worker posted beyond its signpost reach, who stands lost, a pinned builder walks to its site: a
 * pinned site is how the player extends the network's frontier, and the builder drive treats it as a bound
 * sink so the crew can raise it from outside the walkable-area rule.
 */
export function assignBuilder(
  world: World,
  ctx: SystemContext,
  command: Extract<Command, { kind: 'assignBuilder' }>,
): void {
  const e = command.entity;
  if (!isOrderableSettler(world, e)) return;
  if (world.has(e, Age)) return; // a growing child's job class is GrowthSystem's, not the player's
  const site = command.site;
  if (!world.isAlive(site)) return;
  if (!world.has(site, UnderConstruction) && !needsRepair(world, site)) return;
  if (isVehicleYard(world, ctx, site)) return;
  if (!sameSide(world, e, site)) return; // another player's foundation - not this side's
  const jobType = personJobOf(world, ctx.content, e);
  if (jobType === null || !jobCanBuild(ctx.content, jobType)) return;
  if (
    !world.has(site, UnderConstruction) &&
    world.tryGet(e, SiteAssignment)?.site !== site &&
    builderCrewSize(world, site) >= repairCrewLimit(world, site)
  ) {
    return; // the repair crew is full
  }

  releaseSiteClaim(world, e);
  // A builder pinned mid-haul keeps its load, unlike a profession change: the trade is unchanged, so it
  // carries the material onward instead of dumping it in the field. Ends any earlier road or wall run.
  cancelActionAndRoute(world, ctx, e);
  world.add(e, SiteAssignment, { site, pinned: true });
  const mode = buildModeOf(world, site);
  if (mode !== undefined) world.add(e, BuildMode, { kind: mode });
}

function isVehicleYard(world: World, ctx: SystemContext, site: Entity): boolean {
  const building = world.tryGet(site, Building);
  return (
    building !== undefined &&
    contentIndex(ctx.content).buildings.get(building.buildingType)?.kind === BUILDING_KIND.vehicle
  );
}

/** The run a hand-assigned site starts: every road site, or every wall segment still to raise. */
function buildModeOf(world: World, site: Entity): 'roads' | 'walls' | undefined {
  if (world.has(site, RoadSite)) return 'roads';
  return world.has(site, Palisade) && world.has(site, UnderConstruction) ? 'walls' : undefined;
}

/**
 * Unpin one owned builder from the site {@link assignBuilder} bound it to - see the command doc. Only the
 * pin goes: the builder keeps its trade, its load and any workplace, and its next planning pass falls back
 * to the nearest-site rung. An unpinned crew membership is the builder drive's own bookkeeping, re-stamped
 * every pass, so removing the whole component would be undone the same tick.
 */
export function unassignBuilder(
  world: World,
  ctx: SystemContext,
  command: Extract<Command, { kind: 'unassignBuilder' }>,
): void {
  const e = command.entity;
  if (!isOrderableSettler(world, e)) return;
  // Never pinned nor on a road or wall run - nothing to release.
  if (world.tryGet(e, SiteAssignment)?.pinned !== true && !world.has(e, BuildMode)) return;
  releaseSiteClaim(world, e);
  world.remove(e, SiteAssignment);
  cancelActionAndRoute(world, ctx, e);
}

/** Stop what the settler's current employment had it doing and hand it back to the economy, leaving its
 *  trade, load and gear alone. */
function cancelActionAndRoute(world: World, ctx: SystemContext, e: Entity): void {
  // setJob vets interruptibility before reaching here; the employment orders still cancel unconditionally,
  // a remaining member of the uninterruptible-atomic class. A stun or a freeze stays (`cutAtomicForOrder`).
  cutAtomicForOrder(world, e);
  world.remove(e, SupplyRun); // an interrupted errand stops counting as inbound
  world.remove(e, PickupClaim); // and frees its source immediately
  supersedeStandingOrders(world, ctx, e);
  world.remove(e, PlayerOrder); // an employment change returns the unit to the economy
  clearNavState(world, e);
}
