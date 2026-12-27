import { hexDistanceBetween, type VehicleType } from '@open-northland/data';
import type { AiOrderOrigin } from '../../components/ai/order.js';
import {
  Chat,
  isIndestructible,
  NODE_PROGRESS_FULL,
  Owner,
  Position,
  Rider,
  supersedeVehicleOrders,
  unseatPassenger,
  Vehicle,
  type VehicleAttackTarget,
  VehicleDrive,
  VehicleMarchRoute,
  VehicleRoute,
  type VehicleStateView,
  VehicleStock,
  vehicleCommander,
  vehicleLoad,
} from '../../components/index.js';
import type { Command } from '../../core/commands/index.js';
import { contentIndex } from '../../core/content-index.js';
import type { Entity, World } from '../../ecs/world.js';
import type { BlockLanes, BlockOverlay } from '../../nav/block-overlay.js';
import { type HalfCellNode, hexagonRing, hexDistance, positionOfNode } from '../../nav/halfcell.js';
import { hasOpenSide } from '../../nav/nearest.js';
import {
  columnStepMiddles,
  findPath,
  isColumnStep,
  joinCorridor,
  straightenColumnSteps,
} from '../../nav/pathfinding/index.js';
import { ringSearch, STAND_SEARCH_CAP } from '../../nav/ring-search.js';
import type { NodeId, TerrainGraph, Traversal } from '../../nav/terrain/index.js';
import type { ContentContext, System, SystemContext } from '../context.js';
import {
  buildingDoorwayNodes,
  discOffsets,
  dynamicBlockOverlay,
  type VehicleDisc,
  vehicleAnchor,
  vehicleBlockedCells,
  vehicleDisc,
  vehicleFootprintNodes,
} from '../footprint/index.js';
import { landVehicleFits, vehicleClearance, vehicleStandable } from '../footprint/vehicle-clearance.js';
import { isTravelling, redirectRoute } from '../movement/nav-state.js';
import { walkTurnSteps } from '../movement/turning.js';
import { recordAiOrder } from '../orders/ai-lifecycle.js';
import {
  awaitsDraughtAnimal,
  isShipVehicle,
  isSiegeVehicle,
  vehicleTraversal,
} from '../readviews/vehicles.js';
import { atomicHoldsSettler } from '../settlers/atomics/busy.js';
import { stationaryOwnedSettlers } from '../settlers/planner/spacing.js';
import { endChat } from '../social/gossip/drive.js';
import type { NodeBuckets } from '../spatial/nodes.js';
import { leaveCarrier } from './boarding.js';
import { pinnedTraderAshore, turnToVehicle } from './crew.js';
import { cartDragTicks, cartSpeedLossPercent } from './drag.js';
import {
  facingOfStep,
  restingHelm,
  sailLeg,
  shipCourse,
  swingHull,
  VEHICLE_TURN_TICKS_PER_DIRECTION,
} from './helm.js';
import type { VehicleOrderRoutes } from './order-routes.js';
import { seaRegions } from './sea-regions.js';
import { seaRoutePastVehicles } from './sea-route-memo.js';

// The mover of docs/formats/VEHICLES.md "Movement": a goto is refused without a commander or for a
// target off the vehicle's continent, reaches as far as the continent or sea does (deviation: the
// original holds a goto to a walk range), the route runs over the shared graph, on land or on water by
// the vehicle's traversal class, through nodes the vehicle passes (`vehicleWalkBlocks`: a
// land vehicle squeezes through narrow gaps) to a goal it may stand on (`vehicleRestBlocks`: the plain
// free-size class). Each leg takes the ground's move period, a column step's too, plus its turn (a
// ship turns under way, `helm.ts`), the footprint travels with the anchor and shoves the settlers it
// lands on. A ship that starts a drive leaves its mooring; one on a dock drive moors again where it
// arrives (`dock.ts`).

/** A column step's length in map points, the longest step a route takes: the most a route's first node
 *  lies from where it leaves. */
const LONGEST_STEP_POINTS = 2;

/** How far around a clicked target the goto looks for a node the vehicle may stand on, in hexagon rings. */
export const VEHICLE_TARGET_SNAP_RADIUS = 9;

/** The move period terms: a map point takes `max(MIN_PERIOD, (g * PERIOD_PER_CLASS + PERIOD_BASE) << siege)`
 *  ticks, `g` the roughness of the node it leaves (original behavior), plus a laden cart's drag on top of
 *  the whole (`drag.ts`, a named addition). */
const MOVE_PERIOD_BASE = 4;
const MOVE_PERIOD_PER_CLASS = 2;
const MOVE_PERIOD_MIN = 3;
/** The catapult crosses a node in twice the period: a one-bit shift of the sum. */
const SIEGE_PERIOD_SHIFT = 1;
/** The ticks a vehicle spends crossing one map point from a node whose ground reads class `g`. */
export function vehicleMovePeriod(g: number, siege: boolean): number {
  const period = (g * MOVE_PERIOD_PER_CLASS + MOVE_PERIOD_BASE) << (siege ? SIEGE_PERIOD_SHIFT : 0);
  return Math.max(MOVE_PERIOD_MIN, period);
}

/** The progress a tick adds toward {@link NODE_PROGRESS_FULL} under `period`: `(period + 9999) / period`,
 *  the original's integer division. */
export function vehicleProgressPerTick(period: number): number {
  return Math.floor((period + NODE_PROGRESS_FULL - 1) / period);
}

/** The continent key a vehicle's goto compares: the anchor's static component, a land or a water
 *  label alike. -1 on a node no mover enters. */
function continentOf(terrain: TerrainGraph, node: NodeId): number {
  return terrain.componentOf(node);
}

/** Which nodes a vehicle's size passes: the test, and the live lane of the nodes the plain free-size
 *  class test closes, which a route search reads as an array instead of calling the test. `squeezes`
 *  says the test may still pass a node of that lane ({@link landVehicleFits}). */
interface SizePasses {
  readonly fits: (node: NodeId) => boolean;
  readonly below: Uint8Array;
  readonly squeezes: boolean;
}

/** Whether `type` may pass a node by its size: a ship by the water's free-size class, a land vehicle by
 *  {@link landVehicleFits}. */
function vehiclePasses(
  world: World,
  ctx: ContentContext,
  terrain: TerrainGraph,
  type: VehicleType,
): SizePasses {
  if (vehicleTraversal(type) === 'land') {
    return {
      fits: landVehicleFits(world, ctx, terrain, type.logicSize),
      below: vehicleClearance(world, ctx, terrain).belowLane(type.logicSize),
      squeezes: true,
    };
  }
  return standablePasses(world, ctx, terrain, type.logicSize);
}

function standablePasses(
  world: World,
  ctx: ContentContext,
  terrain: TerrainGraph,
  logicSize: number,
): SizePasses {
  return {
    fits: vehicleStandable(world, ctx, terrain, logicSize),
    below: vehicleClearance(world, ctx, terrain).belowLane(logicSize),
    squeezes: false,
  };
}

/**
 * The walk-block a vehicle routes under: ground blockers, nodes its size does not pass
 * ({@link vehiclePasses}), and every other vehicle's standing cells. Its own cells are exempt so a
 * catapult can step through its own ring, but never where another vehicle's disc covers them too, or
 * one vehicle would creep onto another. A vehicle already standing in another's disc may still leave
 * it over nodes no nearer that vehicle's anchor.
 */
export function vehicleWalkBlocks(
  world: World,
  ctx: ContentContext,
  terrain: TerrainGraph,
  vehicle: Entity,
  type: VehicleType,
): BlockOverlay {
  return blocksUnder(world, ctx, terrain, vehicle, vehiclePasses(world, ctx, terrain, type), 'transit');
}

/**
 * The walk-block a vehicle's stopping place is chosen under: {@link vehicleWalkBlocks} with the plain
 * free-size class, so a vehicle never parks in a gap it may only pass, where its disc would seal the
 * lane for other vehicles. For goals, parking and firing spots; a route still runs under the walk-block.
 */
