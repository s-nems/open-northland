import {
  ownerOf,
  ownersCompatible,
  Palisade,
  RoadSite,
  SiteAssignment,
  UnderConstruction,
} from '../../../../components/index.js';
import { ONE } from '../../../../core/fixed.js';
import type { Entity } from '../../../../ecs/world.js';
import type { NodeId } from '../../../../nav/terrain/index.js';
import { needsRepair } from '../../../economy/repair.js';
import { constructionSiteAvailableTo, isSoloSite, siteClaimHolder } from '../../../economy/site-claim.js';
import { type RouteRegions, routeRegions } from '../../../footprint/route-regions.js';
import { type RoadSitePlan, type RoadSiteRole, roadSitePlan } from '../../../roads/site-plan.js';
import type { NavigationLimit } from '../../../signposts/index.js';
import { type PlannerContext, planRank } from '../../planner/context.js';
import type { PlannerSpacing } from '../../planner/spacing.js';
import { FILED_STRIDE } from '../../targets/cell-index.js';
import {
  type InteractionCellIndex,
  interactionCell,
  nearestBuilderSite,
  QUALIFIES,
  unreachableSiteStand,
} from '../../targets/index.js';
import { unreachableGoalVeto } from '../../unreachable-goals.js';
import { soloSitesAwaitingSupply } from './awaiting-supply-sites.js';
import {
  type ConstructionTaskClaims,
  isPrioritizedSite,
  type SiteRanking,
} from './construction-task-claims.js';
import type { WallFoundationSafety } from './foundation-safety.js';
import { ConstructionMaterialResolver, type SiteSupplyReach } from './site-supply.js';

/** What a player's run builds: every road site, or every wall segment still to raise. */
export type BuildRunKind = 'roads' | 'walls';

/**
 * The sites one builder's plan may turn to of its own accord. A building site that offers it something
 * outranks every wall, and a wall every road, so a house starved of material does not stall the walls
 * (project rule); the best building site and the nearest wall task are found once per plan.
 */
export class BuilderSiteSearch {
  /** Whether the walk to a site's stand is already given up; undefined while no goal is. */
  readonly avoidSite: ((site: Entity) => boolean) | undefined;
  /** The site this builder's unpinned crew membership names. */
  private readonly crewSite: Entity | null;
  /** {@link crewSite} when a crew raises it, not a single builder. */
  private readonly crewBuilding: Entity | null;
  private readonly canStandAt: (site: Entity) => boolean;
  private readonly hasTask: (site: Entity) => boolean;
  /** Whether a building site has a part for this builder: hammering, a material fetch, or a wait for its
   *  last loads. */
  private readonly buildingAccepts = (site: Entity): boolean =>
    this.hasTask(site) || (this.claims.hasFinishingRoom(site, this.plan.entity) && this.canStandAt(site));

  private rankedBuilding: Entity | null | undefined;
  private wallTask: Entity | null | undefined;

  constructor(
    private readonly plan: PlannerContext,
    private readonly spacing: PlannerSpacing,
    private readonly claims: ConstructionTaskClaims,
    private readonly materials: ConstructionMaterialResolver,
    private readonly foundations: WallFoundationSafety,
  ) {
    const { world, entity: e } = plan;
    this.avoidSite = givenUpStands(plan);
    this.canStandAt = standableSite(plan, spacing, plan.limit, foundations);
    this.hasTask = siteHasTask(claims, materials, this.canStandAt);
    const assigned = world.tryGet(e, SiteAssignment);
    this.crewSite =
      assigned?.pinned === false && this.avoidSite?.(assigned.site) !== true ? assigned.site : null;
    this.crewBuilding = this.crewSite !== null && !isSoloSite(world, this.crewSite) ? this.crewSite : null;
  }

  /** The nearest site of the player's run. The run is an order, like a pin: it goes on past the signpost
   *  area, to any site the builder can walk to. */
  nearestRunSite(mode: BuildRunKind): Entity | null {
    const { targets } = this.plan;
    const standable = standableSite(this.plan, this.spacing, null, this.foundations);
    return mode === 'roads'
      ? this.pickRoad(targets.roadSiteCells, standable, null)
      : this.nearestSite(targets.wallSiteCells, standable, null);
  }

