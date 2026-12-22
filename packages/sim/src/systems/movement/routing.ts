import {
  combatEnemyMask,
  Engagement,
  EVERY_PLAYER,
  Fleeing,
  hostileMaskOf,
  hostilePlayerMasks,
  MoveGoal,
  Obstructed,
  Owner,
  PathFollow,
  PathRequest,
  PathRoute,
  Person,
  PlayerOrder,
  Position,
  pathFollowRecord,
  pathLegTicks,
  type RouteStops,
  StandIn,
  Stranded,
  stopPoint,
  stopX,
  stopY,
  WalkFacing,
} from '../../components/index.js';
import { type Fixed, fx, ZERO } from '../../core/fixed.js';
import { stepCache } from '../../ecs/step-caches.js';
import type { Entity, World } from '../../ecs/world.js';
import type { BlockOverlay } from '../../nav/block-overlay.js';
import { positionXOfNode, positionYOfNode } from '../../nav/halfcell.js';
import { nearestUnblockedNode } from '../../nav/nearest.js';
import {
  ClusterRegions,
  type CorridorBodies,
  CorridorRoutes,
  findPath,
  findPathUntil,
  isLongCorridorWalk,
  type NodeStops,
  POCKET_PROBE_MAX_EXPLORED,
  RACE_SLICE_EXPLORED,
  SealedPockets,
  type SearchStats,
  straightenColumnSteps,
} from '../../nav/pathfinding/index.js';
import type { NodeId, TerrainGraph, Traversal } from '../../nav/terrain/index.js';
import { ROW_STEP, worldDistance, worldX } from '../../nav/world-metric.js';
import type { System, SystemContext } from '../context.js';
import { buildingDoorwayNodes } from '../footprint/index.js';
import { ROUTE_REGION_POCKET_CAP, type RouteRegions, routeRegions } from '../footprint/route-regions.js';
import { type WalkBlockMask, walkBlockMask } from '../footprint/walk-block-mask.js';
import { routeFound } from '../settlers/lost-way.js';
import { isValidNodeId } from '../spatial/nodes.js';
import { attackMoveBlocks } from './attack-move-blocks.js';
import { type ChaseAsk, ChaseStands, chasedUnitNode } from './chase-route.js';
import {
  ColliderWalkBlocks,
  hasBodyCollision,
  type UnitWalkBlocks,
  unitWalkBlocks,
} from './collision/index.js';
import { GroupReachability } from './group-reachability.js';
import { GroupRoutes, type LiveBand, SHARED_ROUTE_MIN_NODES } from './group-routes.js';
import { liveBandKey, liveBandRoutes } from './live-band-routes.js';
import { dropPath, liveStepEnd, restartLeg } from './nav-state.js';
import { grindStartCell, routeStartCell } from './route-start.js';
import { settlerTraversal } from './traversal.js';
import { beginWalkTurn } from './turning.js';

/**
 * The pathfinder's per-tick work budget, in A*-settled nodes: what search time is proportional to.
 * Autonomous walks share this budget. Player orders drain in their application tick, borrowing nearby
 * routes where possible. Approximation: a tick-time guard, not data-pinned.
 */
const PATHFINDING_NODE_BUDGET_PER_TICK = 16384;

/**
 * The goal side's race slice once the tick's budget is spent, when only player orders still route. Past
 * the budget a settle count cuts nobody, so these searches trade the cost of refuting a sealed goal
 * (the forward side floods four times the pocket's size) for a long open route's (a quarter of its
 * remainder in goal-side settles rather than all of it). Authored.
 */
const OVER_BUDGET_GOAL_SLICE_EXPLORED = RACE_SLICE_EXPLORED / 4;

/**
 * The forward settles after which a map-wide land search hands its walk to the corridor search. Authored
 * from a replay of two late sessions' walks: the 60 ghost walks under 16 columns that passed it kept their
 * route in the corridor, the dearest at a fifth of its settles.
 */
const CORRIDOR_HANDOVER_SETTLES = 2048;

/**
 * {@link CORRIDOR_HANDOVER_SETTLES} for a collider's walk long enough for the corridor to pay from its
 * first settle: past the pocket probes, which answer a goal bodies seal off or stand on. Authored.
 */
const LONG_WALK_HANDOVER_SETTLES = 512;

// An open route region stands in for the search's pocket probe, which it must therefore outgrow.
if (ROUTE_REGION_POCKET_CAP < POCKET_PROBE_MAX_EXPLORED) {
  throw new Error('the route region cap must cover the pocket probe');
}

/**
 * Drains pending path requests into followable paths, lowest entity id first until the tick's node budget
 * is spent; player orders still route after it is spent. A route that cannot be found flags the request
 * for the planner rather than retrying silently.
 */
export const pathfindingSystem: System = (world, ctx) => {
  const terrain = ctx.terrain;
  if (terrain === undefined) return; // mapless sim: nothing to route over
  drainPathRequests(world, ctx, terrain, PATHFINDING_NODE_BUDGET_PER_TICK);
};