export function vehicleRestBlocks(
  world: World,
  ctx: ContentContext,
  terrain: TerrainGraph,
  vehicle: Entity,
  type: VehicleType,
): BlockOverlay {
  return blocksUnder(
    world,
    ctx,
    terrain,
    vehicle,
    standablePasses(world, ctx, terrain, type.logicSize),
    'rest',
  );
}

/** Another vehicle's disc that `vehicle`'s anchor stands in, and how far that anchor lies from its centre. */
interface OverlappedDisc {
  readonly hx: number;
  readonly hy: number;
  readonly radius: number;
  readonly from: number;
}

const NO_DISCS: readonly OverlappedDisc[] = [];

/** Whether `vehicle`'s anchor stands inside another vehicle's disc: more than its own disc covers it. */
function standsInAnotherVehicle(
  world: World,
  ctx: ContentContext,
  terrain: TerrainGraph,
  vehicle: Entity,
): boolean {
  const anchor = vehicleAnchor(world, vehicle);
  if (anchor === null || !terrain.inBounds(anchor.hx, anchor.hy)) return false;
  return (vehicleBlockedCells(world, ctx, terrain).get(terrain.nodeAt(anchor.hx, anchor.hy)) ?? 0) > 1;
}

/** Whether a vehicle of `radius` standing on `centre` would share a cell with another vehicle's disc,
 *  given the cells its own disc covers now (`own`, or every one while it stands elsewhere). */
function sharesCell(
  terrain: TerrainGraph,
  cover: ReadonlyMap<NodeId, number>,
  centre: HalfCellNode,
  radius: number,
  own: (node: NodeId) => boolean,
): boolean {
  for (const offset of discOffsets(radius, centre.hy)) {
    const hx = centre.hx + offset.hx;
    const hy = centre.hy + offset.hy;
    if (!terrain.inBounds(hx, hy)) continue;
    const node = terrain.nodeAt(hx, hy);
    if ((cover.get(node) ?? 0) > (own(node) ? 1 : 0)) return true;
  }
  return false;
}

/** Whether `vehicle`'s disc shares a cell with another vehicle's disc: the two bodies touch. */
export function touchesAnotherVehicle(
  world: World,
  ctx: ContentContext,
  terrain: TerrainGraph,
  vehicle: Entity,
  type: VehicleType,
): boolean {
  const anchor = vehicleAnchor(world, vehicle);
  if (anchor === null) return false;
  return sharesCell(terrain, vehicleBlockedCells(world, ctx, terrain), anchor, type.logicSize, () => true);
}

/** Whether `vehicle` standing on a node would keep its disc clear of every other vehicle's disc. Read
 *  within one decision, like {@link vehicleClearance}. */
export function vehicleBodyClear(
  world: World,
  ctx: ContentContext,
  terrain: TerrainGraph,
  vehicle: Entity,
  type: VehicleType,
): (node: NodeId) => boolean {
  const cover = vehicleBlockedCells(world, ctx, terrain);
  const isOwn = discCellTest(terrain, vehicleDisc(world, ctx.content, vehicle));
  return (node) => !sharesCell(terrain, cover, nodeOf(terrain, node), type.logicSize, isOwn);
}

/** Whether a node is one of the cells `disc` covers, read off the disc without listing it. */
function discCellTest(terrain: TerrainGraph, disc: VehicleDisc | null): (node: NodeId) => boolean {
  if (disc === null) return () => false;
  const { hx, hy, radius } = disc;
  return (node) => hexDistanceBetween(terrain.xOf(node), terrain.yOf(node), hx, hy) <= radius;
}

/** The cells `disc` covers on the map. */
function discCells(terrain: TerrainGraph, disc: VehicleDisc | null): NodeId[] {
  const cells: NodeId[] = [];
  if (disc === null) return cells;
  for (const offset of discOffsets(disc.radius, disc.hy)) {
    const hx = disc.hx + offset.hx;
    const hy = disc.hy + offset.hy;
    if (terrain.inBounds(hx, hy)) cells.push(terrain.nodeAt(hx, hy));
  }
  return cells;
}

/** The other vehicles' discs `vehicle`'s anchor stands in. Walks every vehicle, but only for one already
 *  inside another's disc, which no drive of an equal or larger vehicle leads into. */
function overlappedDiscs(
  world: World,
  ctx: ContentContext,
  terrain: TerrainGraph,
  vehicle: Entity,
): readonly OverlappedDisc[] {
  const anchor = vehicleAnchor(world, vehicle);
  if (anchor === null || !standsInAnotherVehicle(world, ctx, terrain, vehicle)) return NO_DISCS;
  const types = contentIndex(ctx.content).vehicles;
  const discs: OverlappedDisc[] = [];
  for (const other of world.query(Vehicle, Position)) {
    if (other === vehicle) continue;
    const centre = vehicleAnchor(world, other);
    const type = types.get(world.get(other, Vehicle).vehicleType);
    if (centre === null || type === undefined) continue;
    const from = hexDistance(anchor, centre);
    if (from <= type.logicSize) discs.push({ hx: centre.hx, hy: centre.hy, radius: type.logicSize, from });
  }
  return discs;
}

/** `rest` judges a place to stop, `transit` a node to pass, which may also lead out of a disc the
 *  vehicle already stands in. */
type BlockUse = 'rest' | 'transit';

const NO_VEHICLE_CELLS: ReadonlyMap<NodeId, number> = new Map();

/** {@link vehicleWalkBlocks} without the other vehicles' cells: what a route through them is found under
 *  ({@link vehicleRouteTo}). */
export function vehicleGroundBlocks(
  world: World,
  ctx: ContentContext,
  terrain: TerrainGraph,
  vehicle: Entity,
  type: VehicleType,
): BlockOverlay {
  const passes = vehiclePasses(world, ctx, terrain, type);
  return blocksUnder(world, ctx, terrain, vehicle, passes, 'transit', undefined, NO_VEHICLE_CELLS);
}

function blocksUnder(
  world: World,
  ctx: ContentContext,
  terrain: TerrainGraph,
  vehicle: Entity,
  passes: SizePasses,
  use: BlockUse,
  answers?: Map<NodeId, boolean>,
  vehicles: ReadonlyMap<NodeId, number> = vehicleBlockedCells(world, ctx, terrain),
): BlockOverlay {
  const ground = dynamicBlockOverlay(world, ctx, terrain);
  const { fits, below } = passes;
  const ownDisc = vehicleDisc(world, ctx.content, vehicle);
  const own = discCellTest(terrain, ownDisc);
  const overlapped = use === 'transit' ? overlappedDiscs(world, ctx, terrain, vehicle) : NO_DISCS;
  const coveredByOthers = (node: NodeId): boolean => {
    const others = (vehicles.get(node) ?? 0) - (own(node) ? 1 : 0);
    if (others === 0) return false;
    let leaving = 0;
    for (const disc of overlapped) {
      const dist = hexDistanceBetween(terrain.xOf(node), terrain.yOf(node), disc.hx, disc.hy);
      if (dist > disc.radius) continue;
      if (dist < disc.from) return true;
      leaving++;
    }
    return leaving < others;
  };
  const has = (node: NodeId): boolean => {
    const held = answers?.get(node);
    if (held !== undefined) return held;
    const answer = ground.has(node) || !fits(node) || coveredByOthers(node);
    answers?.set(node, answer);
    return answer;
  };
  const size = ground.size + vehicles.size + 1; // never empty: the clearance term is not a set
  // The same membership as lanes: the ground, the size test's closed nodes, and the cells another
  // vehicle covers, the only nodes `coveredByOthers` can close. Copied once per world version.
  let laneVersion = -1;
  let lanes: BlockLanes | undefined;
  const blockLanes = (): BlockLanes | undefined => {
    if (lanes !== undefined && laneVersion === world.mutationVersion) return lanes;
    const groundLanes = ground.blockLanes?.();
    if (groundLanes === undefined || groundLanes.extra !== undefined || groundLanes.players !== undefined) {
      return undefined;
    }
    const covers = vehicles.size > 0 || overlapped.length > 0;
    if (passes.squeezes) {
      // A squeeze and another vehicle's cover are tested per node, where the plain class test fails or
      // a vehicle's cells lie; every other node is open or the ground's.
      let unsure = below;
      if (covers) {
        unsure = new Uint8Array(below);
        for (const node of vehicles.keys()) unsure[node] = 1;
        for (const node of discCells(terrain, ownDisc)) unsure[node] = 1;
      }
      lanes = { bytes: groundLanes.bytes, extra: undefined, players: undefined, hostile: 0, unsure };
    } else {
      let extra = groundLanes.bytes;
      if (covers) {
        extra = new Uint8Array(groundLanes.bytes);
        for (const node of vehicles.keys()) if (coveredByOthers(node)) extra[node] = 1;
        for (const node of discCells(terrain, ownDisc)) if (coveredByOthers(node)) extra[node] = 1;
      }
      lanes = { bytes: below, extra, players: undefined, hostile: 0 };
    }
    laneVersion = world.mutationVersion;
    return lanes;
  };
  return { has, size, blockLanes };
}

