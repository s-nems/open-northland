import {
  BuildMode,
  CurrentAtomic,
  chatAtomicRunning,
  inPastimeChat,
  LostWay,
  MoveGoal,
  ownerOf,
  ownersCompatible,
  Palisade,
  RoadSite,
  SiteAssignment,
  UnderConstruction,
  Vehicle,
} from '../../../../components/index.js';
import type { Entity, World } from '../../../../ecs/world.js';
import { needsRepair } from '../../../economy/repair.js';
import {
  claimSite,
  constructionSiteAvailableTo,
  isBuiltLikeHouse,
  isSoloSite,
  releaseSiteClaim,
} from '../../../economy/site-claim.js';
import { atomicDuration } from '../../../readviews/animations.js';
import {
  atOrWalk,
  BUILD_HOUSE_ATOMIC_ID,
  BUILD_ROAD_ATOMIC_ID,
  BUILD_WALL_ATOMIC_ID,
  jobCanBuild,
  startAtomic,
} from '../../atomics/start.js';
import { type PlannerContext, planRank } from '../../planner/context.js';
import { type IdleStands, ownedByMachine, standsStillForMachine } from '../../planner/idle-replan.js';
import type { PlannerSpacing } from '../../planner/spacing.js';
import { type InteractionCellIndex, nearestBuilderSite, type TargetCandidates } from '../../targets/index.js';
import { cutOffCheckDue } from '../cut-off.js';
import { claimWorkCell } from '../spacing.js';
import {
  BuilderSiteSearch,
  type BuildRunKind,
  builderCanReach,
  builderWorkBeyondReach,
  onOwnSide,
  segmentAwaitsClearance,
} from './builder-sites.js';
import type { ConstructionTaskClaims } from './construction-task-claims.js';
import type { WallFoundationSafety } from './foundation-safety.js';
import { type RepairCrews, startRepair } from './repair.js';
import { boundConstructionSite } from './site-staff.js';
import { ConstructionMaterialResolver, type SiteSupplyReach } from './site-supply.js';

/**
 * BUILD - mend the nearest damaged gate that is safe to reach, else such a building, else such a moored ship,
 * else such a wall segment, else take the building site of the highest tier (`SITE_TIER`: a few hands finish
 * a supplied or nearly done site before fresh ones are begun) with a task for this builder, the nearest
 * within a tier and its own crew site first among equals, so the ordinary work spreads over the sites by
 * distance. At the site, delivered material is hammered before more is fetched, and a covered site keeps a
 * finishing crew waiting for its last loads. The last builder at a site with a task stays, unless it has no
 * step to hammer there and the site it would go to has nobody, or that site is prioritized and its own is
 * not. With no task anywhere the builder waits beside a site, unless only its signposts keep it from one; a
 * machine seat's builder waiting there re-plans on the short idle beat, as does one waiting for material at
 * the site of a run. A road or wall run the player started ({@link BuildMode}) goes before all of that. New
 * wall segments wait while a building site holds a task the builder can do, and road sites wait while a
 * building or a wall site holds one. Player pins and unfinished workplace bindings are strict: their builders
 * stay with that site even while another has work.
 *
 * Source basis: builders recruited to a damaged building and repair ahead of an upgrade are original
 * behavior. Authored: the safety gate, repair outranking all automatic construction work, a crew the builder
 * is already on included, where the original recruits only builders with no site, the repair order gates,
 * buildings, moored ships, walls (owner rulings; the original mends no ship), new walls after buildings, then
 * roads last (owner ruling), the site ranking and the finishing crew (owner ruling), hammering ahead of
 * hauling, and the machine seat's short beat, a cost cut that takes up new work up to that idle period late.
 */
