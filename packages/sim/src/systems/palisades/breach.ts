import {
  AttackOrder,
  Building,
  Engagement,
  engagementRecord,
  isMachinePlayer,
  Owner,
  Palisade,
  PalisadeBlocking,
  PlayerOrder,
  Position,
} from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import type { BlockOverlay } from '../../nav/block-overlay.js';
import { hexNeighboursOf, nodeOfPosition } from '../../nav/halfcell.js';
import { findPath } from '../../nav/pathfinding/index.js';
import {
  NO_READMITTED,
  type NodeId,
  StepBuffer,
  StepGate,
  type TerrainGraph,
} from '../../nav/terrain/index.js';
import { isValidOrderedTarget } from '../conflict/targeting.js';
import { armedWith } from '../conflict/weapons.js';
import type { SystemContext } from '../context.js';
import { buildingWalkBodyOf } from '../footprint/blocked.js';
import { translatedCells } from '../footprint/geometry.js';
import {
  type AttackMoveBlocks,
  attackMoveBlocks,
  routeStructureBlocks,
} from '../movement/attack-move-blocks.js';
import { clearNavState } from '../movement/nav-state.js';
import { structureRouteSealed } from '../movement/structure-route.js';
import {
  ARMOR_MATERIAL,
  isWallBuilding,
  trySettlerIdentity,
  weaponDamageVsMaterial,
} from '../readviews/index.js';
import { closer, manhattan, ringOffsetCount, ringOffsetDx, ringOffsetDy } from '../spatial/metric.js';
import { canonicalById } from '../spatial/nodes.js';
import { breachStandsOf } from './breach-stands.js';

/** Which walls a breach may pick: a player's order breaks any wall its unit may attack, a fighter's own
 *  chase only an enemy's, so a map's ownerless wall stays up unless the player sends someone at it. */
export type BreachableWalls = 'attackable' | 'enemy';

interface AdmittedWalls {
  readonly plan: AttackMoveBlocks | undefined;
  readonly wallAt: ReadonlyMap<NodeId, Entity>;
  cellsOf?: ReadonlyMap<Entity, readonly NodeId[]>;
  neighbours?: Map<Entity, readonly NodeId[]>;
  strips?: Map<Entity, WallStrip>;
}

/** One player-order or combat pass only. Wall bodies, life, ownership and diplomacy stay fixed
 *  during that pass. Breakers still choose their own route and read the live reservations. */
export type BreachWallMaps = Map<number, AdmittedWalls>;

/** Who a breach opens the way for: the player's order, which returns to `resume` once the wall falls, or the
 *  march when that is null; or a fighter's own chase after `enemy`, which its stance keeps governing. */
export type BreachOpener =
  | { readonly kind: 'order'; readonly resume: Entity | null }
  | { readonly kind: 'own'; readonly enemy: Entity };

/** A refused route. `sealed` says the block overlay was already proved to refuse it, so it is not searched
 *  again. */
export interface BarredRoute {
  readonly start: NodeId;
  readonly goal: NodeId;
  readonly sealed?: boolean;
}

/**
 * Turn a walk that walls block into an attack on the wall barring it, reporting whether it did. A further
 * wall behind is found the same way. Project rule: soldiers walled off from their enemy break through
 * rather than give up.
 */
export function breakThroughWall(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  e: Entity,
  route: BarredRoute,
  opener: BreachOpener,
  maps?: BreachWallMaps,
): boolean {
  const walls = opener.kind === 'own' ? 'enemy' : 'attackable';
  const breach = palisadeBarring(world, ctx, terrain, e, route, walls, maps);
  if (breach === null) return false;
  clearNavState(world, e);
  if (opener.kind === 'own') {
    world.add(e, AttackOrder, {
      target: breach.wall,
      breach: { resume: null, stand: breach.stand, enemy: opener.enemy },
    });
  } else {
    const march = world.tryGet(e, PlayerOrder)?.attackMove;
    if (opener.resume === null && march !== undefined)
      world.mut(e, PlayerOrder).attackMove = { ...march, resume: true };
    world.add(e, AttackOrder, {
      target: breach.wall,
      breach: { resume: opener.resume, stand: breach.stand },
      // An assault breaking through to its target stays an assault.
      assault: world.tryGet(e, AttackOrder)?.assault,
    });
  }
  world.add(e, Engagement, engagementRecord(ctx.tick));
  return true;
}

