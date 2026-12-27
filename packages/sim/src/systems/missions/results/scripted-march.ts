import { MILITARY_ROW_SPACING } from '@open-northland/data';
import {
  Engagement,
  MoveGoal,
  PlayerOrder,
  Position,
  Rider,
  RouteMarch,
  RouteWalked,
  VehicleDrive,
} from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { pairBySpace } from '../../../nav/formation.js';
import { type HalfCellNode, hexDistance, nodeOfPosition, nodeWorldX } from '../../../nav/halfcell.js';
import { hasOpenSide, NEAREST_NODE_SEARCH_CAP } from '../../../nav/nearest.js';
import { ringSearch } from '../../../nav/ring-search.js';
import type { NodeId, TerrainGraph } from '../../../nav/terrain/index.js';
import { HALF_ROW } from '../../../nav/world-metric.js';
import type { SystemContext } from '../../context.js';
import { dynamicBlockOverlay } from '../../footprint/blocked.js';
import { buildingDoorwayNodes } from '../../footprint/building-blocked-cache.js';
import { standingPostGrid, unitWalkBlocks } from '../../movement/collision/standing-posts.js';
import { formationSlotGroups, type Occupancy } from '../../orders/formation-slots.js';
import { sendUnit } from '../../orders/movement.js';
import { sameRoute, startRouteMarch } from '../../orders/route-march.js';
import { isBattleFighter } from '../../readviews/index.js';
import { detachBeforeOrder, landingOf } from '../../vehicles/crew.js';
import { stopVehicle } from '../../vehicles/movement.js';
import type { MissionPass } from '../pass.js';
import type { MissionResultOp } from '../script.js';
import { missionHumans } from '../targets.js';

/**
 * Whether the script's walk may take `e` out of a vehicle it sits in. Original behavior (unconfirmed
 * against the running original): a passenger of a moored ship or a standing land vehicle steps out at
 * the door and walks; aboard a ship at sea the order is dropped without a note and nothing is kept for
 * landfall; a moving land vehicle is stopped and the walk dropped. A rider not yet aboard is detached
 * as any walker is.
 */
function riderMayWalk(world: World, ctx: SystemContext, e: Entity): boolean {
  const rider = world.tryGet(e, Rider);
  if (rider === undefined || world.has(e, Position)) return true;
  if (landingOf(world, ctx, rider.vehicle) === null) return false;
  if (!world.has(rider.vehicle, VehicleDrive)) return true;
  stopVehicle(world, { kind: 'stopVehicle', vehicle: rider.vehicle });
  return false;
}

/** How far past its formation a band's man may stand and still hold it, so a band a fight has thinned
 *  or pushed about keeps its orders. Authored. */
const FORMATION_HOLD_SLACK_NODES = 8;

/**
 * Order every human with the id to the point: each to his own place around it, none nearer where the
 * band stood than the point, as a player's group order seats a band (avoiding standing fighters),
 * paired so neighbours stay neighbours; a fighter goes on an attack-move, so the band fights what it
 * meets, and a civilian walks, as every man of a `peaceful` line does. A man whose order already
 * leads into the formation, or a fighter fighting within it, keeps it, so a repeating line neither
 * breaks off a fight nor reshuffles a walking band; a man the line adds takes a place nobody holds.
 * The places the pass's earlier lines handed out are held too, so a party sent in one line per man
 * stands around the point rather than queueing behind one place. Authored: the original sends every
 * one of them on a plain walk to the one point. A man left without a place walks to the point, which
 * the walk order snaps to the nearest node he can stand on.
 */
export function sendScriptedHumans(
  pass: MissionPass,
  op: Extract<MissionResultOp, { opcode: 'SendHuman' }>,
): void {
  const { world, ctx } = pass;
  const terrain = ctx.terrain;
  const { point } = op;
  const peaceful = op.peaceful === true;
  const humans = walkersOf(pass, op.humanId, point);
  if (terrain === undefined || humans.length === 0) return;
  const fighter = (e: Entity): boolean => isBattleFighter(world, ctx.content, e);
  const attacks = (e: Entity): boolean => !peaceful && fighter(e);
  const military = humans.some(fighter);
  pass.walkGoals ??= new Set();
  const held = pass.walkGoals;
  let places = formationPlaces(pass, terrain, humans, point, military, peaceful, held);
  let reach = 0;
  for (const place of places.values()) reach = Math.max(reach, hexDistance(place, point));
  reach += FORMATION_HOLD_SLACK_NODES;
  const movers: Entity[] = [];
  let holders = 0;
  for (const e of humans) {
    const goal = heldGoal(world, terrain, e, point, reach, fighter(e), attacks(e));
    if (goal === undefined) movers.push(e);
    else if (goal !== null) {
      held.add(goal);
      holders++;
    }
  }
  if (movers.length === 0) return;
  if (holders > 0) places = formationPlaces(pass, terrain, movers, point, military, peaceful, held);
  for (const e of movers) {
    const place = places.get(e) ?? point;
    held.add(terrain.nodeAt(place.hx, place.hy));
    sendUnit(world, ctx, e, place.hx, place.hy, { attackMove: attacks(e) });
  }
}