/**
 * One world's request-serving state, emptied at each drain so no view or claim is read past its tick
 * (the last context stays referenced until the next drain). Kept per world so a routing tick
 * reuses its maps instead of minting them; the group helpers are built fresh, and only by a drain that
 * serves a group order.
 */
class PathDrain {
  // Walk-block overlays, built lazily so only a tick that actually routes pays for them. The standing-unit
  // stamp applies only to a requester that itself collides: a ghost walks through bodies, and detouring it
  // would break the economy's exact node-coincidence walks. Only posts at war with the requester's player
  // block it; player -1 keys an unowned collider, which every post blocks.
  // `dynamic` is the mask's levelled view, which skips the per-read level check; each request levels it
  // once before reading it, since the previous request's writes may have moved the version.
  mask: WalkBlockMask | undefined;
  private dynamic: BlockOverlay | undefined;
  private units: UnitWalkBlocks | undefined;
  private regions: RouteRegions | undefined;
  private hostile: readonly number[] | undefined;
  private readonly bodiesByPlayer = new Map<number, ColliderWalkBlocks>();
  private readonly marchingBodiesByPlayer = new Map<number, ColliderWalkBlocks>();
  private readonly besideTargetsByPlayer = new Map<number, ColliderWalkBlocks>();
  private readonly marchingBesideTargetsByPlayer = new Map<number, ColliderWalkBlocks>();
  private readonly occupiedViews = new Map<BlockOverlay, BlockOverlay>();
  /** Goal stand-ins already handed out this tick, so two walkers aimed at one crowded node fan out to
   *  different free nodes instead of both claiming the same one. */
  readonly claimedStandIns = new Set<NodeId>();
  private groupRoutes: GroupRoutes | undefined;
  private groupReachability: GroupReachability | undefined;
  readonly spent: SearchStats = { explored: 0 };
  /** A meeting attempt's settles, added to {@link spent} only when the attempt answers its request. */
  private readonly attempt: SearchStats = { explored: 0 };
  /** The goal-side race slice of the request being served. */
  goalSlice = RACE_SLICE_EXPLORED;
  /** Each player's sealed goals, held across drains: a refusal is proved against the asking overlay. An
   *  attack-move plans for closed enemy gates, so its walls differ from an ordinary walk's. */
  private readonly pocketsByPlayer = new Map<number, SealedPockets>();
  private readonly marchingPocketsByPlayer = new Map<number, SealedPockets>();
  /** The corridor search under the structure mask, held across drains with its cluster regions. */
  private corridors: CorridorRoutes | undefined;
  private chases: ChaseStands | undefined;
  /** Whether {@link chases} was begun for this drain. */
  private chasesBegun = false;

  constructor(
    private readonly world: World,
    private ctx: SystemContext,
    private terrain: TerrainGraph,
  ) {}

  begin(ctx: SystemContext, terrain: TerrainGraph): void {
    this.ctx = ctx;
    if (terrain !== this.terrain) {
      this.pocketsByPlayer.clear();
      this.marchingPocketsByPlayer.clear();
    }
    this.terrain = terrain;
    this.reset();
  }

  /** The sealed goals `player`'s walkers found, -1 for an unowned walker's. */
  private pocketsOf(player: number, marching: boolean): SealedPockets {
    const byPlayer = marching ? this.marchingPocketsByPlayer : this.pocketsByPlayer;
    let pockets = byPlayer.get(player);
    if (pockets === undefined) {
      pockets = new SealedPockets(this.terrain);
      byPlayer.set(player, pockets);
    }
    return pockets;
  }

  /** Drops every view and claim the drain built, so the next drain starts as a fresh one would. */
  reset(): void {
    this.spent.explored = 0;
    this.goalSlice = RACE_SLICE_EXPLORED;
    this.mask = undefined;
    this.dynamic = undefined;
    this.units = undefined;
    this.regions = undefined;
    this.hostile = undefined;
    // Only the filled ones: a long-lived map or set allocates a fresh table on every clear, in the old
    // generation, even when empty.
    if (this.bodiesByPlayer.size > 0) this.bodiesByPlayer.clear();
    if (this.marchingBodiesByPlayer.size > 0) this.marchingBodiesByPlayer.clear();
    if (this.besideTargetsByPlayer.size > 0) this.besideTargetsByPlayer.clear();
    if (this.occupiedViews.size > 0) this.occupiedViews.clear();
    if (this.marchingBesideTargetsByPlayer.size > 0) this.marchingBesideTargetsByPlayer.clear();
    if (this.claimedStandIns.size > 0) this.claimedStandIns.clear();
    this.chasesBegun = false;
    this.groupRoutes = undefined;
    this.groupReachability = undefined;
  }

  dynamicOnly(): BlockOverlay {
    if (this.dynamic === undefined) {
      this.mask = walkBlockMask(this.world, this.ctx, this.terrain);
      this.dynamic = this.mask.levelled();
    }
    return this.dynamic;
  }