/**
 * Wall `fallen` is coming down: the breaches its gap may open let go, so a squad chopping several posts
 * walks through the first gap instead of felling the rest. Those are the breaches on the walls joined to it
 * within {@link BREACH_SPREAD} joints, the stretch one squad spreads along; a siege further along the line
 * or elsewhere chops on, and a fallen wall that blocked nothing releases none. An ordered attack returns to
 * its target; a march resumes and finds the next wall itself if the gap does not open the way; a fighter's
 * own breach picks its enemy again. Costs the standing attack orders, plus the standing walls and buildings
 * when a breach is among them, once per fallen wall. Machine seats' marches resting after a refused chase
 * pick their fights again.
 */
export function releaseWallBreaches(world: World, ctx: SystemContext, fallen: Entity): void {
  const terrain = ctx.terrain;
  if (terrain === undefined || !(world.has(fallen, PalisadeBlocking) || isWallBuilding(world, ctx, fallen)))
    return;
  endMachineMarchRests(world, ctx.tick);
  const breaches: { e: Entity; wall: Entity; resume: Entity | null; assault: true | undefined }[] = [];
  for (const e of world.query(AttackOrder)) {
    const order = world.get(e, AttackOrder);
    if (order.breach !== undefined)
      breaches.push({ e, wall: order.target, resume: order.breach.resume, assault: order.assault });
  }
  if (breaches.length === 0) return;
  // Marching breakers treat open gates as part of the wall. Their passage must join the run
  // when either the gate itself or a neighbouring segment falls, including retained outer posts.
  const wallAt = standingWallAt(world, ctx, terrain, () => true, { includeGatePassages: true });
  const line = joinedWalls(terrain, wallAt, wallCellsOf(wallAt), fallen);
  for (const { e, wall, resume, assault } of breaches) {
    if (!line.has(wall)) continue;
    if (resume !== null && world.isAlive(resume)) {
      world.add(e, AttackOrder, { target: resume, assault });
      world.add(e, Engagement, engagementRecord(ctx.tick));
    } else {
      world.remove(e, AttackOrder);
    }
  }
}

/** A machine seat's attack-move resting after a refused chase picks its fights again: the fallen wall may
 *  be what sealed its enemy off. A human's march keeps its own short rest. */
function endMachineMarchRests(world: World, tick: number): void {
  for (const e of world.query(PlayerOrder)) {
    const march = world.get(e, PlayerOrder).attackMove;
    if (march === undefined || march.blockedUntil <= tick) continue;
    const player = world.tryGet(e, Owner)?.player;
    if (player === undefined || !isMachinePlayer(world, player)) continue;
    const resting = world.mut(e, PlayerOrder).attackMove;
    if (resting !== undefined) resting.blockedUntil = tick;
  }
}

/** A wall to break and the node to break it from, or null when no free one was found on the near side. */
export interface Breach {
  readonly wall: Entity;
  readonly stand: NodeId | null;
}

/**
 * The wall segment `e` must break to get along `route`, and where to stand: the first wall it may attack on
 * the route that treats every such wall as open ground, or a joined segment further along the line when the
 * first one's near-side nodes are all taken. Null when walls are not what blocks the way: the goal is
 * reachable as it is, out of reach for another reason, or barred only by walls `e` may not attack or whose
 * weapon has no house column to dent them with. The cheap refusals come first; past them it costs the
 * standing walls and a few searches.
 */