/**
 * Snap a clicked target to the node the vehicle may stand on: the target itself, else the first node in
 * hexagon-ring order out to `radius` ({@link VEHICLE_TARGET_SNAP_RADIUS} by default) that is on the map,
 * open under the vehicle's rest block ({@link vehicleRestBlocks}), on the vehicle's continent and not
 * `exclude`d. Null when nothing qualifies.
 */
export function snapVehicleTarget(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  vehicle: Entity,
  target: HalfCellNode,
  options: { readonly radius?: number; readonly exclude?: (node: NodeId) => boolean } = {},
): NodeId | null {
  const state = world.tryGet(vehicle, Vehicle);
  const anchor = vehicleAnchor(world, vehicle);
  if (state === undefined || anchor === null || !terrain.inBounds(anchor.hx, anchor.hy)) return null;
  const type = contentIndex(ctx.content).vehicles.get(state.vehicleType);
  if (type === undefined) return null;
  const continent = continentOf(terrain, terrain.nodeAt(anchor.hx, anchor.hy));
  if (continent < 0) return null;
  const blocked = vehicleRestBlocks(world, ctx, terrain, vehicle, type);
  const radius = options.radius ?? VEHICLE_TARGET_SNAP_RADIUS;
  for (let r = 0; r <= radius; r++) {
    for (const { point } of hexagonRing(target, r)) {
      if (!terrain.inBounds(point.hx, point.hy)) continue;
      const node = terrain.nodeAt(point.hx, point.hy);
      if (continentOf(terrain, node) !== continent || blocked.has(node)) continue;
      if (options.exclude?.(node) === true) continue;
      return node;
    }
  }
  return null;
}

export function refuseMove(
  world: World,
  ctx: SystemContext,
  vehicle: Entity,
  reason: 'noCommander' | 'noPath' | 'noAnimal',
): void {
  ctx.events.emit({
    kind: 'vehicleMoveRefused',
    entity: vehicle,
    player: world.tryGet(vehicle, Owner)?.player ?? null,
    reason,
  });
}

/**
 * Drive `vehicle` to `goal`, an already snapped node: the route is found now ({@link vehicleRouteTo})
 * and the drive starts its first leg on the next movement pass. False when no route exists. A drive
 * already under way is replaced.
 */
export function startVehicleDrive(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  vehicle: Entity,
  goal: NodeId,
  orders?: VehicleOrderRoutes,
): boolean {
  const route = vehicleRouteTo(world, ctx, terrain, vehicle, goal, orders);
  if (route === null) return false;
  castOff(world, vehicle);
  deliverRoute(world, ctx, vehicle, nodeOf(terrain, goal), route);
  return true;
}

/** A route this many nodes longer than the straight run to its goal is a detour worth weighing against
 *  the other goals; a shorter one is driven without looking further. */
const DIRECT_ROUTE_SLACK_NODES = 4;

/**
 * Drive `vehicle` to whichever of `goals`, snapped nodes listed nearest first, has the shortest route: the
 * first whose route runs about straight, else the shortest of them all, so a goal near as the crow flies
 * but a long way around obstacles loses to one a little farther in the open. False when none has a route.
 */
export function startVehicleDriveToNearest(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  vehicle: Entity,
  goals: readonly NodeId[],
): boolean {
  const anchor = vehicleAnchor(world, vehicle);
  if (anchor === null) return false;
  let best: { readonly goal: NodeId; readonly route: HalfCellNode[] } | null = null;
  for (const goal of goals) {
    const route = vehicleRouteTo(world, ctx, terrain, vehicle, goal);
    if (route === null) continue;
    if (best === null || route.length < best.route.length) best = { goal, route };
    const straight = hexDistance(anchor, nodeOf(terrain, goal));
    if (route.length <= straight + DIRECT_ROUTE_SLACK_NODES) break;
  }
  if (best === null) return false;
  castOff(world, vehicle);
  deliverRoute(world, ctx, vehicle, nodeOf(terrain, best.goal), best.route);
  return true;
}

/** Casting off: a walk that starts clears the moored flag (original behavior), and a goal held for
 *  boarding is consumed by the drive that replaces it. */
function castOff(world: World, vehicle: Entity): void {
  const state = world.get(vehicle, Vehicle);
  if (!state.moored && state.heldGoal === null && state.heldDock === null) return;
  const live = world.mut(vehicle, Vehicle);
  live.moored = false;
  live.heldGoal = null;
  live.heldDock = null;
}

/** Hand `vehicle` `route` to `goal`: a drive starts, or one under way finishes its leg, a ship keeping
 *  its way, and follows the new route beyond it. */
function deliverRoute(
  world: World,
  ctx: ContentContext,
  vehicle: Entity,
  goal: HalfCellNode,
  route: readonly HalfCellNode[],
): void {
  const drive = world.tryMut(vehicle, VehicleDrive);
  if (drive === undefined) {
    const state = world.get(vehicle, Vehicle);
    const type = contentIndex(ctx.content).vehicles.get(state.vehicleType);
    world.add(vehicle, VehicleDrive, {
      goal,
      step: 0,
      from: null,
      progress: 0,
      increment: 0,
      helm: type !== undefined && isShipVehicle(type) ? restingHelm(state.facing) : null,
    });
  } else {
    drive.goal = goal;
    drive.step = 0;
    drive.chaseLost = undefined;
  }
  const held = world.tryGet(vehicle, VehicleRoute);
  if (held === undefined) world.add(vehicle, VehicleRoute, { nodes: route });
  else if (held.nodes !== route) world.mut(vehicle, VehicleRoute).nodes = route; // a held route drives on as is
}

/**
 * Start the drive to `aimed` a held goto found its route for when the crew was asked in: the vehicle has
 * stood still since, so the route still leads from its node, and a node that closed meanwhile re-routes
 * at step time. A goal another vehicle took meanwhile moves beside it ({@link freeGoal}). Without such a
 * route, ending at the goal and leaving from beside the vehicle, the route is found now. False when none
 * exists.
 */
export function startHeldDrive(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  vehicle: Entity,
  aimed: NodeId,
): boolean {
  const goal = freeGoal(world, ctx, terrain, vehicle, aimed);
  const held = world.tryGet(vehicle, VehicleRoute)?.nodes;
  const anchor = vehicleAnchor(world, vehicle);
  const first = held?.[0];
  const last = held?.at(-1);
  const fits =
    held !== undefined &&
    !world.has(vehicle, VehicleDrive) &&
    anchor !== null &&
    first !== undefined &&
    last !== undefined &&
    terrain.nodeAtClamped(last.hx, last.hy) === goal &&
    hexDistance(anchor, first) <= LONGEST_STEP_POINTS;
  if (!fits) return startVehicleDrive(world, ctx, terrain, vehicle, goal);
  castOff(world, vehicle);
  deliverRoute(world, ctx, vehicle, nodeOf(terrain, goal), held);
  return true;
}

/**
 * `goal`, or, when another vehicle has come to stand on it since it was chosen, the first node in ring
 * order around it this vehicle may stand on that is no house's doorway; `goal` itself when there is none,
 * and for a docking ship, whose goal is a node of its dock ring. Vehicles sent to one spot, such as
 * traders' carts at one house, would otherwise give up behind the no-path note as soon as the first one
 * arrives (this build's choice: the original's vehicles set no blocked bit to give up on).
 */