  /**
   * Whether the structures alone leave `goal` in a region too large for the search's pocket probe to
   * exhaust, which lets a search under exactly that overlay skip the probe. A label is a pure function
   * of terrain and overlay, so the settles the skip saves are the same on every client.
   */
  goalOutgrowsProbe(goal: NodeId): boolean {
    this.regions ??= routeRegions(this.world, this.ctx, this.terrain);
    return this.regions.outgrowsPocketCap(goal);
  }

  /**
   * Whether the structures alone prove `goal` out of reach from `start`: one of them sits in a sealed
   * pocket the other is outside. A proof under every overlay that only adds blocks to the structures,
   * such as a collider's standing bodies.
   */
  sealedApart(start: NodeId, goal: NodeId): boolean {
    this.regions ??= routeRegions(this.world, this.ctx, this.terrain);
    return this.regions.unroutable(start, goal);
  }

  private unitBlocks(): UnitWalkBlocks {
    this.units ??= unitWalkBlocks(this.world, this.ctx.content, this.terrain);
    return this.units;
  }

  private hostileMasks(): readonly number[] {
    this.hostile ??= hostilePlayerMasks(this.world);
    return this.hostile;
  }

  blockedFor(player: number, structures: BlockOverlay, marching: boolean): ColliderWalkBlocks {
    const views = marching ? this.marchingBodiesByPlayer : this.bodiesByPlayer;
    let view = views.get(player);
    if (view === undefined) {
      view = new ColliderWalkBlocks(
        structures,
        this.unitBlocks(),
        hostileMaskOf(this.hostileMasks(), player),
      );
      views.set(player, view);
    }
    return view;
  }

  /** The bodies `player` cannot fight its way through: the hostile ones it does not fight itself, as a
   *  side that holds it an enemy it holds a friend, or one a lobby peace binds it to. */
  besideTargetsFor(player: number, structures: BlockOverlay, marching: boolean): ColliderWalkBlocks {
    const views = marching ? this.marchingBesideTargetsByPlayer : this.besideTargetsByPlayer;
    let view = views.get(player);
    if (view === undefined) {
      const passable = hostileMaskOf(this.hostileMasks(), player) & ~combatEnemyMask(this.world, player);
      view = new ColliderWalkBlocks(structures, this.unitBlocks(), passable);
      views.set(player, view);
    }
    return view;
  }

  /** Every post, whoever stands there: a walker passes its own side and its allies but never stops on them. */
  occupied(structures: BlockOverlay): BlockOverlay {
    let view = this.occupiedViews.get(structures);
    if (view === undefined) {
      view = new ColliderWalkBlocks(structures, this.unitBlocks(), EVERY_PLAYER);
      this.occupiedViews.set(structures, view);
    }
    return view;
  }

  /** The drain's chase routing, begun on its first chase. */
  chaseStands(requests: readonly Entity[]): ChaseStands {
    if (this.chases === undefined || this.chases.terrain !== this.terrain) {
      this.chases = new ChaseStands(this.terrain);
    }
    if (!this.chasesBegun) {
      this.chasesBegun = true;
      this.chases.begin({
        world: this.world,
        content: this.ctx.content,
        requests,
        standIns: this.claimedStandIns,
        doorways: buildingDoorwayNodes(this.world, this.ctx, this.terrain),
      });
    }
    return this.chases;
  }

  /** Readies the group route cache for a group request under the mask's current version. */
  refreshGroup(): void {
    if (this.mask === undefined) return;
    this.groupRoutes ??= new GroupRoutes(this.terrain);
    this.groupRoutes.refresh(this.mask.version);
  }

  /**
   * A route for `e` from `start` to `goal` under `overlay`. A group member's is refused at once by a region
   * the group already found sealed, borrowed from a neighbour, or searched, a searched answer kept for the
   * rest of the group. A land refusal is proved through the sealed goals of `player`'s march or walk.
   */
  routeUnder(
    overlay: BlockOverlay,
    start: NodeId,
    goal: NodeId,
    group: boolean,
    player: number,
    marching: boolean,
    traversal: Traversal,
    goalOpen: boolean,
    liveBand?: LiveBand,
  ): NodeId[] | null {
    const { mask, spent } = this;
    if (group && mask !== undefined) {
      this.groupReachability ??= new GroupReachability(this.terrain);
      if (this.groupReachability.unreachable(mask, overlay, start, goal)) return null;
    }
    const groupRoutes = group ? this.groupRoutes : undefined;
    const borrowed = groupRoutes === undefined ? null : groupRoutes.borrow(overlay, start, goal, spent);
    if (borrowed !== null) return borrowed;
    // A member no route served still ends its own search on the first shared route it settles a node of,
    // on a walk long enough to share: a short one costs little alone and would only gain a detour.
    const meets = groupRoutes !== undefined && farApart(this.terrain, start, goal);
    if (meets && liveBand !== undefined) groupRoutes.offerLive(overlay, liveBand);
    const band = liveBand?.key;
    const stops = meets ? (groupRoutes.meetingStops(overlay, goal, band) ?? undefined) : undefined;
    const pockets = this.pocketsOf(player, marching);
    const path =
      stops === undefined || groupRoutes === undefined
        ? this.ownRoute(pockets, overlay, start, goal, traversal, goalOpen)
        : this.meetingRoute(groupRoutes, pockets, overlay, start, goal, traversal, goalOpen, stops, band);
    // Only a searched or followed route is offered: offering borrowed ones grows the list each member tries.
    if (path !== null && groupRoutes !== undefined) groupRoutes.offer(overlay, path);
    if (path === null && group && mask !== undefined && !overlay.has(goal)) {
      this.groupReachability ??= new GroupReachability(this.terrain);
      this.groupReachability.rememberFailure(mask, overlay, start, goal);
    }
    return path;
  }