export function planBuilder(
  plan: PlannerContext,
  spacing: PlannerSpacing,
  claims: ConstructionTaskClaims,
  repairs: RepairCrews,
  supply: SiteSupplyReach,
  idle: IdleStands,
  foundations: WallFoundationSafety,
): boolean {
  const { world, ctx, entity: e } = plan;
  if (!jobCanBuild(ctx.content, plan.jobType)) {
    if (world.has(e, SiteAssignment)) dropAssignment(plan, claims);
    return false;
  }
  const pinned = pinnedBuildSite(world, e);
  // A segment another builder already claimed is not abandoned: the player's pin outranks the drive, so
  // this builder holds the order and does something else until the claim lapses.
  if (pinned !== null && !constructionSiteAvailableTo(world, pinned, e)) return false;
  const mode = world.tryGet(e, BuildMode)?.kind;
  const locked = pinned ?? (mode === undefined ? boundConstructionSite(plan) : null);
  // A foundation pauses whenever an enemy of its owner stands near, even for a player's pin.
  if (locked !== null && foundations.underThreat(locked)) return false;
  if (locked !== null) return planLockedSite(plan, spacing, claims, repairs, locked, pinned !== null);

  const materials = new ConstructionMaterialResolver(plan, spacing, { confined: supply });
  const search = new BuilderSiteSearch(plan, spacing, claims, materials, foundations);
  if (mode !== undefined) {
    const planned = planRun(plan, spacing, claims, search, mode, idle, foundations);
    if (planned !== null) return planned;
    // Nothing of the kind is left to claim: the run is over and normal priorities resume.
    world.remove(e, BuildMode);
    dropAssignment(plan, claims);
  }
  for (let i = 0; i < REPAIR_ORDER.length; i++) {
    const kind = REPAIR_ORDER[i] as RepairKind;
    if (repairNearest(plan, spacing, repairs, claims, search.avoidSite, kind)) return true;
  }
  const site = search.nextSite();
  const planned =
    (site === null ? null : planOpenSite(plan, spacing, claims, materials, site)) ??
    planStaging(plan, spacing, claims, supply, search, idle, foundations);
  if (planned !== null) return planned;
  dropAssignment(plan, claims);
  return false;
}

/** The material of a pinned, bound or run site: chosen past the confinement, so its source is too. */
function orderedMaterials(plan: PlannerContext, spacing: PlannerSpacing): ConstructionMaterialResolver {
  return new ConstructionMaterialResolver(plan, spacing);
}

/** Work the site a player's pin or a workplace binding holds this builder to, or wait there. False
 *  when the site has no part for it: a finished segment waiting for its cells, or one another builder took. */
function planLockedSite(
  plan: PlannerContext,
  spacing: PlannerSpacing,
  claims: ConstructionTaskClaims,
  repairs: RepairCrews,
  site: Entity,
  pinned: boolean,
): boolean {
  if (segmentAwaitsClearance(plan, site)) {
    dropAssignment(plan, claims);
    return false;
  }
  stampAssignment(plan, claims, site, pinned);
  if (!holdSegment(plan, claims, site)) return false;
  // A player's pin chose the risk; a workplace binding waits out the attack like an automatic crew.
  const repairing = needsRepair(plan.world, site);
  if (repairing && (pinned || repairs.isSafe(site)) && startRepair(plan, spacing, site)) return true;
  const worked = !repairing && workAtSite(plan, spacing, claims, orderedMaterials(plan, spacing), site);
  if (!worked) waitAtSite(plan, spacing, site);
  return true;
}

/** Go on with the player's road or wall run; null once no site of its kind is left to claim. */
function planRun(
  plan: PlannerContext,
  spacing: PlannerSpacing,
  claims: ConstructionTaskClaims,
  search: BuilderSiteSearch,
  mode: BuildRunKind,
  idle: IdleStands,
  foundations: WallFoundationSafety,
): boolean | null {
  const { world, entity: e } = plan;
  const next =
    keptRunSite(plan, mode, world.tryGet(e, SiteAssignment)?.site, foundations) ??
    search.nearestRunSite(mode);
  if (next === null) return null;
  stampAssignment(plan, claims, next, true);
  if (!holdSegment(plan, claims, next)) return false;
  if (!workAtSite(plan, spacing, claims, orderedMaterials(plan, spacing), next)) {
    waitAtSite(plan, spacing, next);
    // A machine seat's run builder waiting there for material waits for the short idle beat, like one
    // standing ready in `planStaging`.
    if (waitsStillForMachine(world, e)) idle.stand(e, false, true);
  }
  return true;
}

/** Work an automatic builder's `site`, or wait at one it may finish; null when it has no part there. */
function planOpenSite(
  plan: PlannerContext,
  spacing: PlannerSpacing,
  claims: ConstructionTaskClaims,
  materials: ConstructionMaterialResolver,
  site: Entity,
): boolean | null {
  if (isSoloSite(plan.world, site)) {
    // A segment or road site is claimed before any hammer or delivery, so it has one builder.
    stampAssignment(plan, claims, site, false);
    if (!holdSegment(plan, claims, site)) return false;
    if (!workAtSite(plan, spacing, claims, materials, site)) waitAtSite(plan, spacing, site);
    return true;
  }
  if (workAtSite(plan, spacing, claims, materials, site)) {
    stampAssignment(plan, claims, site, false);
    return true;
  }
  if (!claims.hasFinishingRoom(site, plan.entity)) return null;
  stampAssignment(plan, claims, site, false);
  waitAtSite(plan, spacing, site);
  return true;
}