  /** The site with a task for this builder: its own one-builder site while it has one and its turn, the
   *  best building site, else a wall, else a road. */
  nextSite(): Entity | null {
    const { crewSite, crewBuilding, claims, materials, plan } = this;
    if (crewSite !== null && crewBuilding === null && this.hasTask(crewSite) && this.inTurn(crewSite)) {
      return crewSite;
    }
    return (
      this.nextBuilding() ??
      this.nearestWallTask() ??
      (claims.roadMayHaveTask(materials.canSource, plan.owner)
        ? this.pickRoad(plan.targets.roadSiteCells, this.hasTask)
        : null)
    );
  }

  /** The best building site, or the one this builder is the last hand at: it stays while that site has a
   *  task, so a site is never left for a fuller one, unless it has no step to hammer and the site it would
   *  go to has nobody, or the player prioritized that site over its own. */
  private nextBuilding(): Entity | null {
    const { crewBuilding, claims, plan } = this;
    const lastHand =
      crewBuilding !== null && claims.crewSize(crewBuilding) <= 1 && this.buildingAccepts(crewBuilding);
    const best = this.bestBuildingSite();
    if (!lastHand || best === crewBuilding) return best;
    const leaves =
      best !== null &&
      ((claims.crewSize(best) === 0 && !claims.hasHammerWork(crewBuilding)) ||
        (isPrioritizedSite(plan.world, best) && !isPrioritizedSite(plan.world, crewBuilding)));
    return leaves ? best : crewBuilding;
  }

  /**
   * Where the next task will appear: a site with a delivery already walking in, else the current crew site,
   * else the nearest. Only a road site with stone on the way is waited at: waiting claims the site, and a
   * claimed site is one a neighbour's finishing stone cannot pave and a supplied builder must pass over.
   */
  stagingSite(): Entity | null {
    const { world, ctx, terrain, supply } = this.plan;
    const inbound = this.nearestInTurn(
      (site) => supply.hasInbound(site) && this.canStandAt(site),
      () => soloSitesAwaitingSupply(world, ctx, terrain, supply.inbound, 'wall'),
      () => soloSitesAwaitingSupply(world, ctx, terrain, supply.inbound, 'road'),
    );
    if (inbound !== null) return inbound;
    const { crewSite } = this;
    if (
      crewSite !== null &&
      !world.has(crewSite, RoadSite) &&
      this.canStandAt(crewSite) &&
      this.inTurn(crewSite)
    ) {
      return crewSite;
    }
    return this.nearestInTurn(
      this.canStandAt,
      () => this.plan.targets.wallSiteCells,
      () => null,
    );
  }

  private nearestSite(
    sites: InteractionCellIndex,
    accepts: (site: Entity) => boolean,
    limit = this.plan.limit,
  ): Entity | null {
    const { world, here, owner } = this.plan;
    return nearestBuilderSite(
      sites,
      world,
      here,
      planRank(this.plan),
      owner,
      limit ?? undefined,
      this.avoidSite,
      accepts,
    );
  }

  /** A road site's stone paves its pending neighbours too, so a builder takes its own claim or the nearest
   *  site of the owner's stone plan, a planned filler or a spare one only while no better one is its to
   *  take, one beside an unclaimed stocked site only when nothing else is, and never one a claim paves. */
  private pickRoad(
    sites: InteractionCellIndex,
    accepts: (site: Entity) => boolean,
    limit = this.plan.limit,
  ): Entity | null {
    const { world, ctx, terrain, entity: e, owner: builderOwner } = this.plan;
    const plans = new Map<number | undefined, RoadSitePlan>();
    const planOf = (owner: number | undefined): RoadSitePlan => {
      let held = plans.get(owner);
      if (held === undefined) {
        held = roadSitePlan(world, terrain, owner, ctx.tick);
        plans.set(owner, held);
      }
      return held;
    };
    // An owned builder takes its owner's sites and unowned ones; an unowned one takes every owner's.
    const offered = (role: RoadSiteRole): boolean =>
      builderOwner === undefined || planOf(builderOwner).has(role) || planOf(undefined).has(role);
    const tier = (role: RoadSiteRole): Entity | null =>
      offered(role)
        ? this.nearestSite(
            sites,
            (site) => planOf(ownerOf(world, site)).is(site, role) && accepts(site),
            limit,
          )
        : null;
    return (
      this.nearestSite(
        sites,
        (site) =>
          (siteClaimHolder(world, site) === e || planOf(ownerOf(world, site)).is(site, 'build')) &&
          accepts(site),
        limit,
      ) ??
      tier('filler') ??
      tier('spare') ??
      tier('waiting')
    );
  }

