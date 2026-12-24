import type { VehicleType } from '@open-northland/data';
import { Position, Vehicle, VehicleDrive } from '../../components/index.js';
import { contentIndex } from '../../core/content-index.js';
import type { Entity, World } from '../../ecs/world.js';
import type { BlockOverlay } from '../../nav/block-overlay.js';
import { type HalfCellNode, positionOfNode } from '../../nav/halfcell.js';
import { hasOpenSide } from '../../nav/nearest.js';
import { ringSearch, STAND_SEARCH_CAP } from '../../nav/ring-search.js';
import type { NodeId, TerrainGraph } from '../../nav/terrain/index.js';
import type { SystemContext } from '../context.js';
import { buildingDoorwayNodes, clearedGroundOf, dynamicBlockOverlay } from '../footprint/index.js';
import { vehicleBlockedCells } from '../footprint/vehicle-blocked-cache.js';
import { hexDisc, vehicleAnchor, vehicleFootprintNodes } from '../footprint/vehicle-footprint.js';
import { settlersByNode } from '../movement/settler-nodes.js';
import { vehicleTraversal } from '../readviews/vehicles.js';
import type { NodeBuckets } from '../spatial/nodes.js';
import { endDrive, startVehicleDrive, vehicleGroundBlocks, vehicleWalkBlocks } from './movement.js';
import { vehicleIndex } from './registry.js';

/** Project rule: placing or enlarging a house pushes overlapping vehicles and vehicles it walls in onto free
 *  ground, just like settlers. The whole disc must fit; an enclosed vehicle with no landing stays put.
 *  Runs only when a footprint changes, never as a per-tick scan. */
export function evictVehiclesFromFootprint(world: World, ctx: SystemContext, building: Entity): void {
  const terrain = ctx.terrain;
  if (terrain === undefined) return;
  const body = clearedGroundOf(world, ctx, terrain, building);
  if (body !== null) evictVehicles(world, ctx, terrain, body, 'push');
}

/** Move the vehicles that cells which just began to block, such as a finished wall's body, would hold: one
 *  anchored on them, and one they leave no side to drive off by. One that only reaches over them drives
 *  off by itself, so a gate that shuts never shoves a vehicle beside it. */
export function evictVehiclesFromCells(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  closed: ReadonlySet<NodeId>,
): void {
  evictVehicles(world, ctx, terrain, closed, 'leave');
}

/** What becomes of a vehicle whose disc reaches over the closed cells while it could still drive off. */
type OverlapRule = 'push' | 'leave';

function evictVehicles(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  body: ReadonlySet<NodeId>,
  overlap: OverlapRule,
): void {
  if (!vehicleTouches(world, ctx, terrain, body)) return;
  const blocked = dynamicBlockOverlay(world, ctx, terrain);
  const doors = buildingDoorwayNodes(world, ctx, terrain);
  const evictees: Evictee[] = [];
  for (const e of vehicleIndex(world).all) {
    const evictee = evicteeOf(world, ctx, terrain, body, doors, overlap, e);
    if (evictee !== null) evictees.push(evictee);
  }
  if (evictees.length === 0) return;
  const settlers = settlersByNode(world);
  // Own copy: each landing changes occupancy before the next vehicle chooses, in ascending entity id.
  const occupied = new Map(vehicleBlockedCells(world, ctx, terrain));
  const cover = (nodes: readonly NodeId[], delta: number): void => {
    for (const node of nodes) occupied.set(node, (occupied.get(node) ?? 0) + delta);
  };
  const ground: LandingGround = { blocked, cleared: body, doors, occupied, settlers };
  const open = (node: NodeId): boolean => !blocked.has(node);
  for (const { e, type, from, crosses } of evictees) {
    const previous = vehicleFootprintNodes(world, ctx.content, terrain, e);
    cover(previous, -1);
    // The side it stands on first: past the body may lie the far side of a wall.
    const beside = body.has(from) ? null : vehicleLanding(terrain, type, from, ground, open);
    const landing =
      beside ??
      (crosses
        ? vehicleLanding(
            terrain,
            type,
            from,
            ground,
            (node) => open(node) || body.has(node),
            STAND_SEARCH_CAP + body.size,
          )
        : null);
    if (landing === null) {
      cover(previous, 1);
      continue;
    }
    const goal = world.tryGet(e, VehicleDrive)?.goal;
    const next = { hx: terrain.xOf(landing), hy: terrain.yOf(landing) };
    const at = positionOfNode(next.hx, next.hy);
    const pos = world.mut(e, Position);
    pos.x = at.x;
    pos.y = at.y;
    // Vehicle writes invalidate the footprint caches, even for a parked cart whose task stays the same.
    const live = world.mut(e, Vehicle);
    live.guard = next;
    live.moored = false;
    if (live.task !== 'docks') live.mooring = null;
    endDrive(world, e); // discard a held boarding route too: its start moved
    if (goal !== undefined) {
      startVehicleDrive(world, ctx, terrain, e, terrain.nodeAtClamped(goal.hx, goal.hy));
    }
    cover(vehicleFootprintNodes(world, ctx.content, terrain, e), 1);
  }
}

/** A vehicle to move off closed ground. */
interface Evictee {
  readonly e: Entity;
  readonly type: VehicleType;
  readonly from: NodeId;
  /** The ground itself holds it, so with no landing on its side it may land past the closed cells. One held
   *  by other vehicles alone waits for them to drive off. */
  readonly crosses: boolean;
}