/**
 * Stand ready beside a site while none has a task: a builder has no other trade to fall back to, and one
 * that drifts off with the idle crowd pays the walk back for every delivery. One cut off by its signposts,
 * from its work or its seat, stands lost on the idle tail instead (null), whose cut-off check tells the
 * player and lifts the mark once the network reaches them.
 */
function planStaging(
  plan: PlannerContext,
  spacing: PlannerSpacing,
  claims: ConstructionTaskClaims,
  supply: SiteSupplyReach,
  search: BuilderSiteSearch,
  idle: IdleStands,
  foundations: WallFoundationSafety,
): boolean | null {
  const { world, ctx, entity: e } = plan;
  if (world.tryGet(e, LostWay)?.cutOff === true) return null;
  const site = search.stagingSite();
  if (site === null) return null;
  if (
    cutOffCheckDue(ctx, plan.owner) &&
    builderWorkBeyondReach(plan, spacing, claims, supply, foundations) !== null
  ) {
    return null;
  }
  stampAssignment(plan, claims, site, false);
  if (!holdSegment(plan, claims, site)) return false;
  waitAtSite(plan, spacing, site);
  // A machine seat's builder standing ready with no task waits for the short idle beat, or the cut-off
  // check tick, which runs the gate above.
  if (standsStillForMachine(world, e)) idle.stand(e, false, true);
  return true;
}

/** Whether a machine seat's builder holds still at its site with no walk and no clip but a pastime
 *  chat's, which runs on while it waits. */
function waitsStillForMachine(world: World, e: Entity): boolean {
  if (!ownedByMachine(world, e) || world.has(e, MoveGoal)) return false;
  return !world.has(e, CurrentAtomic) || (inPastimeChat(world, e) && chatAtomicRunning(world, e));
}

type RepairKind = 'gate' | 'building' | 'ship' | 'wall';

/** The order an automatic builder takes damaged structures in: a broken gate is the hole an attack walks
 *  through, so it goes first; a moored ship waits for the buildings (owner rule: mended like one). */
const REPAIR_ORDER: readonly RepairKind[] = ['gate', 'building', 'ship', 'wall'];

function repairKindOf(world: World, site: Entity): RepairKind {
  if (world.has(site, Vehicle)) return 'ship';
  const wall = world.tryGet(site, Palisade);
  if (wall === undefined) return 'building';
  return wall.gate !== null ? 'gate' : 'wall';
}

function repairSitesOf(targets: TargetCandidates, kind: RepairKind): InteractionCellIndex {
  switch (kind) {
    case 'building':
      return targets.repairSiteCells;
    case 'ship':
      return targets.shipRepairCells;
    case 'gate':
    case 'wall':
      return targets.wallRepairCells;
  }
}

/** Start a repair swing at the builder's own repair crew's site while it still qualifies, else at the
 *  nearest damaged one of `kind` that does. */
function repairNearest(
  plan: PlannerContext,
  spacing: PlannerSpacing,
  repairs: RepairCrews,
  claims: ConstructionTaskClaims,
  avoidSite: ((site: Entity) => boolean) | undefined,
  kind: RepairKind,
): boolean {
  const { world, entity: e, here, targets } = plan;
  const qualifies = (site: Entity): boolean =>
    repairKindOf(world, site) === kind &&
    needsRepair(world, site) &&
    repairs.isSafe(site) &&
    builderCanReach(plan, spacing, site) &&
    // Last: the first crew question of a pass scans every assignment in the world.
    repairs.hasRoom(site, e);
  const assigned = world.tryGet(e, SiteAssignment);
  const crewSite =
    assigned?.pinned === false && avoidSite?.(assigned.site) !== true && qualifies(assigned.site)
      ? assigned.site
      : null;
  const site =
    crewSite ??
    nearestBuilderSite(
      repairSitesOf(targets, kind),
      world,
      here,
      planRank(plan),
      plan.owner,
      plan.limit ?? undefined,
      avoidSite,
      qualifies,
    );
  if (site === null || !startRepair(plan, spacing, site)) return false;
  repairs.join(site, e);
  stampAssignment(plan, claims, site, false);
  return true;
}

/** The site a road or wall run keeps working: its current one while that is still an unfinished site of
 *  the run's kind on the builder's side that no other builder holds. Reach is not re-tested, like a pin. */