/** The humans with the id a walk line takes now. One a ship is setting ashore walks on to `point` from
 *  the shore once it moors, and is left out. */
function walkersOf(pass: MissionPass, id: number, point: HalfCellNode): Entity[] {
  const { world, ctx } = pass;
  return missionHumans(world, id).filter((e) => {
    const held = world.tryGet(e, Rider)?.leaving;
    if (held !== undefined && held !== null && !world.has(e, Position)) {
      world.mut(e, Rider).leaving = { to: { hx: point.hx, hy: point.hy } };
      return false;
    }
    return riderMayWalk(world, ctx, e) && detachBeforeOrder(world, ctx, e) && world.has(e, Position);
  });
}

/**
 * Send every human with the id along the line's route, as MAP-FORMAT.md "Rule semantics" 43 says: each
 * marches on his own from its first point (`startRouteMarch`). A man already on this march keeps his
 * place on it, and one who walked it to its end stays there, or walks back to his place there when
 * something took him off it; so a repeating line, or one that sends a group a new wave joined, moves
 * only the men it adds. A march that stays at the last point seats the band around it as
 * {@link sendScriptedHumans} seats one around its point. A man a ship is setting ashore walks to the
 * route's first point and marches no further.
 */
export function sendScriptedHumansAlongRoute(
  pass: MissionPass,
  op: Extract<MissionResultOp, { opcode: 'SendHumanAlongRoute' }>,
): void {
  const { world, ctx } = pass;
  const terrain = ctx.terrain;
  const points = op.reverse ? [...op.points].reverse() : op.points;
  const first = points[0];
  const end = points.at(-1);
  if (terrain === undefined || first === undefined || end === undefined) return;
  const humans = walkersOf(pass, op.humanId, first);
  const { atEnd, peaceful } = op;
  const marches = (e: Entity): boolean => {
    const march = world.tryGet(e, RouteMarch);
    return (
      march !== undefined &&
      march.atEnd === atEnd &&
      march.peaceful === peaceful &&
      sameRoute(march.points, points)
    );
  };
  if (atEnd !== 'stay') {
    for (const e of humans) if (!marches(e)) startRouteMarch(world, e, { points, atEnd, peaceful });
    return;
  }
  pass.walkGoals ??= new Set();
  const held = pass.walkGoals;
  const movers: Entity[] = [];
  for (const e of humans) {
    const walked = world.tryGet(e, RouteWalked);
    const stand = marches(e)
      ? world.get(e, RouteMarch).stand
      : walked !== undefined && sameRoute(walked.points, points)
        ? walked.stand
        : undefined;
    if (stand === undefined) {
      movers.push(e);
      continue;
    }
    held.add(terrain.nodeAtClamped(stand.hx, stand.hy));
    if (walked === undefined || world.has(e, Engagement)) continue;
    const at = world.get(e, Position);
    if (hexDistance(nodeOfPosition(at.x, at.y), stand) > FORMATION_HOLD_SLACK_NODES)
      startRouteMarch(world, e, { points, atEnd, peaceful, stand, next: points.length - 1 });
  }
  if (movers.length === 0) return;
  const military = movers.some((e) => isBattleFighter(world, ctx.content, e));
  const places = formationPlaces(pass, terrain, movers, end, military, peaceful, held);
  for (const e of movers) {
    const stand = places.get(e) ?? end;
    held.add(terrain.nodeAtClamped(stand.hx, stand.hy));
    startRouteMarch(world, e, { points, atEnd, peaceful, stand });
  }
}

/** The goal of the order by which `e` holds the formation within `reach` of `point`, an attack-move
 *  where he `attacks`, null for a fighter fighting within it, or undefined when he holds nothing and
 *  takes a fresh order. */
function heldGoal(
  world: World,
  terrain: TerrainGraph,
  e: Entity,
  point: HalfCellNode,
  reach: number,
  fighter: boolean,
  attacks: boolean,
): NodeId | null | undefined {
  const within = (node: NodeId): boolean =>
    hexDistance({ hx: terrain.xOf(node), hy: terrain.yOf(node) }, point) <= reach;
  const order = world.tryGet(e, PlayerOrder);
  if (order?.scripted === true && (order.attackMove !== undefined) === attacks) {
    const goal = order.attackMove?.goal ?? order.pendingGoal ?? world.tryGet(e, MoveGoal)?.cell;
    return goal !== undefined && within(goal) ? goal : undefined;
  }
  if (!fighter || order !== undefined || !world.has(e, Engagement)) return undefined;
  const at = world.get(e, Position);
  const { hx, hy } = nodeOfPosition(at.x, at.y);
  return hexDistance({ hx, hy }, point) <= reach ? null : undefined;
}