export function palisadeBarring(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  e: Entity,
  route: BarredRoute,
  walls: BreachableWalls = 'attackable',
  maps?: BreachWallMaps,
): Breach | null {
  const settler = trySettlerIdentity(world, ctx.content, e);
  if (settler === undefined || !world.has(e, Owner)) return null;
  const arms = armedWith(world, ctx, e);
  if (arms === null || weaponDamageVsMaterial(arms.weapon, ARMOR_MATERIAL.HOUSE) <= 0) {
    return null;
  }
  const player = world.get(e, Owner).player;
  const projected =
    world.tryGet(e, PlayerOrder)?.attackMove === undefined
      ? undefined
      : attackMoveBlocks(world, ctx, terrain, player);
  const key = player * 4 + (walls === 'enemy' ? 2 : 0) + (projected === undefined ? 0 : 1);
  const known = maps?.get(key);
  let admitted: AdmittedWalls;
  if (known !== undefined && known.plan === projected) {
    admitted = known;
  } else {
    const wallAt = standingWallAt(
      world,
      ctx,
      terrain,
      (wall) =>
        (walls === 'attackable' || world.has(wall, Owner)) &&
        isValidOrderedTarget(world, ctx, e, settler, wall),
      { projected: projected?.gates },
    );
    admitted = { plan: projected, wallAt };
    maps?.set(key, admitted);
  }
  const { wallAt } = admitted;
  if (wallAt.size === 0) return null;
  const blocked = projected?.blocked ?? routeStructureBlocks(world, ctx, terrain, e);
  // A route refused over a crowd or a far-off chase target is not a wall's doing.
  if (route.sealed !== true && !structureRouteSealed(world, ctx, terrain, route.start, route.goal, blocked))
    return null;
  const breachable: BlockOverlay = {
    has: (node) => !wallAt.has(node) && blocked.has(node),
    get size() {
      return blocked.size;
    },
  };
  const path = findPath(terrain, route.start, route.goal, breachable);
  if (path === null) return null;
  const hit = firstWallOn(wallAt, path);
  if (hit === null) return null;
  // Only a breaker that strikes from beside the wall needs a node of its own; a shooter keeps its range.
  // One standing on a post has no near side to be dealt.
  if (arms.minRange > 1 || wallAt.has(hit.approach)) return { wall: hit.wall, stand: null };
  const line: BreachLine = {
    terrain,
    blocked,
    admitted,
    first: hit.wall,
    approach: hit.approach,
  };
  return spreadAlongLine(world, line, e);
}

/** The admitted wall bodies, palisades and wall buildings, each cell assigned to its lowest-id wall. */
function standingWallAt(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  admits: (wall: Entity) => boolean,
  options: {
    readonly projected?: ReadonlyMap<NodeId, Entity> | undefined;
    readonly includeGatePassages?: boolean;
  } = {},
): Map<NodeId, Entity> {
  const wallAt = new Map<NodeId, Entity>();
  for (const wall of canonicalById(world.query(PalisadeBlocking, Palisade, Position))) {
    if (!admits(wall)) continue;
    const at = world.get(wall, Position);
    const { hx, hy } = nodeOfPosition(at.x, at.y);
    const body = world.get(wall, Palisade);
    const cells = options.includeGatePassages && body.gate !== null ? body.placementWalk : body.walk;
    for (const cell of translatedCells(terrain, cells, hx, hy)) {
      if (!wallAt.has(cell)) wallAt.set(cell, wall);
    }
  }
  for (const wall of world.query(Building, Position)) {
    if (!isWallBuilding(world, ctx, wall) || !admits(wall)) continue;
    for (const cell of buildingWalkBodyOf(world, ctx, terrain, wall)?.body ?? []) {
      const prior = wallAt.get(cell);
      if (prior === undefined || wall < prior) wallAt.set(cell, wall);
    }
  }
  for (const [cell, wall] of options.projected ?? []) {
    if (!admits(wall)) continue;
    const prior = wallAt.get(cell);
    if (prior === undefined || wall < prior) wallAt.set(cell, wall);
  }
  return wallAt;
}

function wallCellsOf(wallAt: ReadonlyMap<NodeId, Entity>): Map<Entity, NodeId[]> {
  const cellsOf = new Map<Entity, NodeId[]>();
  for (const [cell, wall] of wallAt) {
    const cells = cellsOf.get(wall);
    if (cells === undefined) cellsOf.set(wall, [cell]);
    else cells.push(cell);
  }
  return cellsOf;
}

/** The walls joined to `first` along its line within {@link BREACH_SPREAD} joints, each with its joint count,
 *  nearest first. */