/** `e` as an {@link Evictee} of `body`, or null when it may stay. */
function evicteeOf(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  body: ReadonlySet<NodeId>,
  doors: ReadonlySet<NodeId>,
  overlap: OverlapRule,
  e: Entity,
): Evictee | null {
  const cells = vehicleFootprintNodes(world, ctx.content, terrain, e);
  const overlaps = cells.some((node) => body.has(node));
  if (!overlaps && !cells.some((node) => terrain.neighbours(node).some((next) => body.has(next))))
    return null;
  const anchor = vehicleAnchor(world, e);
  const type = contentIndex(ctx.content).vehicles.get(world.get(e, Vehicle).vehicleType);
  if (anchor === null || type === undefined || !terrain.inBounds(anchor.hx, anchor.hy)) return null;
  const from = terrain.nodeAt(anchor.hx, anchor.hy);
  if (body.has(from)) return { e, type, from, crosses: true };
  const traversal = vehicleTraversal(type);
  const pushed = overlaps && overlap === 'push';
  if (!pushed) {
    if (doors.has(from)) return null;
    if (hasOpenSide(terrain, from, vehicleWalkBlocks(world, ctx, terrain, e, type), traversal)) return null;
  }
  const ground = vehicleGroundBlocks(world, ctx, terrain, e, type);
  return { e, type, from, crosses: !hasOpenSide(terrain, from, ground, traversal) };
}

/** Whether any vehicle's disc covers one of `cells` or a node beside them, the only vehicles their closing
 *  can shut in. */
function vehicleTouches(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  cells: ReadonlySet<NodeId>,
): boolean {
  const covered = vehicleBlockedCells(world, ctx, terrain);
  if (covered.size === 0) return false;
  for (const cell of cells) {
    if (covered.has(cell) || terrain.neighbours(cell).some((next) => covered.has(next))) return true;
  }
  return false;
}

/** What a vehicle's landing must keep clear of. */
interface LandingGround {
  readonly blocked: BlockOverlay;
  /** The ground being cleared: some of it may be open, such as a courtyard its walls enclose. */
  readonly cleared?: ReadonlySet<NodeId>;
  readonly doors: ReadonlySet<NodeId>;
  /** Nodes under other vehicles' discs, by how many cover each. */
  readonly occupied: ReadonlyMap<NodeId, number>;
  readonly settlers: NodeBuckets;
}

/** The nearest node, searched through `traverse`, where the type's whole disc stands on its own ground
 *  clear of `ground` and keeps an open side; null when none lies within `cap`. */
function vehicleLanding(
  terrain: TerrainGraph,
  type: VehicleType,
  from: NodeId,
  ground: LandingGround,
  traverse?: (node: NodeId) => boolean,
  cap = STAND_SEARCH_CAP,
): NodeId | null {
  const traversal = vehicleTraversal(type);
  const accept = (node: NodeId): boolean => {
    const centre = { hx: terrain.xOf(node), hy: terrain.yOf(node) };
    for (const { hx, hy } of hexDisc(centre, type.logicSize)) {
      if (!terrain.inBounds(hx, hy)) return false;
      const cell = terrain.nodeAt(hx, hy);
      if (
        !terrain.traversable(cell, traversal) ||
        terrain.componentOf(cell) !== terrain.componentOf(node) ||
        ground.blocked.has(cell) ||
        ground.cleared?.has(cell) === true ||
        ground.doors.has(cell) ||
        (ground.occupied.get(cell) ?? 0) > 0 ||
        ground.settlers.at(hx, hy).length > 0
      )
        return false;
    }
    return hasOpenSide(terrain, node, ground.blocked, traversal);
  };
  return ringSearch(
    terrain,
    from,
    cap,
    traverse === undefined ? { accept } : { traverse, accept },
    traversal,
  );
}

/**
 * Where a vehicle a script stands for `anchor` lands: the anchor itself unless its disc covers a
 * walk-blocked node or a doorway, else the nearest landing clear of them, other vehicles and settlers,
 * else the anchor. Project rule, as for a settler spawned on a house body: a script names its point on
 * trust, and a house the player built there since would otherwise wall the vehicle in.
 */
export function vehicleSpawnAnchor(
  world: World,
  ctx: SystemContext,
  type: VehicleType,
  anchor: HalfCellNode,
): HalfCellNode {
  const terrain = ctx.terrain;
  if (terrain === undefined || !terrain.inBounds(anchor.hx, anchor.hy)) return anchor;
  const blocked = dynamicBlockOverlay(world, ctx, terrain);
  const doors = buildingDoorwayNodes(world, ctx, terrain);
  const covered = hexDisc(anchor, type.logicSize).some(({ hx, hy }) => {
    if (!terrain.inBounds(hx, hy)) return false;
    const cell = terrain.nodeAt(hx, hy);
    return blocked.has(cell) || doors.has(cell);
  });
  if (!covered) return anchor;
  const occupied = vehicleBlockedCells(world, ctx, terrain);
  const landing = vehicleLanding(terrain, type, terrain.nodeAt(anchor.hx, anchor.hy), {
    blocked,
    doors,
    occupied,
    settlers: settlersByNode(world),
  });
  return landing === null ? anchor : { hx: terrain.xOf(landing), hy: terrain.yOf(landing) };
}