  /**
   * A member's search ending on the first node of a shared route by `goal` it settles, followed from there.
   * A remembered sealed goal refuses that search at the plain search's charge, so a search that met a route
   * it then failed to follow off charges nothing: a sealed goal then costs its own search's settles alone
   * on every client, whether or not it remembers the seal.
   */
  private meetingRoute(
    groupRoutes: GroupRoutes,
    pockets: SealedPockets,
    overlay: BlockOverlay,
    start: NodeId,
    goal: NodeId,
    traversal: Traversal,
    goalOpen: boolean,
    stops: NodeStops,
    band: number | undefined,
  ): NodeId[] | null {
    const { attempt, spent } = this;
    attempt.explored = 0;
    const onto = resolvePath(
      pockets,
      start,
      goal,
      overlay,
      attempt,
      traversal,
      this.goalSlice,
      goalOpen,
      stops,
    );
    const met = onto !== null && onto.at(-1) !== goal;
    const answer = met ? groupRoutes.followMeeting(overlay, onto, goal, attempt, band) : onto;
    if (!met || answer !== null) {
      spent.explored += attempt.explored;
      return answer;
    }
    return this.ownRoute(pockets, overlay, start, goal, traversal, goalOpen);
  }

  /**
   * A request's own search to its goal. A long ghost walk takes the corridor at once. Any other land walk
   * under the structures, a collider's bodies included, starts map-wide, where a near goal or a small
   * sealed pocket answers in a few settles, and hands over to the corridor after
   * {@link CORRIDOR_HANDOVER_SETTLES}. The corridor's refusal is exact; with no verdict from it the
   * map-wide search runs to its end.
   */
  private ownRoute(
    pockets: SealedPockets,
    overlay: BlockOverlay,
    start: NodeId,
    goal: NodeId,
    traversal: Traversal,
    goalOpen: boolean,
  ): NodeId[] | null {
    const { spent, goalSlice } = this;
    const mask = this.corridorMaskUnder(overlay, start, goal, traversal);
    if (mask === null)
      return resolvePath(pockets, start, goal, overlay, spent, traversal, goalSlice, goalOpen);
    const long = isLongCorridorWalk(this.terrain, start, goal);
    const bodies = corridorBodiesOf(overlay);
    if (bodies === undefined && long) {
      const routed = this.corridorsOver(mask).find(start, goal, spent);
      if (routed !== null) return routed === 'unreachable' ? null : routed;
      return resolvePath(pockets, start, goal, overlay, spent, traversal, goalSlice, goalOpen);
    }
    // Not through the remembered pockets: what a client remembers must not move what a request charges.
    const near = findPathUntil(
      this.terrain,
      start,
      goal,
      overlay,
      spent,
      traversal,
      goalSlice,
      goalOpen,
      long ? LONG_WALK_HANDOVER_SETTLES : CORRIDOR_HANDOVER_SETTLES,
    );
    if (near !== 'aborted') return near;
    const handed = this.corridorsOver(mask).find(start, goal, spent, bodies);
    if (handed !== null) return handed === 'unreachable' ? null : handed;
    return resolvePath(pockets, start, goal, overlay, spent, traversal, goalSlice, goalOpen);
  }

  /**
   * The structure mask a land walk between two lattice nodes under `overlay` takes the corridor search
   * under, when `overlay` is that mask alone or with standing bodies beside it; null for any other walk.
   * A collider's bodies move without the cluster regions following, so the regions stay the mask's and
   * only the node search inside the corridor keeps off the bodies.
   */
  private corridorMaskUnder(
    overlay: BlockOverlay,
    start: NodeId,
    goal: NodeId,
    traversal: Traversal,
  ): WalkBlockMask | null {
    const { mask, terrain, dynamic } = this;
    if (mask === undefined || dynamic === undefined || traversal !== 'land') return null;
    if (overlay !== dynamic && !(overlay instanceof ColliderWalkBlocks && overlay.over(dynamic))) return null;
    if (!isValidNodeId(terrain, start) || !isValidNodeId(terrain, goal)) return null;
    return mask;
  }

  /** The corridor search under `mask`, made on the first search that runs it: its node-sized lanes cost a
   *  world whose walks all stay short nothing, and a route is a pure function of the terrain, the mask and
   *  the endpoints. */
  private corridorsOver(mask: WalkBlockMask): CorridorRoutes {
    let corridors = this.corridors;
    if (corridors === undefined || corridors.regions.mask !== mask) {
      corridors = new CorridorRoutes(this.terrain, new ClusterRegions(this.terrain, mask));
      this.corridors = corridors;
      registerCorridorVerifier(this.world);
    }
    return corridors;
  }