  /** Building sites are taken by tier, then distance, the crew site winning ties, so a crew holds together
   *  between equally ranked sites instead of re-ranking every time one hammer atomic completes. */
  private bestBuildingSite(): Entity | null {
    if (this.rankedBuilding === undefined) {
      const { entity: e, here, owner, limit, targets } = this.plan;
      this.rankedBuilding = rankedBuildingSite(
        this.claims.rankBuildingSites(owner, targets.constructionSites, e, this.crewBuilding),
        this.crewBuilding,
        this.buildingAccepts,
        (sites, accepts) =>
          targets.constructionSiteCells.nearestAmong(
            sites,
            sites.length,
            here,
            planRank(this.plan),
            (site) => (this.avoidSite?.(site) !== true && accepts(site) ? QUALIFIES : null),
            limit ?? undefined,
          )?.entity ?? null,
      );
    }
    return this.rankedBuilding;
  }

  private nearestWallTask(): Entity | null {
    if (this.wallTask === undefined) {
      this.wallTask = this.claims.wallMayHaveTask(
        this.materials.canSource,
        (site) => !this.foundations.underThreat(site),
      )
        ? this.nearestSite(this.plan.targets.wallSiteCells, this.hasTask)
        : null;
    }
    return this.wallTask;
  }

  private wallsWait(): boolean {
    return this.bestBuildingSite() !== null;
  }

  private roadsWait(): boolean {
    return this.wallsWait() || this.nearestWallTask() !== null;
  }

  private inTurn(site: Entity): boolean {
    const { world } = this.plan;
    if (world.has(site, RoadSite)) return !this.roadsWait();
    return !world.has(site, Palisade) || !this.wallsWait();
  }

  /** The nearest site that `accepts`, buildings first, then walls and roads in their turn. `walls` and
   *  `roads` narrow the sites to those that can pass, null for none: while every site waits for material,
   *  an idle builder would otherwise weigh them all on each plan. */
  private nearestInTurn(
    accepts: (site: Entity) => boolean,
    walls: () => InteractionCellIndex | null,
    roads: () => InteractionCellIndex | null,
  ): Entity | null {
    const building = this.nearestSite(this.plan.targets.constructionSiteCells, accepts);
    if (building !== null || this.wallsWait()) return building;
    const wallCandidates = walls();
    const wall = wallCandidates === null ? null : this.nearestSite(wallCandidates, accepts);
    if (wall !== null || this.roadsWait()) return wall;
    const roadCandidates = roads();
    return roadCandidates === null ? null : this.pickRoad(roadCandidates, accepts);
  }
}

/** The veto on sites whose stand the plan's settler has given up walking to; undefined while none is. */
function givenUpStands(plan: PlannerContext): ((site: Entity) => boolean) | undefined {
  const { world, ctx, terrain, entity: e, here, targets } = plan;
  return unreachableSiteStand(
    world,
    ctx,
    terrain,
    targets.yard.blocked,
    here,
    unreachableGoalVeto(world, ctx, e),
  );
}