export function freeGoal(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  vehicle: Entity,
  goal: NodeId,
): NodeId {
  if (!otherVehicleCovers(world, ctx, terrain, vehicle, goal)) return goal;
  if (world.get(vehicle, Vehicle).task === 'docks') return goal;
  const doors = buildingDoorwayNodes(world, ctx, terrain);
  const taken = (node: NodeId): boolean =>
    doors.has(node) || otherVehicleCovers(world, ctx, terrain, vehicle, node);
  return snapVehicleTarget(world, ctx, terrain, vehicle, nodeOf(terrain, goal), { exclude: taken }) ?? goal;
}

/** Whether a vehicle other than `vehicle` covers `node` with its disc, which the walk-block's exemption
 *  of a vehicle's own cells hides where both discs meet. */
function otherVehicleCovers(
  world: World,
  ctx: ContentContext,
  terrain: TerrainGraph,
  vehicle: Entity,
  node: NodeId,
): boolean {
  const cover = vehicleBlockedCells(world, ctx, terrain).get(node) ?? 0;
  if (cover === 0) return false;
  return cover > (discCellTest(terrain, vehicleDisc(world, ctx.content, vehicle))(node) ? 1 : 0);
}

/**
 * A drive whose next step closed since its route was found ({@link stepClosed}). A step only another
 * vehicle closed, on the way to a goal no other vehicle took, is entered as it stands, as the original's
 * vehicles pass each other (`enter`, with no search). Otherwise the drive re-routes to its goal, moved
 * beside it when another vehicle now stands there ({@link freeGoal}): `rerouted` starts the fresh route
 * on the next tick, `none` gives up. A docking ship keeps its dock node, so while a vehicle under way
 * crosses that node it `waits` where it is instead of giving up on a goal the crossing frees again
 * (this build's choice: a fleet's ships cross each other's dock nodes on the way to their own).
 */
function rerouteAtBlock(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  e: Entity,
  type: VehicleType,
  aimed: HalfCellNode,
  from: NodeId,
  next: NodeId,
): 'enter' | 'rerouted' | 'waits' | 'none' {
  const aimedNode = terrain.nodeAtClamped(aimed.hx, aimed.hy);
  const goal = freeGoal(world, ctx, terrain, e, aimedNode);
  const ground = vehicleGroundBlocks(world, ctx, terrain, e, type);
  if (goal === aimedNode && !stepClosed(terrain, ground, vehicleTraversal(type), from, next)) return 'enter';
  if (startVehicleDrive(world, ctx, terrain, e, goal)) return 'rerouted';
  const docking = world.get(e, Vehicle).task === 'docks';
  return docking && movingVehicleCovers(world, ctx, terrain, e, goal) ? 'waits' : 'none';
}

/** Whether a vehicle other than `vehicle` that is under way covers `node` with its disc and does not
 *  wait, however indirectly, on `vehicle` itself: a docking ship held over the next one's dock node may
 *  wait in turn, and a ring of such ships would wait for each other for good. A walk over the driving
 *  vehicles along the chain, each visited once, run only when a docking ship's route is blocked. */
function movingVehicleCovers(
  world: World,
  ctx: ContentContext,
  terrain: TerrainGraph,
  vehicle: Entity,
  node: NodeId,
): boolean {
  const footprint = (e: Entity): readonly NodeId[] => vehicleFootprintNodes(world, ctx.content, terrain, e);
  const movers = [...world.query(Vehicle, VehicleDrive)];
  const seen = new Set<Entity>([vehicle]);
  /** Whether `waiter` might wait on a chain of movers that leads back into `seen`. */
  const waitsOnSeen = (waiter: Entity): boolean => {
    if (world.get(waiter, Vehicle).task !== 'docks') return false;
    const { goal } = world.get(waiter, VehicleDrive);
    const goalNode = terrain.nodeAtClamped(goal.hx, goal.hy);
    for (const other of movers) {
      if (other === waiter || !footprint(other).includes(goalNode)) continue;
      if (seen.has(other)) return true;
      seen.add(other);
      if (waitsOnSeen(other)) return true;
    }
    return false;
  };
  for (const other of movers) {
    if (other === vehicle || !footprint(other).includes(node)) continue;
    seen.add(other);
    if (!waitsOnSeen(other)) return true;
  }
  return false;
}

/**
 * Whether `blocks` closes the step from `from` to `next`: its destination, or, on a column step, both
 * nodes of the row it skips. A middle is open only where a `traversal` mover may stand on it, `blocks`
 * leaves it and the ground joins it to both ends, so a column step never squeezes past water, a cliff or
 * a closed edge (one off the map counts closed). A human's walk is cut when either closes
 * (`landscape/routes.ts`) and its new search takes the column step again while the other stays open; a
 * leg test reads the blocks standing now, so it allows the step past one closed side, or a side closed
 * before the search would refuse it forever.
 */
function stepClosed(
  terrain: TerrainGraph,
  blocks: BlockOverlay,
  traversal: Traversal,
  from: NodeId,
  next: NodeId,
): boolean {
  if (blocks.has(next)) return true;
  if (!isColumnStep(terrain, from, next)) return false;
  const [west, east] = columnStepMiddles(terrain, from, next);
  const passable = (middle: NodeId | undefined): boolean =>
    middle !== undefined &&
    terrain.traversable(middle, traversal) &&
    !blocks.has(middle) &&
    terrain.joined(from, middle) &&
    terrain.joined(middle, next);
  return !passable(west) && !passable(east);
}

/** End `vehicle`'s drive, its route with it. */
export function endDrive(world: World, vehicle: Entity): void {
  world.remove(vehicle, VehicleDrive);
  world.remove(vehicle, VehicleRoute);
}

/** Cut a drive's route after the leg under way. False when no drive stands. */
export function cutRoute(world: World, vehicle: Entity): boolean {
  if (!world.has(vehicle, VehicleDrive)) return false;
  if (routeAhead(world, vehicle) > 0) {
    world.mut(vehicle, VehicleRoute).nodes = [];
    world.mut(vehicle, VehicleDrive).step = 0;
  }
  return true;
}

/**
 * {@link cutRoute} for a fight, keeping a march's route to rejoin: the drive ends after the leg under way,
 * or, where that leg ends on a node the vehicle may only pass or in another vehicle's cells, after the
 * first node ahead it may stand on. Cut in such a gap, the drive's end would start a drive out of it
 * ({@link settleOutOfGap}) that the next pass's cut ends again, and the vehicle would stand there for
 * good. False when no drive stands.
 */
export function cutRouteAtRest(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  vehicle: Entity,
): boolean {
  const drive = world.tryGet(vehicle, VehicleDrive);
  if (drive === undefined) return false;
  const route = world.tryGet(vehicle, VehicleRoute)?.nodes ?? [];
  const ahead = route.length - drive.step;
  if (ahead <= 0) return true;
  const kept = legsToRest(world, ctx, terrain, vehicle, route, drive.step);
  if (kept >= ahead) return true;
  keepMarchRoute(world, vehicle);
  world.mut(vehicle, VehicleRoute).nodes = route.slice(drive.step, drive.step + kept);
  world.mut(vehicle, VehicleDrive).step = 0;
  return true;
}

/** How many nodes of `route` from `step` a land vehicle still enters to stand where it may rest: none
 *  where it may rest on the node it is on, or where no node ahead lets it. */
function legsToRest(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  vehicle: Entity,
  route: readonly HalfCellNode[],
  step: number,
): number {
  const type = contentIndex(ctx.content).vehicles.get(world.get(vehicle, Vehicle).vehicleType);
  const anchor = vehicleAnchor(world, vehicle);
  if (type === undefined || anchor === null || vehicleTraversal(type) !== 'land') return 0;
  const standable = vehicleStandable(world, ctx, terrain, type.logicSize);
  const rests = (at: HalfCellNode): boolean => {
    const node = terrain.nodeAtClamped(at.hx, at.hy);
    return standable(node) && !otherVehicleCovers(world, ctx, terrain, vehicle, node);
  };
  if (rests(anchor)) return 0;
  for (let i = step; i < route.length; i++) {
    const at = route[i];
    if (at !== undefined && rests(at)) return i + 1 - step;
  }
  return 0;
}