  /** The cluster regions of the corridor search, once one ran. */
  corridorRegions(): ClusterRegions | undefined {
    return this.corridors?.regions;
  }
}

/** Registers the verifier of `world`'s corridor regions, which reads the drain held then: a closure over
 *  the regions would keep them after a step cache let the drain go. */
function registerCorridorVerifier(world: World): void {
  world.registerCacheVerifier(
    'corridorClusterRegions',
    () => drains.get(world)?.corridorRegions()?.verify() ?? [],
  );
}

/** The standing bodies `overlay` adds to the structures it is built over, for the corridor's node search. */
function corridorBodiesOf(overlay: BlockOverlay): CorridorBodies | undefined {
  return overlay instanceof ColliderWalkBlocks ? overlay.bodies() : undefined;
}

const drains = stepCache<World, PathDrain>();

function pathDrainOf(world: World, ctx: SystemContext, terrain: TerrainGraph): PathDrain {
  let drain = drains.get(world);
  if (drain === undefined) {
    drain = new PathDrain(world, ctx, terrain);
    drains.set(world, drain);
  } else {
    drain.begin(ctx, terrain);
  }
  return drain;
}

/**
 * The request-serving pass with an explicit `nodeBudget`, so a test can exercise the budget cut. The
 * budget is checked before each request and the overshooting one still completes, so a tick always
 * serves at least one pending request.
 */
