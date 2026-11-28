import { footprintCellDx } from '@open-northland/data';
import {
  Engagement,
  Fleeing,
  MoveGoal,
  PathFollow,
  PathRequest,
  PathRoute,
  PlayerOrder,
  Position,
} from '../components/index.js';
import type { Fixed } from '../core/fixed.js';
import type { Component, DeepReadonly, Entity, World } from '../ecs/world.js';
import {
  type HalfCellNode,
  HEX_NEIGHBOUR_OFFSETS,
  nodeOfPosition,
  nodesAdjacent,
  positionOfNode,
} from '../nav/halfcell.js';
import { hasOpenSide } from '../nav/nearest.js';
import type { NodeId, TerrainGraph } from '../nav/terrain/index.js';
import { worldDistance } from '../nav/world-metric.js';
import type { SystemContext } from './context.js';
import { buildingDoorwayNodes, dynamicBlockOverlay, routeRegions } from './footprint/index.js';
import {
  clearNavState,
  isTravelling,
  liveStepEnd,
  redirectRoute,
  stopAtNextNode,
} from './movement/nav-state.js';
import { routeStartCell } from './movement/route-start.js';
import { startAtomic } from './settlers/atomics/start.js';
import { stationaryOwnedSettlers } from './settlers/planner/spacing.js';

// The shared skeleton for "two settlers meet and perform a mirrored ritual": each half carries the ritual
// as a mirrored component, and the domain-specific bodies stay in their own systems.

/**
 * Drive every live mirrored pair of `component` once this tick, in canonical (ascending-id) order. A half
 * whose partner is dead or no longer points back is orphaned: torn down through `onOrphaned` instead of
 * driven against a vanished partner. An intact pair is advanced once, from the half `drives` selects.
 */
export function driveMirroredPairs<R extends { partner: Entity }>(
  world: World,
  component: Component<R>,
  drives: (self: Entity, partner: Entity, record: DeepReadonly<R>) => boolean,
  onOrphaned: (self: Entity) => void,
  drivePair: (a: Entity, b: Entity) => void,
): void {
  // Indexed: a for-of here hands out an iterator result per pair that the compiler does not always elide.
  const halves = world.canonicalQuery(component);
  for (let i = 0; i < halves.length; i++) {
    const e = halves[i] as Entity;
    const record = world.tryGet(e, component);
    if (record === undefined) continue; // cancelled earlier this pass from the partner's side
    const mirrored = world.isAlive(record.partner) ? world.tryGet(record.partner, component) : undefined;
    if (mirrored === undefined || mirrored.partner !== e) {
      onOrphaned(e);
      continue;
    }
    if (!drives(e, record.partner, record)) continue;
    drivePair(e, record.partner);
  }
}

/** Whether a pair on nodes `a` and `b` stands close enough for its paired action: on neighbouring nodes,
 *  never on one shared node, where the two sprites would draw as one settler. */
export function standsBeside(a: HalfCellNode, b: HalfCellNode): boolean {
  return nodesAdjacent(a, b) && (a.hx !== b.hx || a.hy !== b.hy);
}

/**
 * Halt `walker`, now beside its partner, at its next node, unless another settler stands there and its route
 * goes on: then it walks on toward the free node it was sent to. Returns whether it is still under way.
 */
export function haltBeside(world: World, terrain: TerrainGraph, walker: Entity): boolean {
  const halt = haltMidRoute(world, terrain, walker);
  if (
    halt !== undefined &&
    stationaryOwnedSettlers(world)
      .at(halt.hx, halt.hy)
      .some((e) => e !== walker)
  )
    return true;
  return stopAtNextNode(world, walker);
}

/** The node {@link stopAtNextNode} would halt `walker` on, when its route goes on past that node. */
function haltMidRoute(world: World, terrain: TerrainGraph, walker: Entity): HalfCellNode | undefined {
  const follow = world.tryGet(walker, PathFollow);
  const stops = world.tryGet(walker, PathRoute)?.waypoints;
  const p = world.tryGet(walker, Position);
  if (follow === undefined || stops === undefined || p === undefined) return undefined;
  const here = nodeOfPosition(p.x, p.y);
  const centre = positionOfNode(here.hx, here.hy);
  if (p.x === centre.x && p.y === centre.y) return follow.index < stops.length ? here : undefined;
  const end = liveStepEnd(follow.index, stops);
  if (end === undefined || end + 1 >= stops.length) return undefined;
  const stop = stops[end];
  return stop === undefined ? undefined : { hx: terrain.xOf(stop.node), hy: terrain.yOf(stop.node) };
}

/**
 * Pause a pair while a player order, flight or fight owns either half's walk: that owner keeps its walk and
 * its route's failure signal, and a free half halts at its next node instead of chasing a partner that is
 * walking elsewhere. Returns whether the pair is paused; it resumes once both halves are free again.
 */