/** Each human's place around `point`, off the `held` nodes. Ground too boxed in to seat the band seats
 *  the men nearest the point. A line naming one man seats him on the nearest free node to the point,
 *  as the original's snap of the point does, since a formation of one has no rows to keep. */
function formationPlaces(
  pass: MissionPass,
  terrain: TerrainGraph,
  humans: readonly Entity[],
  point: HalfCellNode,
  military: boolean,
  peaceful: boolean,
  held: ReadonlySet<NodeId>,
): Map<Entity, HalfCellNode> {
  const { world, ctx } = pass;
  const places = new Map<Entity, HalfCellNode>();
  const [one] = humans;
  if (one !== undefined && humans.length === 1) {
    const occupied = standingStrangers(ctx, held)(world, terrain, new Set(humans));
    const blocked = dynamicBlockOverlay(world, ctx, terrain);
    const open = (node: NodeId): boolean => terrain.isWalkable(node) && !blocked.has(node) && !occupied(node);
    const doorways = buildingDoorwayNodes(world, ctx, terrain);
    const aim = terrain.nodeAtClamped(point.hx, point.hy);
    const free = (node: NodeId): boolean => open(node) && !doorways.has(node);
    const stand = (node: NodeId): boolean => free(node) && hasOpenSide(terrain, node, blocked);
    // A scripted human must arrive: a sealed node beats no place at all.
    const node = open(aim)
      ? aim
      : (ringSearch(terrain, aim, NEAREST_NODE_SEARCH_CAP, { accept: stand }) ??
        ringSearch(terrain, aim, NEAREST_NODE_SEARCH_CAP, { accept: free }));
    if (node !== null) places.set(one, { hx: terrain.xOf(node), hy: terrain.yOf(node) });
    return places;
  }
  const rows = military ? MILITARY_ROW_SPACING : 1;
  const strangers = standingStrangers(ctx, held);
  const short = shortOfPoint(world, humans, point);
  const occupancy: Occupancy = (w, t, movers) => {
    const taken = strangers(w, t, movers);
    return (node) => taken(node) || short(t.xOf(node), t.yOf(node));
  };
  // A band with fighters attack-moves, so it takes slots past a wall as a player's attack-move does; a
  // peaceful one walks and keeps to its side.
  const order = military && !peaceful ? 'attackMove' : 'move';
  for (const group of formationSlotGroups(
    world,
    ctx.content,
    terrain,
    point,
    humans,
    rows,
    occupancy,
    order,
  )) {
    if (group.commandedVehicle !== undefined) continue;
    const members = group.members.map((e) => {
      const at = world.get(e, Position);
      const node = nodeOfPosition(at.x, at.y);
      return { key: e, node, ...worldPoint(node) };
    });
    members.sort((a, b) => hexDistance(a.node, point) - hexDistance(b.node, point) || a.key - b.key);
    const paired = pairBySpace(
      members.slice(0, group.slots.length),
      group.slots.map((slot, key) => ({ key, ...worldPoint(slot) })),
    );
    for (const [e, key] of paired) {
      const slot = group.slots[key];
      if (slot !== undefined) places.set(e, slot);
    }
  }
  return places;
}

/**
 * Whether a node lies nearer the band's mean start than `point` does. Such a slot would stop a man short
 * of the point, while the original walks every one of them to the point itself and a script tests that the
 * band has left where it stood by measuring from there. Authored.
 */
function shortOfPoint(
  world: World,
  humans: readonly Entity[],
  point: HalfCellNode,
): (hx: number, hy: number) => boolean {
  let sumX = 0;
  let sumY = 0;
  for (const e of humans) {
    const at = world.get(e, Position);
    const node = nodeOfPosition(at.x, at.y);
    sumX += node.hx;
    sumY += node.hy;
  }
  const start = { hx: Math.floor(sumX / humans.length), hy: Math.floor(sumY / humans.length) };
  const reach = hexDistance(start, point);
  return (hx, hy) => hexDistance(start, { hx, hy }) < reach;
}

/** A node in world units, so a band splits on the axis it is widest across on screen. */
function worldPoint(node: HalfCellNode): { readonly x: number; readonly y: number } {
  return { x: nodeWorldX(node.hx, node.hy), y: node.hy * HALF_ROW };
}

/** The nodes a standing fighter outside the band holds, read off the standing-body index, and the
 *  `held` ones. */
function standingStrangers(ctx: SystemContext, held: ReadonlySet<NodeId>): Occupancy {
  return (world, terrain, movers) => {
    const { posts } = unitWalkBlocks(world, ctx.content, terrain);
    const grid = standingPostGrid(world, ctx.content, terrain);
    const on: Entity[] = [];
    return (node) => {
      if (held.has(node)) return true;
      if ((posts[node] ?? 0) === 0) return false;
      const count = grid.collect(terrain.xOf(node), terrain.yOf(node), on, 0);
      for (let i = 0; i < count; i++) {
        const post = on[i];
        if (post !== undefined && !movers.has(post)) return true;
      }
      return false;
    };
  };
}