/** How far (Manhattan half-cell nodes) a march may stand from its kept route and still rejoin it.
 *  Authored: past a chase within a catapult's range band, far under a route across a continent. */
const MARCH_REJOIN_HOP_NODES = 48;

/** Keep the rest of `vehicle`'s march route when a fight is about to cut it: only a drive to the march's
 *  own goal is the march's, a chase is not. */
function keepMarchRoute(world: World, vehicle: Entity): void {
  const { march } = world.get(vehicle, Vehicle);
  const drive = world.tryGet(vehicle, VehicleDrive);
  const route = world.tryGet(vehicle, VehicleRoute);
  if (march === null || drive === undefined || route === undefined) return;
  if (drive.goal.hx !== march.goal.hx || drive.goal.hy !== march.goal.hy) return;
  if (drive.step >= route.nodes.length) return;
  // A route a fight already cut short no longer leads to the goal: the rest it kept then stands.
  const end = route.nodes[route.nodes.length - 1];
  if (end === undefined || end.hx !== march.goal.hx || end.hy !== march.goal.hy) return;
  // Copied nodes: the cut drive keeps the same ones, and a save holds no object twice.
  const nodes = route.nodes.slice(drive.step).map(({ hx, hy }) => ({ hx, hy }));
  const kept = { goal: { hx: march.goal.hx, hy: march.goal.hy }, nodes };
  if (world.has(vehicle, VehicleMarchRoute)) {
    const live = world.mut(vehicle, VehicleMarchRoute);
    live.goal = kept.goal;
    live.nodes = kept.nodes;
  } else world.add(vehicle, VehicleMarchRoute, kept);
}

/**
 * Drive `vehicle` back onto the march route to `goal` a fight cut short: a short hop onto the kept
 * route near where it stands, then the kept rest of the way (`joinCorridor`, which also bounds the hop
 * and cuts any loop). False with no kept route to `goal` or no short way onto it, which leaves a full
 * route to the caller; the kept route is used once.
 */
export function rejoinMarch(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  vehicle: Entity,
  goal: HalfCellNode,
): boolean {
  const kept = world.tryGet(vehicle, VehicleMarchRoute);
  if (kept === undefined) return false;
  world.remove(vehicle, VehicleMarchRoute);
  const type = contentIndex(ctx.content).vehicles.get(world.get(vehicle, Vehicle).vehicleType);
  const anchor = vehicleAnchor(world, vehicle);
  if (type === undefined || anchor === null || kept.goal.hx !== goal.hx || kept.goal.hy !== goal.hy) {
    return false;
  }
  const joined = joinCorridor(
    terrain,
    kept.nodes.map(({ hx, hy }) => terrain.nodeAtClamped(hx, hy)),
    terrain.nodeAtClamped(anchor.hx, anchor.hy),
    terrain.nodeAtClamped(goal.hx, goal.hy),
    vehicleWalkBlocks(world, ctx, terrain, vehicle, type),
    { explored: 0 },
    MARCH_REJOIN_HOP_NODES,
    vehicleTraversal(type),
  );
  if (joined === null) return false;
  deliverRoute(world, ctx, vehicle, { hx: goal.hx, hy: goal.hy }, drivenNodes(terrain, joined));
  return true;
}

/** The nodes a drive still has to enter. */
function routeAhead(world: World, vehicle: Entity): number {
  const nodes = world.tryGet(vehicle, VehicleRoute)?.nodes.length ?? 0;
  return Math.max(0, nodes - (world.tryGet(vehicle, VehicleDrive)?.step ?? 0));
}

/**
 * The nodes a drive from the vehicle's anchor to `goal` would enter, the first next; null when no route
 * exists or another vehicle stands on `goal`. The route keeps out of other vehicles' cells where a way
 * around them exists and passes through them where none does: the original's parked vehicles set no
 * blocked bit, and going around is this build's preference, never a wall. The search that ignores
 * vehicles runs first, so an unreachable goal costs one search, and the one around them runs only when
 * that route enters another vehicle's cells.
 */
export function vehicleRouteTo(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  vehicle: Entity,
  goal: NodeId,
  orders?: VehicleOrderRoutes,
): HalfCellNode[] | null {
  const state = world.get(vehicle, Vehicle);
  const anchor = vehicleAnchor(world, vehicle);
  const type = contentIndex(ctx.content).vehicles.get(state.vehicleType);
  if (anchor === null || type === undefined) return null;
  const start = terrain.nodeAtClamped(anchor.hx, anchor.hy);
  // The synchronous search cannot change these blockers; keep its repeated node probes local.
  // One size test for both searches: a land vehicle's squeeze answers are held per test.
  const passes = vehiclePasses(world, ctx, terrain, type);
  const blocked = blocksUnder(world, ctx, terrain, vehicle, passes, 'transit', new Map<NodeId, boolean>());
  const traversal = vehicleTraversal(type);
  if (traversal === 'water' && start !== goal && !sailsTo(world, ctx, terrain, type, start, goal))
    return null;
  if (start !== goal && blocked.has(goal)) return null;
  const group = `${world.tryGet(vehicle, Owner)?.player ?? -1}:${traversal}:${type.logicSize}`;
  const borrowed = orders?.borrow(terrain, group, blocked, start, goal, traversal) ?? null;
  if (borrowed !== null) return drivenNodes(terrain, borrowed);
  const pastVehicles = blocksUnder(
    world,
    ctx,
    terrain,
    vehicle,
    passes,
    'transit',
    undefined,
    NO_VEHICLE_CELLS,
  );
  // A ship clear of other vehicles reads only its water's classes, so its route is held across orders.
  const held =
    traversal === 'water' && type.logicSize > 0 && !standsInAnotherVehicle(world, ctx, terrain, vehicle);
  const blind = held
    ? seaRoutePastVehicles(world, ctx, terrain, type.logicSize, start, goal, pastVehicles)
    : findPath(terrain, start, goal, pastVehicles, undefined, traversal);
  if (blind === null) return null;
  const meetsVehicle = blind.some((node, i) => i > 0 && blocked.has(node));
  const around = meetsVehicle ? findPath(terrain, start, goal, blocked, undefined, traversal) : blind;
  // Only a route clear of other vehicles is offered: the group joins one under their cells.
  if (around !== null) orders?.offer(group, around);
  return drivenNodes(terrain, around ?? blind);
}

/** The nodes a drive along node `path` enters, the first next. Original behavior: every vehicle, a ship
 *  too, walks a column straight (`straightenColumnSteps`). */
function drivenNodes(terrain: TerrainGraph, path: readonly NodeId[]): HalfCellNode[] {
  return straightenColumnSteps(terrain, path)
    .slice(1)
    .map((node) => nodeOf(terrain, node));
}

/** Whether `goal` lies in a part of the sea a ship of `type` on `start` can sail into: a lookup that
 *  refutes a goal past a strait too narrow for the hull before the search floods the whole sea. */
function sailsTo(
  world: World,
  ctx: ContentContext,
  terrain: TerrainGraph,
  type: VehicleType,
  start: NodeId,
  goal: NodeId,
): boolean {
  const regions = seaRegions(world, ctx, terrain, type.logicSize);
  return regions.regionsFrom(start).includes(regions.regionOf(goal));
}

export function nodeOf(terrain: TerrainGraph, node: NodeId): HalfCellNode {
  const { x, y } = terrain.coordsOf(node);
  return { hx: x, hy: y };
}

/**
 * A ship arriving on its dock drive lies moored where it stopped, its door on the stored mooring point
 * (the original sets the flag when the dock clip ends; approximation: the clip has no
 * graphics record here, so the ship moors on the arrival tick).
 */
export function moorVehicle(world: World, ctx: SystemContext, vehicle: Entity): void {
  world.mut(vehicle, Vehicle).task = 'none';
  moorAtMooring(world, ctx, vehicle);
}

