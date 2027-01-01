import { hexDistanceBetween, MISSION_BEHAVIOUR } from '@open-northland/data';
import {
  Female,
  HaulFlag,
  hasMissionBehaviour,
  JobAssignment,
  LostWay,
  ownerOf,
  Person,
  Position,
  Residence,
  WorkFlag,
} from '../../../components/index.js';
import { TICKS_PER_SECOND } from '../../../core/loop.js';
import type { Entity, World } from '../../../ecs/world.js';
import { nodeOfPosition } from '../../../nav/halfcell.js';
import type { NodeId, TerrainGraph } from '../../../nav/terrain/index.js';
import type { ContentContext, SystemContext } from '../../context.js';
import { jobCanHarvest } from '../../economy/work-flag.js';
import { homeUsedBy } from '../../family/households.js';
import { interactionNodeId } from '../../footprint/interaction.js';
import { personJobOf } from '../../readviews/people/stage.js';
import { confinedJob, type NavigationLimit, navigationLimitFor } from '../../signposts/index.js';
import { isCarrierJob } from '../../stores/index.js';
import { jobCanBuild } from '../atomics/start.js';
import { announceLostWay, clearLostWay, markCutOff } from '../lost-way.js';

/** Cadence of the seat-reach check for an idle worker. Approximation: the original raises the lost note
 *  after every five failed walks to work, about this long apart. */
export const CUT_OFF_CHECK_TICKS = 5 * TICKS_PER_SECOND;

/** Ticks one seat's check tick comes before the next seat's, so one pass checks one seat's idle workers
 *  and not the whole map's. Authored spacing: any stride that keeps the seats apart within the cadence. */
const CUT_OFF_SEAT_STRIDE_TICKS = 7;

/** Whether this tick runs the seat-reach check for the idle workers of `owner`'s seat. */
export function cutOffCheckDue(ctx: SystemContext, owner: number | undefined): boolean {
  return cutOffCheckTick(ctx.tick, owner);
}

export function cutOffCheckTick(tick: number, owner: number | undefined): boolean {
  const lead = owner === undefined ? 0 : owner * CUT_OFF_SEAT_STRIDE_TICKS;
  return (tick + lead) % CUT_OFF_CHECK_TICKS === 0;
}

/** Each seat's building doors, built on the first cadence tick that asks, so a tick with no idle
 *  confined settler pays nothing and one with many pays one pass over the buildings. */
export class SeatDoors {
  private doorsBySeat: Map<number, NodeId[]> | undefined;

  constructor(
    private readonly world: World,
    private readonly ctx: SystemContext,
    private readonly terrain: TerrainGraph,
    private readonly buildings: readonly Entity[],
  ) {}

  /** The door cells of `seat`'s buildings; empty for a seat that owns none. */
  of(seat: number): readonly NodeId[] {
    let doors = this.doorsBySeat;
    if (doors === undefined) {
      doors = new Map<number, NodeId[]>();
      for (const b of this.buildings) {
        const owner = ownerOf(this.world, b);
        const door = owner === undefined ? null : interactionNodeId(this.world, this.ctx, this.terrain, b);
        if (owner === undefined || door === null) continue;
        const list = doors.get(owner);
        if (list === undefined) doors.set(owner, [door]);
        else list.push(door);
      }
      this.doorsBySeat = doors;
    }
    return doors.get(seat) ?? [];
  }
}

function noDoorInReach(seatDoors: readonly NodeId[], limit: NavigationLimit): boolean {
  return seatDoors.length > 0 && !seatDoors.some((door) => limit.allowsNode(door));
}

/** A trade the economy ladder walks somewhere for. A civilian has no work to be cut off from, and a woman
 *  only her home ({@link strandedHomeDoor}). */
function hasWorkToReach(ctx: ContentContext, jobType: number): boolean {
  return jobCanBuild(ctx.content, jobType) || jobCanHarvest(ctx, jobType) || isCarrierJob(ctx, jobType);
}

/**
 * Whether the standing idler's cut-off check ({@link reconcileCutOff}, then the lost guide) may do
 * anything for `e`: false proves it marks, clears and leads nothing. It holds no mark to clear or follow,
 * and either signposts never confine its trade, or it has no post of its own, no home to keep and no work to
 * be cut off from.
 */
export function cutOffCheckMayAct(world: World, ctx: ContentContext, e: Entity): boolean {
  if (world.has(e, LostWay)) return true;
  const jobType = personJobOf(world, ctx.content, e);
  if (jobType === null || !confinedJob(ctx.content, jobType)) return false;
  return (
    hasWorkToReach(ctx, jobType) ||
    world.has(e, JobAssignment) ||
    world.has(e, WorkFlag) ||
    world.has(e, HaulFlag) ||
    (world.has(e, Female) && world.has(e, Residence))
  );
}

/** The door of `e`'s own workplace when `limit` does not reach it, else null. */
export function strandedWorkplaceDoor(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  e: Entity,
  limit: NavigationLimit | null,
): NodeId | null {
  const workplace = world.tryGet(e, JobAssignment)?.workplace;
  return workplace === undefined ? null : doorOutOfReach(world, ctx, terrain, workplace, limit);
}

/** The door of the home a housewife keeps when `limit` does not reach it, else null. Stocking its larder is
 *  her work, so she is cut off from it as a worker is from a workplace; without the mark one who ate at a
 *  far bush would stand there for good. None for a home across water, where she could not be led, nor for a
 *  woman a script bars from work, who stands where the map put her. */