export function drainPathRequests(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  nodeBudget: number,
): void {
  // Serve in ascending entity-id order so the per-tick budget cut is canonical, never insertion order.
  const requests = world.canonicalQuery(PathRequest);
  if (requests.length === 0) return;
  const drain = pathDrainOf(world, ctx, terrain);
  const { spent, claimedStandIns } = drain;
  for (let i = 0; i < requests.length; i++) {
    const e = requests[i] as Entity;
    // A player order must not trickle into motion in entity-id order. Sharing cuts its search cost,
    // but a member too far from a corridor still receives its own route in this tick.
    const playerOrdered = world.has(e, PlayerOrder);
    const overBudget = spent.explored >= nodeBudget;
    if (overBudget && !playerOrdered) continue;
    drain.goalSlice = overBudget ? OVER_BUDGET_GOAL_SLICE_EXPLORED : RACE_SLICE_EXPLORED;
    const req = world.get(e, PathRequest);
    if (req.failed) continue;
    if (req.grind && movedSinceGrindAsk(world, terrain, e, req.start)) {
      // The walker moved on while the ask waited: it made progress, so it keeps its route.
      world.remove(e, PathRequest);
      continue;
    }
    drain.mask?.catchUp();

    const traversal = settlerTraversal(world, e);
    const collides = traversal === 'land' && hasBodyCollision(world, ctx.content, e);
    const player = world.tryGet(e, Owner)?.player;
    const marching =
      traversal === 'land' && player !== undefined && world.tryGet(e, PlayerOrder)?.attackMove !== undefined;
    const actual = drain.dynamicOnly();
    const structures = marching ? attackMoveBlocks(world, ctx, terrain, player).blocked : actual;
    const bodies = collides ? drain.blockedFor(player ?? -1, structures, marching) : null;
    const blocked = bodies ?? structures;
    // A grind reroute plans as if its live route were already dropped, which it is unless the answer matches.
    const stepEnd =
      req.retainRoute || req.grind || !finishesStepOnReroute(world, e)
        ? undefined
        : freeStepEnd(world, e, blocked);
    const asked = startBesideBlocks(world, terrain, e, req, traversal, structures);
    const start = stepEnd ?? asked;
    // A collider's chase, its grind reroute's included. A reroute that keeps the live route on a refusal
    // (a gate or wall closed across it) is planned as any collider's; the chase asks again on its cadence.
    const chases = bodies !== null && !req.retainRoute && world.has(e, Engagement);
    // A goal taken only by a standing unit, of any side, is recoverable: re-aim at the nearest free node so
    // walkers fan out around a crowded node. Collider-only, since a ghost's goal must stay exact; a chase
    // finds its own after its route.
    let goal = req.goal;
    let standIn = false;
    if (
      collides &&
      !chases &&
      goal !== start && // a walker already standing there has arrived, however crowded
      isValidNodeId(terrain, goal) &&
      drain.occupied(structures).has(goal) &&
      !structures.has(goal)
    ) {
      const free = nearestUnblockedNode(terrain, goal, drain.occupied(structures), {
        claimed: claimedStandIns,
        walls: structures,
        avoid: buildingDoorwayNodes(world, ctx, terrain),
        sealedFallback: true,
      });
      if (free !== null) {
        goal = free;
        standIn = true;
      }
    }
    // Only a player's order moves a group; economy walks keep their own exact routes.
    const group =
      traversal === 'land' && playerOrdered && isValidNodeId(terrain, start) && isValidNodeId(terrain, goal);
    if (group) drain.refreshGroup();
    // The labels read the structures alone: an attack-move's walls and a hostile body are not in them.
    const labelled =
      traversal === 'land' && !marching && isValidNodeId(terrain, start) && isValidNodeId(terrain, goal);
    const sealed = labelled && drain.sealedApart(start, goal);
    // A chase plans under the walls and the bodies it cannot fight its way through, and weighs the ones it
    // fights after (`chase-route.ts`).
    const searched = chases ? drain.besideTargetsFor(player ?? -1, structures, marching) : bodies;
    const goalOpen =
      labelled && !sealed && (searched === null || searched.posts === 0) && drain.goalOutgrowsProbe(goal);
    // A member ordered after its band left takes up a route a band-mate still walks. A chase keeps its
    // own search, its goal being a contact node a few steps off, and so does a reroute, which asks for
    // another way than the one it walks.
    const liveBand: LiveBand | undefined =
      group && player !== undefined && !req.grind && !req.retainRoute && !world.has(e, Engagement)
        ? {
            key: liveBandKey(player, marching, collides),
            read: () => liveBandRoutes(world, ctx.content, terrain, player, marching, collides, blocked),
          }
        : undefined;
    let path: readonly NodeId[] | null = sealed
      ? null
      : drain.routeUnder(
          searched ?? structures,
          start,
          goal,
          group,
          player ?? -1,
          marching,
          traversal,
          goalOpen,
          liveBand,
        );
    if (chases) {
      const ask: ChaseAsk = {
        asker: e,
        player: player ?? -1,
        start,
        toward: chasedUnitNode(world, terrain, e) ?? goal,
        ownNode: standsOn(world, terrain, e, start) ? start : undefined,
        structures,
        bodies,
        occupied: drain.occupied(structures),
      };
      path = drain.chaseStands(requests).route(ask, path, drain.spent);
      const end = path?.at(-1);
      if (end !== undefined && end !== goal) {
        goal = end;
        standIn = true;
      }
    }
    // An attack-move goes for what seals its goal off: the bodies it fights shape its route, never refuse it.
    if (
      !chases &&
      path === null &&
      bodies !== null &&
      world.tryGet(e, PlayerOrder)?.attackMove !== undefined
    ) {
      const through = drain.besideTargetsFor(player ?? -1, structures, marching);
      if (through.posts < bodies.posts) {
        path = drain.routeUnder(through, start, goal, group, player ?? -1, marching, traversal, false);
      }
    }
    if (path !== null) {
      if (standIn) claimedStandIns.add(goal);
      noteStandIn(world, e, req.goal, standIn ? goal : null);
    }
    // A person walks a column straight; a creature keeps every edge. A copy: a found path may be shared.
    const nodes: NodeId[] =
      path === null ? [] : (world.has(e, Person) ? straightenColumnSteps(terrain, path) : path).slice();
    // A grind reroute that found the route already walked keeps it; any other answer replaces it.
    if (req.grind) {
      if (path !== null && walksRoute(world, e, nodes)) {
        holdGrindRoute(world, e);
        continue;
      }
      dropPath(world, e);
    }
    if (path === null) {
      const refused = world.mut(e, PathRequest);
      refused.failed = true;
      // A refusal's readers (a wall breach, the sealed-target check) search again from the start tried here.
      refused.start = asked;
      // A failed mid-walk reroute keeps the live path, so the walker plays its old route out and parks on a
      // cell centre rather than freezing mid-leg. A failed grind ask has already dropped it.
      continue;
    }

    takeUpRoute(world, ctx, terrain, e, req, nodes, stepEnd, blocked);
  }
  drain.reset();
}

/** Record that `e`'s route to `asked` ends at `at` instead, a free node beside a crowded goal; null for a
 *  route that ends where it was asked to. */
function noteStandIn(world: World, e: Entity, asked: NodeId, at: NodeId | null): void {
  if (at === null) {
    world.remove(e, StandIn);
    return;
  }
  // Keep the intent in step with the delivered route, or the planner would re-route back at the occupied
  // original every tick; the drive learns where it was stood in from the marker.
  const goalIntent = world.tryMut(e, MoveGoal);
  if (goalIntent !== undefined) goalIntent.cell = at;
  // Written only on a change: a stood-in walker re-routes to the same stand-in most ticks.
  const stood = world.tryGet(e, StandIn);
  if (stood?.goal !== asked || stood.at !== at) world.add(e, StandIn, { goal: asked, at });
}

/**
 * Set `e` walking `nodes`, the route found for `req`, in place of whatever it walked: a step it is partway
 * through and the pace of that step carry over. `stepEnd` is where that step ends when the route starts
 * there, `blocked` the ground the route was planned on. Takes `nodes` over.
 */