function joinedWalls(
  terrain: TerrainGraph,
  wallAt: ReadonlyMap<NodeId, Entity>,
  cellsOf: ReadonlyMap<Entity, readonly NodeId[]>,
  first: Entity,
): Map<Entity, number> {
  const joints = new Map<Entity, number>([[first, 0]]);
  const walls: Entity[] = [first];
  for (let at = 0; at < walls.length; at++) {
    const wall = walls[at];
    if (wall === undefined) continue;
    const depth = joints.get(wall) ?? 0;
    if (depth >= BREACH_SPREAD) continue;
    for (const cell of cellsOf.get(wall) ?? []) {
      const { x, y } = terrain.coordsOf(cell);
      for (const n of hexNeighboursOf(x, y)) {
        if (!terrain.inBounds(n.hx, n.hy)) continue;
        const next = wallAt.get(terrain.nodeAt(n.hx, n.hy));
        if (next === undefined || joints.has(next)) continue;
        joints.set(next, depth + 1);
        walls.push(next);
      }
    }
  }
  return joints;
}

/** Where `path` first meets a wall: the wall and the node it arrives from. */
function firstWallOn(
  wallAt: ReadonlyMap<NodeId, Entity>,
  path: readonly NodeId[],
): { readonly wall: Entity; readonly approach: NodeId } | null {
  for (let at = 0; at < path.length; at++) {
    const node = path[at];
    if (node === undefined) continue;
    const wall = wallAt.get(node);
    if (wall !== undefined) return { wall, approach: path[at - 1] ?? node };
  }
  return null;
}

interface BreachLine {
  readonly terrain: TerrainGraph;
  readonly blocked: BlockOverlay;
  readonly admitted: AdmittedWalls;
  readonly first: Entity;
  /** Where the route meets the line: the near side the breakers gather on. */
  readonly approach: NodeId;
}

/** How many joints along the line from the first wall on the route a squad spreads its breakers. */
const BREACH_SPREAD = 12;
/** How far from the line the near-side walk reaches, in lattice steps: past a post's own neighbours to the
 *  row behind them, so the walk follows the line round its turns. */
const NEAR_SIDE_REACH = 2;
/** How far from the line the walk through a fallen segment reaches: one step past the near side, so a second
 *  line close behind is crossed too. */
const THROUGH_REACH = NEAR_SIDE_REACH + 1;

/** The four lattice neighbours of each cell, independent of approach and reservations. */
function beside(line: BreachLine, wall: Entity, cells: readonly NodeId[]): readonly NodeId[] {
  const { terrain, admitted } = line;
  admitted.neighbours ??= new Map();
  const neighbours = admitted.neighbours;
  const known = neighbours.get(wall);
  if (known !== undefined) return known;
  const nodes = new Set<NodeId>();
  for (const cell of cells) {
    const { x, y } = terrain.coordsOf(cell);
    for (let i = 0; i < ringOffsetCount(1); i++) {
      const hx = x + ringOffsetDx(1, i);
      const hy = y + ringOffsetDy(1, i);
      if (terrain.inBounds(hx, hy)) nodes.add(terrain.nodeAt(hx, hy));
    }
  }
  const result = [...nodes];
  neighbours.set(wall, result);
  return result;
}

interface WallStrip {
  readonly ranked: readonly Entity[];
  readonly strip: ReadonlyMap<NodeId, number>;
}

/** Bound retained strips when a single pass attacks many unrelated walls. */
const MAX_WALL_STRIPS = 64;

/** Only wall geometry is fixed for the pass. Each route still walks its own side under live blocks. */
function stripOf(line: BreachLine, cellsOf: ReadonlyMap<Entity, readonly NodeId[]>): WallStrip {
  const { admitted, first, terrain } = line;
  admitted.strips ??= new Map();
  const strips = admitted.strips;
  const known = strips.get(first);
  if (known !== undefined) return known;
  const joints = joinedWalls(terrain, admitted.wallAt, cellsOf, first);
  const ranked = [...joints.keys()].sort((a, b) => (joints.get(a) ?? 0) - (joints.get(b) ?? 0) || a - b);
  const strip = lineStrip(
    terrain,
    ranked.flatMap((wall) => cellsOf.get(wall) ?? []),
  );
  const result = { ranked, strip };
  if (strips.size < MAX_WALL_STRIPS) strips.set(first, result);
  return result;
}