/**
 * The stand the signposts keep a builder from: no site within its confinement gives it a task, but a
 * site beyond the confinement would if none held it. The stand is at that site, so the mark points where
 * the builder cannot get to. Null when no such site waits, when some site in reach has a task, whoever
 * holds it, or when every site in reach only lacks material: a builder minds its own signpost network
 * alone, and material it holds nowhere in that network is the site's shortage note to report, never a
 * lost builder (owner ruling). A source on another landmass is no source: no signpost reaches across
 * water. Original behavior, unconfirmed against the running original: the builder plans the walk to a
 * site beyond its posts anyway and stands lost once its guided pathfinder has failed. Approximation: this
 * planner never plans past the confinement, so the cut-off check asks a pick past the signpost and
 * goods-search gates instead, on its cadence, once per builder and pass.
 */
export function builderWorkBeyondReach(
  plan: PlannerContext,
  spacing: PlannerSpacing,
  claims: ConstructionTaskClaims,
  supply: SiteSupplyReach,
  foundations: WallFoundationSafety,
): NodeId | null {
  if (plan.limit === null) return null;
  const memo = supply.beyondReachByBuilder.get(plan.entity);
  if (memo !== undefined) return memo;
  const beyond = findWorkBeyondReach(plan, spacing, claims, supply, foundations);
  supply.beyondReachByBuilder.set(plan.entity, beyond);
  return beyond;
}

function findWorkBeyondReach(
  plan: PlannerContext,
  spacing: PlannerSpacing,
  claims: ConstructionTaskClaims,
  supply: SiteSupplyReach,
  foundations: WallFoundationSafety,
): NodeId | null {
  const { world, ctx, terrain, here } = plan;
  const avoidSite = givenUpStands(plan);
  // The unconfined pick below names work beyond reach only at a site out of reach on this landmass.
  if (!anySiteBeyondReach(plan, spacing)) return null;
  const confined = new ConstructionMaterialResolver(plan, spacing, { confined: supply });
  if (anyTaskSite(plan, spacing, claims, confined, avoidSite, foundations) !== null) return null;
  const free: PlannerContext = { ...plan, limit: null };
  const landmass = terrain.componentOf(here);
  const ashore = new ConstructionMaterialResolver(free, spacing, {
    anywhere: true,
    rejectSource: (cell) => terrain.componentOf(cell) !== landmass,
  });
  const site = anyTaskSite(free, spacing, claims, ashore, avoidSite, foundations);
  // A site in reach with no confined task is one whose material alone lies beyond the signposts.
  if (site === null || builderCanReach(plan, spacing, site)) return null;
  return interactionCell(world, ctx, terrain, site, here);
}

/** Whether a site of the builder's side, of any kind, has a work cell on the builder's landmass and none it
 *  may reach within its confinement: the only site an unconfined pick can stand at that lies out of reach. */
function anySiteBeyondReach(plan: PlannerContext, spacing: PlannerSpacing): boolean {
  const { terrain, here, targets, owner } = plan;
  if (owner === undefined) return true;
  const landmass = terrain.componentOf(here);
  for (const sites of [targets.constructionSiteCells, targets.wallSiteCells, targets.roadSiteCells]) {
    const filed = sites.filedOnSide(owner);
    for (let i = 0; i < filed.length; i += FILED_STRIDE) {
      const site = filed[i] as Entity;
      if (!onOwnSide(plan, site) || builderCanReach(plan, spacing, site)) continue;
      if (spacing.workCells(site).some((cell: NodeId) => terrain.componentOf(cell) === landmass)) return true;
    }
  }
  return false;
}

/** The nearest site within `plan.limit` that gives this builder a task from `materials`, in the order the
 *  ladder takes them: buildings, then walls, then roads. */
function anyTaskSite(
  plan: PlannerContext,
  spacing: PlannerSpacing,
  claims: ConstructionTaskClaims,
  materials: ConstructionMaterialResolver,
  avoidSite: ((site: Entity) => boolean) | undefined,
  foundations: WallFoundationSafety,
): Entity | null {
  const { world, here, targets, owner, limit } = plan;
  const hasTask = siteHasTask(claims, materials, standableSite(plan, spacing, limit, foundations));
  const found = (sites: InteractionCellIndex): Entity | null =>
    nearestBuilderSite(sites, world, here, planRank(plan), owner, limit ?? undefined, avoidSite, hasTask);
  return (
    found(targets.constructionSiteCells) ??
    (claims.wallMayHaveTask(materials.canSource, (site) => !foundations.underThreat(site))
      ? found(targets.wallSiteCells)
      : null) ??
    (claims.roadMayHaveTask(materials.canSource, owner) ? found(targets.roadSiteCells) : null)
  );
}