/** Lay the ship moored, its door on the stored mooring point, and tell its owner. */
function moorAtMooring(world: World, ctx: SystemContext, vehicle: Entity): void {
  const live = world.mut(vehicle, Vehicle);
  if (live.mooring === null) return;
  live.moored = true;
  ctx.events.emit({
    kind: 'vehicleDocked',
    entity: vehicle,
    player: world.tryGet(vehicle, Owner)?.player ?? null,
    at: { hx: live.mooring.hx, hy: live.mooring.hy },
  });
}

/**
 * A ship ending a drive that was no dock moors by itself when its commander is not aboard and open
 * land lies on the ring at its door distance, the first such node in ring order becoming its mooring
 * point; with the commander aboard it stays at sea (original behavior, unconfirmed against the running
 * original).
 */
function moorByShore(world: World, ctx: SystemContext, terrain: TerrainGraph, vehicle: Entity): void {
  const state = world.get(vehicle, Vehicle);
  if (state.moored || commanderAboard(state)) return;
  const type = contentIndex(ctx.content).vehicles.get(state.vehicleType);
  const vector = type?.passengerVector;
  const anchor = vehicleAnchor(world, vehicle);
  if (type === undefined || vector === undefined || anchor === null || !isShipVehicle(type)) return;
  const blocked = dynamicBlockOverlay(world, ctx, terrain);
  for (const { point } of hexagonRing(anchor, vector.distance)) {
    if (!isOpenLand(terrain, blocked, point)) continue;
    world.mut(vehicle, Vehicle).mooring = { hx: point.hx, hy: point.hy };
    moorAtMooring(world, ctx, vehicle);
    return;
  }
}

/** Whether a rider can stand on `point`: walkable land no building, resource or landscape body covers. */
export function isOpenLand(terrain: TerrainGraph, blocked: BlockOverlay, point: HalfCellNode): boolean {
  if (!terrain.inBounds(point.hx, point.hy)) return false;
  const node = terrain.nodeAt(point.hx, point.hy);
  return terrain.isWalkable(node) && !blocked.has(node);
}

function commanderAboard(state: VehicleStateView): boolean {
  return state.passengers[state.passengers.length - 1]?.inside === true;
}

/** A dock drive that lost its way forgets the shore it aimed at, the way the original's task 1 falls
 *  back to idle behind its `vehicleNoPath` note. */
function abandonDock(world: World, vehicle: Entity): void {
  const state = world.get(vehicle, Vehicle);
  if (state.task !== 'docks') return;
  const live = world.mut(vehicle, Vehicle);
  live.task = 'none';
  dropHeldGoal(world, vehicle);
  if (!live.moored) live.mooring = null;
}

/**
 * The goto order (`e`): refused with `vehicleNoAnimal` for a cart still waiting on its draught animal,
 * with `vehicleNoCommander` while nobody commands the vehicle and with `vehicleNoPath` when the target
 * snaps to nothing on the vehicle's continent or has no route. A pinned trader who can reach its ship
 * commands it from ashore. A crew still outside is boarded first: the goal is held under the
 * `waitsForHuman` task and the drive starts once everyone is inside (the original boards its crew ahead
 * of any target). A siege vehicle's attack-move ordered while it shoots at a unit, house or vehicle
 * waits behind that fight (`VehicleMarch.behindFight`). Approximation: the original ignores an
 * off-continent target silently and raises `vehicleNoPath` only from its pathfinder. Returns whether a
 * drive, a held goal or a waiting march now stands. A `silent` order is refused without its note.
 */
export function moveVehicle(
  world: World,
  ctx: SystemContext,
  command: Extract<Command, { kind: 'moveVehicle' }>,
  orders?: VehicleOrderRoutes,
  origin?: AiOrderOrigin,
  silent = false,
): boolean {
  const refuse = (reason: Parameters<typeof refuseMove>[3]): void => {
    if (!silent) refuseMove(world, ctx, command.vehicle, reason);
  };
  const terrain = ctx.terrain;
  if (terrain === undefined) return false; // mapless sim: nothing to drive over
  const e = command.vehicle;
  const state = world.tryGet(e, Vehicle);
  if (state === undefined) return false;
  if (state.carrier !== null && !leaveCarrier(world, ctx, { kind: 'leaveCarrier', vehicle: e })) return false;
  const anchor = vehicleAnchor(world, e);
  if (anchor === null) return false;
  supersedeVehicleOrders(world, e);
  const type = contentIndex(ctx.content).vehicles.get(state.vehicleType);
  if (type !== undefined && awaitsDraughtAnimal(type, state)) {
    refuse('noAnimal'); // before the commander gate: nobody can attach to such a cart
    return false;
  }
  if (vehicleCommander(state) === null && pinnedTraderAshore(world, ctx, e) === null) {
    refuse('noCommander');
    return false;
  }
  const marches = command.attackMove === true && type !== undefined && isSiegeVehicle(type);
  // An attack-move leaves a fight under way alone: the march waits behind it instead of driving off.
  const behindFight = marches && shootsAtUnitOrHouse(world, e);
  if (behindFight) endMarch(world, e);
  else dropAttack(world, e);
  const goal = snapVehicleTarget(world, ctx, terrain, e, { hx: command.x, hy: command.y });
  if (goal === null) {
    refuse('noPath');
    return false;
  }
  if (behindFight) {
    if (vehicleRouteTo(world, ctx, terrain, e, goal, orders) === null) {
      refuse('noPath');
      return false;
    }
  } else if (!sendVehicleTo(world, ctx, terrain, e, goal, orders, silent)) return false;
  if (marches) world.mut(e, Vehicle).march = { goal: nodeOf(terrain, goal), restUntil: 0, behindFight };
  recordAiOrder(world, e, origin);
  return true;
}

/** Whether `e` is shooting at a unit, house or vehicle that can fall: it holds one as its target and plays
 *  its attack clip. */
function shootsAtUnitOrHouse(world: World, e: Entity): boolean {
  const { attack, attackClipStart } = world.get(e, Vehicle);
  return attack !== null && attackClipStart !== null && !neverFalls(world, attack.target);
}

/** Whether an ordered attack on `target` goes on until another order: a battered map point never falls, nor
 *  a house a script made indestructible. No other order waits for such a fight. */
export function neverFalls(world: World, target: VehicleAttackTarget): boolean {
  return target.kind === 'ground' || isIndestructible(world, target.entity);
}

/**
 * Drive `vehicle` to `goal`, a snapped node, or hold the goal under `waitsForHuman` while the crew or
 * the pinned trader is outside, the trader turning to its ship at once. The route is judged now in either case, so an order nobody could drive is refused with
 * `vehicleNoPath` at once instead of after the boarding (approximation: the original's pathfinder runs
 * after the boarding). Returns whether a drive or a held goal now stands.
 */
export function sendVehicleTo(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  vehicle: Entity,
  goal: NodeId,
  orders?: VehicleOrderRoutes,
  silent = false,
): boolean {
  const trader = pinnedTraderAshore(world, ctx, vehicle);
  if (trader !== null || !crewInside(world.get(vehicle, Vehicle))) {
    const route = vehicleRouteTo(world, ctx, terrain, vehicle, goal, orders);
    if (route === null) {
      if (!silent) refuseMove(world, ctx, vehicle, 'noPath');
      return false;
    }
    const live = world.mut(vehicle, Vehicle);
    live.heldGoal = nodeOf(terrain, goal);
    live.heldDock = null;
    live.task = 'waitsForHuman';
    // Held for the boarding to drive on, so a route that may cross a whole sea is found once; a drive
    // still under way keeps its own.
    if (!world.has(vehicle, VehicleDrive)) {
      if (world.has(vehicle, VehicleRoute)) world.mut(vehicle, VehicleRoute).nodes = route;
      else world.add(vehicle, VehicleRoute, { nodes: route });
    }
    if (trader !== null) turnToVehicle(world, trader);
    return true;
  }
  if (!startVehicleDrive(world, ctx, terrain, vehicle, goal, orders)) {
    if (!silent) refuseMove(world, ctx, vehicle, 'noPath');
    return false;
  }
  const live = world.mut(vehicle, Vehicle);
  live.task = 'none';
  live.mooring = null; // a goto overrides a dock under way; the ship stays at sea on arrival
  return true;
}