function takeUpRoute(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  e: Entity,
  req: { readonly start: NodeId; readonly goal: NodeId; readonly retainRoute?: true | undefined },
  nodes: NodeId[],
  stepEnd: NodeId | undefined,
  blocked: BlockOverlay,
): void {
  // Keep a route's start when it is still ahead of an active step: skipping it would also skip its
  // terrain and node charge. A start behind the new heading is bypassed rather than backing up;
  // a blocked start only permits escape, never a return to its centre.
  const previous = world.tryGet(e, PathFollow);
  const previousRoute = world.tryGet(e, PathRoute);
  const previousStops = previousRoute?.nodes;
  // A topology reroute starts at the end of the retained safe prefix. Finish that prefix
  // before the detour.
  if (req.retainRoute && previous !== undefined && previousStops?.at(-1) === req.start) {
    const spliced = previousStops.concat(nodes.slice(1));
    world.mut(e, PathRoute).nodes = spliced;
    endGrindHold(world, e);
    settleRoute(world, e, req.goal);
    return;
  }
  const width = terrain.width;
  const oldTarget = previous && previousStops?.[previous.index];
  const oldStart = previous && previousStops?.[previous.index - 1];
  const activeCost = previous?.legCost ?? 0;
  const position = world.tryGet(e, Position);
  const moved =
    oldStart !== undefined &&
    position !== undefined &&
    (position.x !== stopX(width, oldStart) || position.y !== stopY(width, oldStart));
  const oldPace =
    activeCost > 0
      ? (previous?.legPace ??
        (moved && oldTarget !== undefined && oldStart !== undefined
          ? fx.divCeil(
              worldDistance(
                stopX(width, oldStart),
                stopY(width, oldStart),
                stopX(width, oldTarget),
                stopY(width, oldTarget),
              ),
              fx.fromInt(activeCost),
            )
          : undefined))
      : undefined;
  // A walker partway through a step finishes it along its edge before the new route, however sharply
  // that route then turns.
  const finishesStep = moved && stepEnd !== undefined && nodes[0] === stepEnd;
  let index =
    nodes.length < 2 ||
    finishesStep ||
    (activeCost > 0 &&
      position !== undefined &&
      nodes[0] !== undefined &&
      !blocked.has(nodes[0]) &&
      startIsAhead(width, position, nodes))
      ? 0
      : 1;
  // Keep the departed leg in the route history when its new start is still ahead. A later
  // closure needs that history to turn back safely.
  if (index === 0 && oldStart !== undefined) {
    nodes.unshift(oldStart);
    index = 1;
  }
  const route: RouteStops = { width, nodes };
  world.add(e, PathRoute, route);
  endGrindHold(world, e);
  const firstTarget = nodes[index];
  const turns = world.has(e, WalkFacing);
  world.add(
    e,
    PathFollow,
    pathFollowRecord({
      index,
      legElapsed: activeCost > 0 && previous !== undefined ? pathLegTicks(previous, ctx.tick - 1) : 0,
      legCost: activeCost,
      legPace: oldPace,
      departureCharged: previous?.departureCharged,
      bootsDegree: previous?.bootsDegree,
      towardX: turns || firstTarget === undefined ? undefined : stopX(width, firstTarget),
      towardY: turns || firstTarget === undefined ? undefined : stopY(width, firstTarget),
    }),
  );
  if (position !== undefined && firstTarget !== undefined && turns) {
    beginWalkTurn(world, e, position, stopPoint(width, firstTarget, turnTarget));
  }
  settleRoute(world, e, req.goal);
}

/** Whether `e` stands still on the centre of `node`. */
function standsOn(world: World, terrain: TerrainGraph, e: Entity, node: NodeId): boolean {
  const p = world.tryGet(e, Position);
  if (p === undefined || world.has(e, PathFollow) || !isValidNodeId(terrain, node)) return false;
  const y = terrain.yOf(node);
  return p.x === positionXOfNode(terrain.xOf(node), y) && p.y === positionYOfNode(y);
}

/** Whether a walk from `start` to `goal` is long enough for a shared route to serve it. */
function farApart(terrain: TerrainGraph, start: NodeId, goal: NodeId): boolean {
  const columns = Math.abs(terrain.xOf(start) - terrain.xOf(goal));
  const rows = Math.abs(terrain.yOf(start) - terrain.yOf(goal));
  return columns + rows >= SHARED_ROUTE_MIN_NODES;
}

/** A route installed answers its request and ends any stranded park; one to the work a lost settler
 *  waited on is its way found. */
function settleRoute(world: World, e: Entity, goal: NodeId): void {
  world.remove(e, PathRequest);
  world.remove(e, Stranded);
  routeFound(world, e, goal);
}

/** The request's start, or the nearest open bracket node when it asks from a blocked one beside the walker:
 *  a route from a wall node may leave it on the wall's far side. A start at a kept route's end stays. */
function startBesideBlocks(
  world: World,
  terrain: TerrainGraph,
  e: Entity,
  req: { readonly start: NodeId; readonly retainRoute?: true | undefined },
  traversal: Traversal,
  blocked: BlockOverlay,
): NodeId {
  const p = world.tryGet(e, Position);
  if (req.retainRoute || p === undefined || !blocked.has(req.start)) return req.start;
  return routeStartCell(terrain, p.x, p.y, traversal, blocked);
}