/** The building site of the highest rank that `accepts` this builder, the nearest within a rank and
 *  the builder's own `crewSite` first among equals. `nearestAmong` searches the sites of one rank, which
 *  hold every site such a search could pick. */
function rankedBuildingSite(
  ranking: SiteRanking,
  crewSite: Entity | null,
  accepts: (site: Entity) => boolean,
  nearestAmong: (sites: readonly Entity[], accepts: (site: Entity) => boolean) => Entity | null,
): Entity | null {
  const { sitesByTier, watchedTier } = ranking;
  for (let tier = sitesByTier.length - 1; tier >= 0; tier--) {
    const sites = sitesByTier[tier];
    if (sites === undefined || sites.length === 0) continue;
    if (crewSite !== null && watchedTier === tier && accepts(crewSite)) return crewSite;
    const site = nearestAmong(sites, accepts);
    if (site !== null) return site;
  }
  return null;
}

/** An unfinished site this builder may stand at within `limit`. A damaged upgrade site is mended before its
 *  upgrade goes on, and only by a repair crew, so an automatic builder never hammers the upgrade of a
 *  building still under attack. */
function standableSite(
  plan: PlannerContext,
  spacing: PlannerSpacing,
  limit: NavigationLimit | null,
  foundations: WallFoundationSafety,
): (site: Entity) => boolean {
  const { world, entity: e } = plan;
  return (site) =>
    world.has(site, UnderConstruction) &&
    !needsRepair(world, site) &&
    constructionSiteAvailableTo(world, site, e) &&
    !segmentAwaitsClearance(plan, site) &&
    !foundations.underThreat(site) &&
    builderCanReach(plan, spacing, site, limit);
}

/** A site with hammering or a material fetch for this builder that it can stand at. The pass-memoized
 *  work checks run before the reach test, the costlier per site. */
function siteHasTask(
  claims: ConstructionTaskClaims,
  materials: ConstructionMaterialResolver,
  canStandAt: (site: Entity) => boolean,
): (site: Entity) => boolean {
  return (site) => (claims.hasHammerWork(site) || materials.has(site)) && canStandAt(site);
}

/** A hammered segment has no work left: it stands once no traveller is on its cells, and its claim holds
 *  until then without the builder. */
export function segmentAwaitsClearance(plan: PlannerContext, site: Entity): boolean {
  const labor = plan.world.tryGet(site, UnderConstruction)?.labor;
  return labor !== undefined && labor >= ONE && plan.world.has(site, Palisade);
}

/** Whether `site` is still on the builder's side; a script can hand it away. */
export function onOwnSide(plan: PlannerContext, site: Entity): boolean {
  return ownersCompatible(plan.owner, ownerOf(plan.world, site));
}

/** Ownership, confinement to `limit` and a perimeter cell on the builder's landmass that no structure
 *  seals off from it, such as a wall segment left in a pocket between finished walls and the shore. */
export function builderCanReach(
  plan: PlannerContext,
  spacing: PlannerSpacing,
  site: Entity,
  limit: NavigationLimit | null = plan.limit,
): boolean {
  const { world, ctx, terrain, here } = plan;
  if (!onOwnSide(plan, site)) return false;
  const component = terrain.componentOf(here);
  const cells = spacing.workCells(site);
  let regions: RouteRegions | undefined;
  // A plain loop: an idle builder asks this of every site, and a closure per ask adds up.
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i] as NodeId;
    if (terrain.componentOf(cell) !== component || (limit !== null && !limit.allowsNode(cell))) continue;
    regions ??= routeRegions(world, ctx, terrain);
    if (!regions.unroutable(here, cell)) return true;
  }
  return false;
}