export function strandedHomeDoor(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  e: Entity,
  limit: NavigationLimit | null,
): NodeId | null {
  const keepsHome = world.has(e, Female) && !hasMissionBehaviour(world, e, MISSION_BEHAVIOUR.DOES_NOT_WORK);
  const home = keepsHome ? world.tryGet(e, Residence)?.home : undefined;
  const door = home === undefined ? null : doorOutOfReach(world, ctx, terrain, home, limit);
  if (door === null) return null;
  const p = world.get(e, Position);
  const { hx, hy } = nodeOfPosition(p.x, p.y);
  return terrain.componentOf(door) === terrain.componentOf(terrain.nodeAtClamped(hx, hy)) ? door : null;
}

/** The cell of `e`'s own work or haul flag when `limit` does not reach it, else null. */
function strandedFlagCell(
  world: World,
  terrain: TerrainGraph,
  e: Entity,
  limit: NavigationLimit | null,
): NodeId | null {
  if (limit === null) return null;
  const flag = (world.tryGet(e, WorkFlag) ?? world.tryGet(e, HaulFlag))?.flag;
  const p = flag === undefined ? undefined : world.tryGet(flag, Position);
  if (p === undefined) return null;
  const { hx, hy } = nodeOfPosition(p.x, p.y);
  const cell = terrain.nodeAtClamped(hx, hy);
  return limit.allowsNode(cell) ? null : cell;
}

/** The post `e` was given beyond `limit`: its workplace's door, else its flag's cell, else the door of the
 *  home a housewife keeps, else null. */
export function strandedPost(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  e: Entity,
  limit: NavigationLimit | null,
): NodeId | null {
  return (
    strandedWorkplaceDoor(world, ctx, terrain, e, limit) ??
    strandedFlagCell(world, terrain, e, limit) ??
    strandedHomeDoor(world, ctx, terrain, e, limit)
  );
}

/** Tell the player as soon as an order posts, flags or houses `e` beyond its reach. A far workplace or
 *  flag marks it cut off, as a housewife's far home does, and the idle tail keeps that mark until the
 *  network reaches the post; another's far home is only reported, since a settler visits it between other
 *  work. Owner ruling on the timing, before any walk is tried; the original is held to bind the post and let
 *  the walk fail, unconfirmed against the running original. */
export function markIfPostedOutOfReach(world: World, ctx: SystemContext, e: Entity): void {
  const terrain = ctx.terrain;
  if (terrain === undefined) return;
  const limit = navigationLimitFor(world, ctx.content, terrain, e);
  const post = strandedPost(world, ctx, terrain, e, limit);
  if (post !== null) {
    markCutOff(world, ctx, e, post);
    return;
  }
  const home = homeUsedBy(world, ctx, e);
  if (home !== undefined && doorOutOfReach(world, ctx, terrain, home, limit) !== null) {
    announceLostWay(world, ctx, e);
  }
}

function doorOutOfReach(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  building: Entity,
  limit: NavigationLimit | null,
): NodeId | null {
  if (limit === null || !world.isAlive(building)) return null;
  const door = interactionNodeId(world, ctx, terrain, building);
  return door === null || limit.allowsNode(door) ? null : door;
}

/**
 * Mark an idle person lost while its confinement reaches neither its own post ({@link strandedPost}), nor,
 * for a working trade, any door of its seat's buildings, nor the work `workBeyondReach` names, and clear
 * that mark once the way is back in reach. Approximation:
 * the original plans the walk to work anyway and raises the lost note when its guided pathfinder fails;
 * this planner never plans past the gate, so the stranding is read off the gate instead, and so fires for
 * a trade that has no work waiting as well. A seat with no building has no settlement to be cut off from.
 */
export function reconcileCutOff(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  e: Entity,
  jobType: number,
  limit: NavigationLimit | null,
  doors: SeatDoors,
  /** The cell of the work only the confinement keeps `e` from, or null when none waits. A stranding
   *  always names a node: the workplace door, the nearest seat door, or that work. */
  workBeyondReach?: () => NodeId | null,
): void {
  const owner = ownerOf(world, e);
  if (owner === undefined || !world.has(e, Person)) return;
  const marked = world.tryGet(e, LostWay)?.cutOff === true;
  let goal = strandedPost(world, ctx, terrain, e, limit);
  if (goal === null && hasWorkToReach(ctx, jobType) && limit !== null) {
    const seatDoors = doors.of(owner);
    if (noDoorInReach(seatDoors, limit)) {
      // Cut off from the whole seat: the nearest of its doors is where the way back should lead.
      const p = world.get(e, Position);
      const { hx, hy } = nodeOfPosition(p.x, p.y);
      goal = nearestNodeTo(terrain, hx, hy, seatDoors);
    } else {
      goal = workBeyondReach?.() ?? null;
    }
  }
  if (goal !== null) markCutOff(world, ctx, e, goal);
  else if (marked) clearLostWay(world, e);
}

/** The node of `nodes` nearest `(hx, hy)` by hex distance, node id breaking ties; null for none. */
export function nearestNodeTo(
  terrain: TerrainGraph,
  hx: number,
  hy: number,
  nodes: readonly NodeId[],
): NodeId | null {
  let best: NodeId | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const node of nodes) {
    const distance = hexDistanceBetween(hx, hy, terrain.xOf(node), terrain.yOf(node));
    if (distance < bestDistance || (distance === bestDistance && best !== null && node < best)) {
      best = node;
      bestDistance = distance;
    }
  }
  return best;
}