function keptRunSite(
  plan: PlannerContext,
  mode: BuildRunKind,
  site: Entity | undefined,
  foundations: WallFoundationSafety,
): Entity | null {
  const { world, entity: e } = plan;
  if (
    site === undefined ||
    !world.has(site, mode === 'roads' ? RoadSite : Palisade) ||
    !world.has(site, UnderConstruction) ||
    !onOwnSide(plan, site) ||
    !constructionSiteAvailableTo(world, site, e) ||
    segmentAwaitsClearance(plan, site) ||
    foundations.underThreat(site)
  ) {
    return null;
  }
  return site;
}

/** Take a wall segment's single-builder claim; an ordinary building always passes. A lost claim drops
 *  the assignment. */
function holdSegment(plan: PlannerContext, claims: ConstructionTaskClaims, site: Entity): boolean {
  if (claimSite(plan.world, site, plan.entity)) return true;
  dropAssignment(plan, claims);
  return false;
}

/** Leave crew membership, releasing any one-builder site claim before the assignment that anchors it. */
function dropAssignment(plan: PlannerContext, claims: ConstructionTaskClaims): void {
  claims.moveCrew(plan.world.tryGet(plan.entity, SiteAssignment)?.site, undefined);
  releaseSiteClaim(plan.world, plan.entity);
  plan.world.remove(plan.entity, SiteAssignment);
}

/** Run one useful task, preferring a first real hammer worker, then a missing-material fetch. */
function workAtSite(
  plan: PlannerContext,
  spacing: PlannerSpacing,
  claims: ConstructionTaskClaims,
  materials: ConstructionMaterialResolver,
  site: Entity,
): boolean {
  if (
    claims.hasHammerWork(site) &&
    !claims.hasHammerClaim(site) &&
    startHammer(plan, spacing, claims, site)
  ) {
    return true;
  }
  if (materials.fetch(site)) return true;
  return startHammer(plan, spacing, claims, site);
}

function startHammer(
  plan: PlannerContext,
  spacing: PlannerSpacing,
  claims: ConstructionTaskClaims,
  site: Entity,
): boolean {
  const { world, ctx, terrain, entity: e, here } = plan;
  if (!claims.hasHammerWork(site)) return false;
  const stand = claimWorkCell(world, terrain, e, here, site, spacing, planRank(plan));
  if (stand === null || !claims.claimHammer(site)) return false;
  const buildAtomic = isBuiltLikeHouse(world, site)
    ? BUILD_HOUSE_ATOMIC_ID
    : world.has(site, Palisade)
      ? BUILD_WALL_ATOMIC_ID
      : world.has(site, RoadSite)
        ? BUILD_ROAD_ATOMIC_ID
        : BUILD_HOUSE_ATOMIC_ID;
  atOrWalk(world, e, here, stand, () =>
    startAtomic(
      world,
      e,
      buildAtomic,
      { kind: 'construct', site },
      atomicDuration(ctx.content, plan.identity, buildAtomic),
      site,
    ),
  );
  return true;
}

function waitAtSite(plan: PlannerContext, spacing: PlannerSpacing, site: Entity): void {
  const { world, terrain, entity: e, here } = plan;
  const stand = claimWorkCell(world, terrain, e, here, site, spacing, planRank(plan));
  if (stand !== null) atOrWalk(world, e, here, stand, () => {});
}

function stampAssignment(
  plan: PlannerContext,
  claims: ConstructionTaskClaims,
  site: Entity,
  pinned: boolean,
): void {
  const { world, entity: e } = plan;
  const assigned = world.tryGet(e, SiteAssignment);
  claims.moveCrew(assigned?.site, site);
  if (assigned === undefined || assigned.site !== site || assigned.pinned !== pinned) {
    if (assigned?.site !== site) releaseSiteClaim(world, e);
    world.add(e, SiteAssignment, { site, pinned });
  }
}

/** The site `e`'s `assignBuilder` pin still holds it to: one on its side, unfinished or damaged. A road or
 *  wall run outranks the pin, since the player ordered it last. */
export function pinnedBuildSite(world: World, e: Entity): Entity | null {
  const assigned = world.tryGet(e, SiteAssignment);
  if (assigned?.pinned !== true || world.has(e, BuildMode)) return null;
  const site = assigned.site;
  if (!ownersCompatible(ownerOf(world, e), ownerOf(world, site))) return null;
  return world.has(site, UnderConstruction) || needsRepair(world, site) ? site : null;
}