/**
 * Free `rider`'s seat on `vehicle`. A land vehicle left with no commander stops after the leg under way,
 * since no commander means no drive, and its march and target lapse with it; the drive's end still
 * settles it out of a gap. Its own drive into a ship goes on, as the load order needs no crew. A ship
 * sails on: nobody can board one at sea, so stopping it there would strand it for good.
 */
export function vacateSeat(world: World, vehicle: Entity, rider: Entity): void {
  unseatPassenger(world, vehicle, rider);
  const state = world.get(vehicle, Vehicle);
  if (vehicleCommander(state) !== null || state.task === 'boardsShip') return;
  const helm = world.tryGet(vehicle, VehicleDrive)?.helm;
  if (helm !== undefined && helm !== null) return;
  dropAttack(world, vehicle);
  cutRoute(world, vehicle);
}

/** A player's goto or stop supersedes whatever the vehicle was firing at and its march; the stance
 *  stays. */
function dropAttack(world: World, e: Entity): void {
  endMarch(world, e);
  if (world.get(e, Vehicle).attack === null) return;
  world.mut(e, Vehicle).attack = null;
  settleAttackTask(world, e);
}

/** A vehicle whose target changed stops reading as attacking unless a clip still plays out; the combat
 *  pass ends that one. A drive's own start clears the task, so a clip goes on as a bare reload there. */
export function settleAttackTask(world: World, e: Entity): void {
  const state = world.get(e, Vehicle);
  if (state.task === 'attacks' && state.attackClipStart === null) world.mut(e, Vehicle).task = 'none';
}

/** End an attack-move, the route a fight kept for it with it. */
export function endMarch(world: World, e: Entity): void {
  if (world.get(e, Vehicle).march !== null) world.mut(e, Vehicle).march = null;
  world.remove(e, VehicleMarchRoute);
}

/** Drop a goto or dock point held for the crew, and the route a held goto was judged by; a drive under
 *  way keeps its own. */
export function dropHeldGoal(world: World, e: Entity): void {
  const held = world.get(e, Vehicle);
  if (held.heldGoal !== null || held.heldDock !== null) {
    const live = world.mut(e, Vehicle);
    live.heldGoal = null;
    live.heldDock = null;
  }
  if (!world.has(e, VehicleDrive)) world.remove(e, VehicleRoute);
}

/** Whether every seated rider, the commander among them, is inside. */
export function crewInside(state: VehicleStateView): boolean {
  return state.passengers.every((seat) => seat === null || seat.inside);
}

/** The stop order (`p`): the drive ends on the node it is crossing, a goto, dock or attack held for
 *  boarding is dropped and its riders still outside are no longer asked in, a dock under way forgets its
 *  shore, and the task reads `interrupted`. */
export function stopVehicle(world: World, command: Extract<Command, { kind: 'stopVehicle' }>): void {
  const e = command.vehicle;
  const state = world.tryGet(e, Vehicle);
  if (state === undefined) return;
  recordAiOrder(world, e);
  supersedeVehicleOrders(world, e);
  const held = state.heldGoal !== null || state.task === 'waitsForHuman';
  dropAttack(world, e);
  const drive = world.tryGet(e, VehicleDrive);
  if (drive === undefined && !held) return;
  if (drive !== undefined) {
    cutRoute(world, e);
    if (drive.from === null) {
      endDrive(world, e);
      reanchorGuard(world, e);
    }
  }
  if (held) stopAskingCrewIn(world, state);
  dropHeldGoal(world, e);
  const live = world.mut(e, Vehicle);
  live.task = 'interrupted';
  if (!live.moored) live.mooring = null;
}

/** Drop an order held for boarding that nobody can answer, with the no-commander note. */
export function lapseHeldOrder(world: World, ctx: SystemContext, e: Entity): void {
  stopAskingCrewIn(world, world.get(e, Vehicle));
  dropHeldGoal(world, e);
  world.mut(e, Vehicle).task = 'none';
  refuseMove(world, ctx, e, 'noCommander');
}

/** Clear the boarding request on every rider still outside, so a lapsed order stops pulling them in. */
function stopAskingCrewIn(world: World, state: VehicleStateView): void {
  for (const seat of state.passengers) {
    if (seat === null || seat.inside) continue;
    const rider = world.tryGet(seat.entity, Rider);
    if (rider?.boarding === true) world.mut(seat.entity, Rider).boarding = false;
  }
}

/**
 * Advance every drive one tick. A leg under way gains its increment and ends once full; a vehicle
 * between legs enters its next node, re-routing when that step closed since the route was found
 * ({@link rerouteAtBlock}) and giving up with `vehicleNoPath` when nothing leads on. Entering a node
 * moves the anchor and footprint there at once, turns a land vehicle to face the step or sets a ship's
 * helm onto it, and shoves the settlers standing inside the footprint (approximation: the original
 * moves its anchor halfway through the leg).
 */
export const vehicleMovementSystem: System = (world, ctx) => {
  const terrain = ctx.terrain;
  if (terrain === undefined) return;
  let standing: NodeBuckets | undefined;
  for (const e of world.canonicalQuery(VehicleDrive, Vehicle, Position)) {
    const drive = world.get(e, VehicleDrive);
    const route = world.tryGet(e, VehicleRoute)?.nodes ?? [];
    if (drive.from !== null && drive.helm !== null) {
      const end = vehicleAnchor(world, e);
      if (end === null) continue;
      sailLeg(world, e, facingOfStep(drive.from, end), shipCourse(end, route, drive.step), false);
      continue;
    }
    if (drive.from !== null) {
      const live = world.mut(e, VehicleDrive);
      live.progress += live.increment;
      if (live.progress >= NODE_PROGRESS_FULL) {
        live.from = null;
        live.progress = 0;
      }
      continue;
    }
    const next = route[drive.step];
    const state = world.get(e, Vehicle);
    if (next === undefined && drive.helm !== null && state.facing !== drive.helm.heading) {
      const helm = world.mut(e, VehicleDrive).helm;
      if (helm !== null) swingHull(world, e, helm); // a ship finishes swinging onto its last course
      continue;
    }
    if (next === undefined) {
      if (state.task !== 'interrupted' && settleOutOfGap(world, ctx, terrain, e)) continue;
      const chaseLost = drive.chaseLost === true;
      endDrive(world, e); // arrived, or stopped on its node
      if (state.task === 'docks') moorVehicle(world, ctx, e);
      else moorByShore(world, ctx, terrain, e);
      if (!chaseLost) reanchorGuard(world, e);
      continue;
    }
    const type = contentIndex(ctx.content).vehicles.get(state.vehicleType);
    const anchor = vehicleAnchor(world, e);
    if (type === undefined || anchor === null) {
      endDrive(world, e);
      continue;
    }
    const here = terrain.nodeAtClamped(anchor.hx, anchor.hy);
    const nextNode = terrain.nodeAtClamped(next.hx, next.hy);
    const walkBlocks = vehicleWalkBlocks(world, ctx, terrain, e, type);
    const blocked = stepClosed(terrain, walkBlocks, vehicleTraversal(type), here, nextNode);
    const outcome = blocked
      ? rerouteAtBlock(world, ctx, terrain, e, type, drive.goal, here, nextNode)
      : 'enter';
    if (outcome === 'none') {
      endDrive(world, e);
      refuseMove(world, ctx, e, 'noPath');
      abandonDock(world, e);
      if (!settleOutOfGap(world, ctx, terrain, e)) reanchorGuard(world, e);
    }
    if (outcome !== 'enter') continue; // a fresh route's first leg starts next tick
    const stock = world.tryGet(e, VehicleStock);
    const ground = vehicleMovePeriod(terrain.resistanceAt(here), isSiegeVehicle(type));
    const drag = cartSpeedLossPercent(ctx.content, type, stock === undefined ? 0 : vehicleLoad(stock));
    const period = ground + cartDragTicks(ground, drag);
    const facing = facingOfStep(anchor, next);
    const course = shipCourse(anchor, route, drive.step) ?? facing;
    const live = world.mut(e, VehicleDrive);
    live.step += 1;
    live.from = anchor;
    // Original behavior: every step takes one period, a column step's two rows included.
    live.increment = vehicleProgressPerTick(period);
    // Written on every node entered, a ship holding its heading included: the blocker caches learn
    // that a vehicle's cells moved from the `Vehicle` store's value writes (`footprint/vehicle-anchors.ts`).
    // A read view sees the write only when a land vehicle turns.
    const vehicle =
      live.helm === null && state.facing !== facing ? world.mut(e, Vehicle) : world.mutUnseen(e, Vehicle);
    if (live.helm !== null) {
      live.helm.heading = course;
      live.progress = 0;
    } else {
      // A land vehicle turns on `from`: progress below zero draws it there, facing the new way.
      const turnTicks = walkTurnSteps(state.facing, facing) * VEHICLE_TURN_TICKS_PER_DIRECTION;
      live.progress = live.increment * (1 - turnTicks);
      vehicle.facing = facing;
    }
    const at = positionOfNode(next.hx, next.hy);
    const pos = world.mut(e, Position);
    pos.x = at.x;
    pos.y = at.y;
    standing ??= stationaryOwnedSettlers(world);
    shoveSettlers(world, ctx, terrain, standing, next, route, live.step, type.logicSize);
    if (live.helm !== null) sailLeg(world, e, facing, shipCourse(next, route, live.step), true);
  }
};