/**
 * One breaker to a node: the nearest free near-side node beside the first wall, else beside the nearest
 * joined segment whose fall opens onto the ground behind the first one, so a squad fells the line along its
 * length instead of queueing at one post. The near side is walked from where the route meets the line, so a
 * node on the far side, which no route reaches, is never dealt. Project rule. Every walk stays within
 * {@link THROUGH_REACH} of the segments up to {@link BREACH_SPREAD} joints away, so the cost is that strip,
 * once per segment tried, plus changes to breach orders since the last read.
 */
function spreadAlongLine(world: World, line: BreachLine, breaker: Entity): Breach {
  const { terrain, blocked, admitted, first, approach } = line;
  const { wallAt } = admitted;
  const held = breachStandsOf(world);

  admitted.cellsOf ??= wallCellsOf(wallAt);
  const cellsOf = admitted.cellsOf;
  const { ranked, strip } = stripOf(line, cellsOf);
  const steps = new StepBuffer();
  const nearSide = walkStrip(terrain, blocked, strip, NEAR_SIDE_REACH, approach, steps);
  const beyondFirst = beside(line, first, cellsOf.get(first) ?? []).filter(
    (node) => strip.get(node) === 1 && !nearSide.has(node) && terrain.isWalkable(node) && !blocked.has(node),
  );

  for (const wall of ranked) {
    const cells = cellsOf.get(wall) ?? [];
    let stand: NodeId | undefined;
    let distance = Number.POSITIVE_INFINITY;
    for (const node of beside(line, wall, cells)) {
      if (!nearSide.has(node) || held.taken(node, breaker)) continue;
      const d = manhattan(terrain, node, approach);
      if (stand === undefined || closer(d, node, distance, stand)) {
        stand = node;
        distance = d;
      }
    }
    if (stand === undefined) continue;
    if (wall !== first && beyondFirst.length > 0) {
      const through: BlockOverlay = {
        has: (node) => !cells.includes(node) && blocked.has(node),
        get size() {
          return blocked.size;
        },
      };
      const reached = walkStrip(terrain, through, strip, THROUGH_REACH, stand, steps);
      if (!beyondFirst.some((node) => reached.has(node))) continue;
    }
    return { wall, stand };
  }
  return { wall: first, stand: null };
}

/** Every node within {@link THROUGH_REACH} lattice steps of `cells`, with its distance to the nearest. */
function lineStrip(terrain: TerrainGraph, cells: readonly NodeId[]): Map<NodeId, number> {
  const strip = new Map<NodeId, number>();
  for (const cell of cells) {
    const { x, y } = terrain.coordsOf(cell);
    for (let dy = -THROUGH_REACH; dy <= THROUGH_REACH; dy++) {
      const span = THROUGH_REACH - Math.abs(dy);
      for (let dx = -span; dx <= span; dx++) {
        if (!terrain.inBounds(x + dx, y + dy)) continue;
        const node = terrain.nodeAt(x + dx, y + dy);
        const reach = Math.abs(dx) + Math.abs(dy);
        if (reach < (strip.get(node) ?? Number.POSITIVE_INFINITY)) strip.set(node, reach);
      }
    }
  }
  return strip;
}

/** The nodes `from` reaches under `blocked` without leaving the part of `strip` within `reach` of the line. */
function walkStrip(
  terrain: TerrainGraph,
  blocked: BlockOverlay,
  strip: ReadonlyMap<NodeId, number>,
  reach: number,
  from: NodeId,
  steps: StepBuffer,
): Set<NodeId> {
  const seen = new Set<NodeId>([from]);
  const queue = [from];
  const gate = new StepGate();
  terrain.resetGate(gate, 'land', blocked, NO_READMITTED);
  for (let at = 0; at < queue.length; at++) {
    const node = queue[at];
    if (node === undefined) continue;
    terrain.stepsIntoAt(node, terrain.yOf(node), gate, steps);
    for (let i = 0; i < steps.length; i++) {
      const next = steps.nodeAt(i);
      if (seen.has(next) || (strip.get(next) ?? Number.POSITIVE_INFINITY) > reach) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}