export function pauseForOwnedWalks(
  world: World,
  terrain: TerrainGraph | undefined,
  a: Entity,
  b: Entity,
): boolean {
  const ownedA = walkOwnedElsewhere(world, a);
  const ownedB = walkOwnedElsewhere(world, b);
  if (!ownedA && !ownedB) return false;
  if (terrain !== undefined) {
    if (!ownedA) stopAtNextNode(world, a);
    if (!ownedB) stopAtNextNode(world, b);
  }
  return true;
}

/**
 * Close the distance for a pair not yet {@link standsBeside} each other: a failed route on either half
 * means the partner is unreachable, so halt both and `onUnreachable`; otherwise the awaited `b` halts and
 * the driving `a` walks to a node beside `target`, `b`'s node. No terrain (a mapless fixture) simply
 * waits, so such a pair acts only if it starts beside each other.
 */
export function approachPartner(
  world: World,
  ctx: SystemContext,
  a: Entity,
  b: Entity,
  target: HalfCellNode,
  onUnreachable: () => void,
): void {
  const terrain = ctx.terrain;
  if (world.tryGet(a, PathRequest)?.failed === true || world.tryGet(b, PathRequest)?.failed === true) {
    if (terrain !== undefined) {
      stopAtNextNode(world, a);
      stopAtNextNode(world, b);
    } else {
      clearNavState(world, a);
      clearNavState(world, b);
    }
    onUnreachable();
    return;
  }
  if (terrain === undefined) return;
  if (stopAtNextNode(world, b)) return;
  // A walk aimed beside the partner and a step finishing without a goal go on. Any other walk, such as one
  // to work taken up before the pair met, is re-aimed now. Callers pause first for an owned walk
  // ({@link pauseForOwnedWalks}). Approximation: how the original treats a walk under way when a pair is
  // matched is unconfirmed.
  const walkingTo = world.tryGet(a, MoveGoal)?.cell;
  if (isTravelling(world, a) && (walkingTo === undefined || aimsBeside(terrain, walkingTo, target))) return;
  const position = world.get(a, Position);
  const from = routeStartCell(terrain, position.x, position.y);
  const blocked = dynamicBlockOverlay(world, ctx, terrain);
  const regions = routeRegions(world, ctx, terrain);
  const standing = stationaryOwnedSettlers(world);
  const doorways = buildingDoorwayNodes(world, ctx, terrain);
  // Walk beside the partner, never onto its node or a doorway: the nearest node with an open side no other
  // settler stands on, then one another settler stands on, and a sealed nook only when nothing else is
  // beside the partner, so a pair always meets. Equal picks keep the first node in scan order.
  let goal: NodeId | undefined;
  let goalSealed = false;
  let goalTaken = false;
  let goalDistance: Fixed | undefined;
  for (const offset of HEX_NEIGHBOUR_OFFSETS) {
    const hx = target.hx + footprintCellDx(target.hy, offset);
    const hy = target.hy + offset.dy;
    if (!terrain.inBounds(hx, hy)) continue;
    const node = terrain.nodeAt(hx, hy);
    if (
      !terrain.isWalkable(node) ||
      blocked.has(node) ||
      doorways.has(node) ||
      terrain.componentOf(from) !== terrain.componentOf(node) ||
      regions.unroutable(from, node)
    )
      continue;
    const sealed = !hasOpenSide(terrain, node, blocked);
    const taken = standing.at(hx, hy).length > 0;
    const centre = positionOfNode(hx, hy);
    const distance = worldDistance(position.x, position.y, centre.x, centre.y);
    if (
      goalDistance === undefined ||
      (goalSealed && !sealed) ||
      (goalSealed === sealed && goalTaken && !taken) ||
      (goalSealed === sealed && goalTaken === taken && distance < goalDistance)
    ) {
      goal = node;
      goalSealed = sealed;
      goalTaken = taken;
      goalDistance = distance;
    }
  }
  if (goal === undefined) {
    onUnreachable();
    return;
  }
  redirectRoute(world, a, goal);
}

function walkOwnedElsewhere(world: World, e: Entity): boolean {
  return world.has(e, PlayerOrder) || world.has(e, Fleeing) || world.has(e, Engagement);
}

function aimsBeside(terrain: TerrainGraph, goal: NodeId, target: HalfCellNode): boolean {
  return standsBeside({ hx: terrain.xOf(goal), hy: terrain.yOf(goal) }, target);
}

/**
 * Halt both halves and start their paired atomics on one shared `duration` clock so they finish together,
 * each atomic targeting the other half so the render faces them.
 */
export function startPairedAtomics(
  world: World,
  a: Entity,
  aAtomic: number,
  b: Entity,
  bAtomic: number,
  duration: number,
): void {
  clearNavState(world, a);
  clearNavState(world, b);
  startAtomic(world, a, aAtomic, { kind: 'idle' }, duration, b);
  startAtomic(world, b, bAtomic, { kind: 'idle' }, duration, a);
}