/** How far a land vehicle left in a gap looks for a node to stand on, in hexagon rings. */
const VEHICLE_SETTLE_RADIUS = 3;

/**
 * A land vehicle whose drive ends on a node it may only pass, or in another vehicle's cells it was
 * passing through, given up, halted without its commander or its goal closed meanwhile, drives on to the
 * nearest node it may stand on, so its disc neither seals the gap for other vehicles nor stands stacked
 * on one. True when that drive starts; a player's stop, or no such node in reach, leaves it where it is.
 */
function settleOutOfGap(world: World, ctx: SystemContext, terrain: TerrainGraph, e: Entity): boolean {
  const type = contentIndex(ctx.content).vehicles.get(world.get(e, Vehicle).vehicleType);
  const anchor = vehicleAnchor(world, e);
  if (type === undefined || anchor === null || vehicleTraversal(type) !== 'land') return false;
  const here = terrain.nodeAtClamped(anchor.hx, anchor.hy);
  const standable = vehicleStandable(world, ctx, terrain, type.logicSize)(here);
  if (standable && !otherVehicleCovers(world, ctx, terrain, e, here)) return false;
  const spot = snapVehicleTarget(world, ctx, terrain, e, anchor, {
    radius: VEHICLE_SETTLE_RADIUS,
    exclude: (node) => otherVehicleCovers(world, ctx, terrain, e, node),
  });
  const chaseLost = world.tryGet(e, VehicleDrive)?.chaseLost === true;
  if (spot === null || !startVehicleDrive(world, ctx, terrain, e, spot)) return false;
  // The settling step finishes a lost chase, whose end still leaves the guard position.
  if (chaseLost) world.mut(e, VehicleDrive).chaseLost = true;
  // A march that reached its goal is over, so it does not drive back onto a goal that closed.
  const march = world.get(e, Vehicle).march;
  if (march !== null && march.goal.hx === anchor.hx && march.goal.hy === anchor.hy) endMarch(world, e);
  return true;
}

/** Wherever a drive ends, arrived, stopped or given up, is the new guard position a holding or
 *  defending siege vehicle scans around, unless the drive was its own chase, which must not walk the
 *  guard along with it: one still holding its target here, one that lost it by the drive's `chaseLost`. */
function reanchorGuard(world: World, e: Entity): void {
  const state = world.get(e, Vehicle);
  const anchor = vehicleAnchor(world, e);
  if (anchor === null || state.attack !== null) return;
  if (state.guard !== null && state.guard.hx === anchor.hx && state.guard.hy === anchor.hy) return;
  world.mut(e, Vehicle).guard = anchor;
}

/** Each route's nodes by their index, so a shove asks whether a node lies ahead in a few lookups. Keyed
 *  by the route array, which a drive replaces and never edits; derived, so it cannot change a result. */
const routeIndexes = new WeakMap<readonly HalfCellNode[], Map<NodeId, number>>();

function routeIndexOf(terrain: TerrainGraph, route: readonly HalfCellNode[]): Map<NodeId, number> {
  let index = routeIndexes.get(route);
  if (index === undefined) {
    index = new Map();
    for (const [i, { hx, hy }] of route.entries()) {
      if (terrain.inBounds(hx, hy)) index.set(terrain.nodeAt(hx, hy), i);
    }
    routeIndexes.set(route, index);
  }
  return index;
}

/** Whether `node` lies under the footprint of `entered` or of a route node from index `step` on: some
 *  footprint centre lies within `logicSize` of it. */
function underRouteFootprint(
  terrain: TerrainGraph,
  node: NodeId,
  entered: NodeId,
  index: ReadonlyMap<NodeId, number>,
  step: number,
  logicSize: number,
): boolean {
  const x = terrain.xOf(node);
  const y = terrain.yOf(node);
  const offsets = discOffsets(logicSize, y);
  for (let i = 0; i < offsets.length; i++) {
    const offset = offsets[i] as HalfCellNode;
    const hx = x + offset.hx;
    const hy = y + offset.hy;
    if (!terrain.inBounds(hx, hy)) continue;
    const centre = terrain.nodeAt(hx, hy);
    if (centre === entered || (index.get(centre) ?? -1) >= step) return true;
  }
  return false;
}

/**
 * Send every owned settler standing inside the footprint arriving at `entered` to the nearest open node
 * outside the footprints of the whole remaining route, so one shove clears the way. `standing` holds the
 * stationary owned settlers by node; a settler mid-walk, or sent off by a shove earlier this tick, leaves
 * on its own and one held by an atomic finishes it first; a standing settler's own goal and chat give
 * way. An unowned animal is not shoved: its next wander leg steps off the disc. Approximation: how the
 * original picks the spot it sends a settler to is unconfirmed.
 */
function shoveSettlers(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  standing: NodeBuckets,
  entered: HalfCellNode,
  route: readonly HalfCellNode[],
  step: number,
  logicSize: number,
): void {
  let blocked: BlockOverlay | undefined;
  let doorways: ReadonlySet<NodeId> | undefined;
  const enteredNode = terrain.nodeAtClamped(entered.hx, entered.hy);
  const claimed = new Set<NodeId>();
  // The disc in ring order from the anchor outward, which decides who claims a landing first.
  const offsets = discOffsets(logicSize, entered.hy);
  for (let i = 0; i < offsets.length; i++) {
    const offset = offsets[i] as HalfCellNode;
    const hx = entered.hx + offset.hx;
    const hy = entered.hy + offset.hy;
    for (const settler of standing.at(hx, hy)) {
      if (isTravelling(world, settler) || atomicHoldsSettler(world, settler)) continue;
      const from = terrain.nodeAtClamped(hx, hy);
      blocked ??= dynamicBlockOverlay(world, ctx, terrain);
      const walls = blocked;
      const index = routeIndexOf(terrain, route);
      doorways ??= buildingDoorwayNodes(world, ctx, terrain);
      const avoid = doorways;
      const free = (n: NodeId): boolean =>
        !walls.has(n) &&
        !claimed.has(n) &&
        !avoid.has(n) &&
        !underRouteFootprint(terrain, n, enteredNode, index, step, logicSize);
      // A settler shoved off the route is better off on a sealed node than left under the vehicle.
      const landing =
        ringSearch(terrain, from, STAND_SEARCH_CAP, {
          accept: (n) => free(n) && hasOpenSide(terrain, n, walls),
        }) ?? ringSearch(terrain, from, STAND_SEARCH_CAP, { accept: free });
      if (landing === null) continue; // boxed in - the settler stays
      claimed.add(landing);
      if (world.has(settler, Chat)) endChat(world, ctx.tick, settler); // a chat would drop the walk
      redirectRoute(world, settler, landing);
    }
  }
}