/** Whether `e` still walks a route but no longer stands nearest `start`, the node its grind ask is from. */
function movedSinceGrindAsk(world: World, terrain: TerrainGraph, e: Entity, start: NodeId): boolean {
  const p = world.tryGet(e, Position);
  if (p === undefined || !world.has(e, PathFollow)) return false;
  return grindStartCell(world, terrain, e, p.x, p.y, settlerTraversal(world, e)) !== start;
}

/** A hold covers only the route a grind ask kept: any route routing installs asks at its next stall. */
function endGrindHold(world: World, e: Entity): void {
  if ((world.tryGet(e, Obstructed)?.hold ?? 0) > 0) world.mut(e, Obstructed).hold = 0;
}

/** Whether `nodes` is the tail of the route `e` walks from its live leg's start, so taking it would aim
 *  the walker at the target it already walks toward. */
function walksRoute(world: World, e: Entity, nodes: readonly NodeId[]): boolean {
  const follow = world.tryGet(e, PathFollow);
  const stops = world.tryGet(e, PathRoute)?.nodes;
  if (follow === undefined || stops === undefined || nodes.length < 2) return false;
  const offset = follow.index - 1;
  if (offset < 0 || stops.length - offset !== nodes.length) return false;
  for (let i = 0; i < nodes.length; i++) {
    if (stops[offset + i] !== nodes[i]) return false;
  }
  return true;
}

/** Keep the route a grind reroute found unchanged, restarting its leg as a fresh install would; the walker
 *  then waits out as many windows as it has ground through before asking again. */
function holdGrindRoute(world: World, e: Entity): void {
  restartLeg(world, e);
  world.remove(e, PathRequest);
  world.remove(e, Stranded);
  const obstruction = world.tryMut(e, Obstructed);
  if (obstruction !== undefined) obstruction.hold = obstruction.reroutes;
}

/** Whether `e` finishes its live step before taking a new route: a player's walk and a run from danger,
 *  whose re-aims a click or a threat can repeat every few ticks. A chase, an attack-move's included, keeps
 *  cutting toward its target, which lets a crowd settle round an enemy without walking each step out first. */
function finishesStepOnReroute(world: World, e: Entity): boolean {
  if (world.has(e, Engagement)) return false;
  return world.has(e, PlayerOrder) || world.has(e, Fleeing);
}

/**
 * The node ending the step `e` is partway through, when it is free to route from. Starting there keeps the
 * walker on the lattice: from the middle of an edge it would otherwise cut toward the new route's second
 * node, a heading its facing and walk clip cannot show. Undefined for a walker standing on a node.
 * Approximation of the original, whose walk is an atomic one-step action; whether an order can cut that
 * step short is unconfirmed.
 */
function freeStepEnd(world: World, e: Entity, blocked: BlockOverlay): NodeId | undefined {
  const follow = world.tryGet(e, PathFollow);
  const route = world.tryGet(e, PathRoute);
  const p = world.tryGet(e, Position);
  if (follow === undefined || route === undefined || p === undefined) return undefined;
  const from = route.nodes[follow.index - 1];
  if (from === undefined || (stopX(route.width, from) === p.x && stopY(route.width, from) === p.y))
    return undefined;
  const end = liveStepEnd(follow.index, route.nodes);
  const node = end === undefined ? undefined : route.nodes[end];
  return node === undefined || blocked.has(node) ? undefined : node;
}

function startIsAhead(width: number, position: { x: Fixed; y: Fixed }, nodes: readonly NodeId[]): boolean {
  const start = nodes[0];
  const next = nodes[1];
  if (start === undefined || next === undefined) return false;
  const startX = stopX(width, start);
  const startY = stopY(width, start);
  const nextX = stopX(width, next);
  const nextY = stopY(width, next);
  const approachX = worldX(startX, startY) - worldX(position.x, position.y);
  const approachY = fx.mul(fx.sub(startY, position.y), ROW_STEP);
  const outgoingX = worldX(nextX, nextY) - worldX(startX, startY);
  const outgoingY = fx.mul(fx.sub(nextY, startY), ROW_STEP);
  // The outgoing vector spans one lattice step; the integer dot product needs no normalization.
  return approachX * outgoingX + approachY * outgoingY > 0;
}

/** {@link beginWalkTurn}'s target point, reused so an install allocates none. */
const turnTarget = { x: ZERO, y: ZERO };

/** Run A* for a request, a land refusal through the sealed pockets; an off-grid `start` or `goal` reads as
 *  no route. */
function resolvePath(
  pockets: SealedPockets,
  start: number,
  goal: number,
  blocked: BlockOverlay,
  stats: SearchStats,
  traversal: Traversal,
  goalSlice: number,
  goalOpen: boolean,
  stopOn?: NodeStops,
): NodeId[] | null {
  const { terrain } = pockets;
  if (!isValidNodeId(terrain, start) || !isValidNodeId(terrain, goal)) return null;
  return traversal === 'land'
    ? pockets.findPath(start, goal, blocked, stats, goalSlice, goalOpen, stopOn)
    : findPath(terrain, start, goal, blocked, stats, traversal, goalSlice);
}
