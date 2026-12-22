import { type ContentSet, hexDistanceBetween } from '@open-northland/data';
import {
  Building,
  Owner,
  Position,
  SIGNPOST_DISPLACE_RADIUS_NODES,
  SIGNPOST_LINK_RANGE_NODES,
  SIGNPOST_SPACING_NODES,
  Signpost,
} from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import { type NodeArea, nodeOfPosition, positionOfNode } from '../../nav/halfcell.js';
import type { NodeId, TerrainGraph } from '../../nav/terrain/index.js';
import type { SystemContext } from '../context.js';
import { evictWorkFlagsFromCells } from '../economy/work-flag.js';
import { buildingFlagBodyNodes, doorNodeOf, houseFootprintOf } from '../footprint/geometry.js';
import {
  buildingDoorwayNodes,
  nearestWorkFlagPlacement,
  workFlagBlockerCounts,
  workFlagPlacementTest,
} from '../footprint/index.js';
import { clearLineGround, onlyLineGroundBlocksAt } from '../footprint/line-ground.js';
import { landscapeBlocks } from '../landscape/view.js';
import { peaceGroundFor, peaceGroundWithin } from '../match/peace.js';
import { canonicalById, entityNode } from '../spatial/nodes.js';
import { settleSignpostLinks, unlinkSignpost } from './links.js';
import { landComponentAt, sameLand, signpostNetwork } from './network.js';
import { plannedSignposts, type SignpostSpot } from './planned.js';

/**
 * The signpost's ground test, resolved once for a decision that asks it per node: the work-flag rule,
 * except that a work flag, or a mushroom, a crop, herbs or another resource a road clears, does not refuse
 * it, while a tree or a stone does (`onlyLineGroundBlocksAt`). Erecting clears the resource and pushes the
 * flag aside. Signposts do not block walking, so walkability is a ground-quality gate only. A bridge deck
 * takes no signpost, as it takes no road. Live views, as in `workFlagPlacementTest`.
 */
function signpostGroundTest(
  world: World,
  content: ContentSet,
  terrain: TerrainGraph,
): (node: NodeId) => boolean {
  const flagGround = workFlagPlacementTest(world, content, terrain);
  const landscape = landscapeBlocks(world, terrain).walk;
  const blockers = workFlagBlockerCounts(world, content, terrain);
  return (node) =>
    terrain.allowsRoadOrWall(node) &&
    (flagGround(node) ||
      (terrain.isWalkable(node) &&
        !landscape.has(node) &&
        onlyLineGroundBlocksAt(
          world,
          content,
          terrain.xOf(node),
          terrain.yOf(node),
          blockers.total(node) - blockers.markers(node),
        )));
}

/**
 * Whether `player` may erect a signpost at `node`: open ground under {@link signpostGroundTest}, off any
 * existing signpost's cell, not inside {@link SIGNPOST_SPACING_NODES} of a same-player signpost, and off the
 * ground a lobby peace keeps the seat off. The original spaces same-player posts; our own rule waives that
 * for a post on another land, which never links with it.
 */
export function canPlaceSignpost(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  node: NodeId,
  player: number,
): boolean {
  if (!signpostGroundTest(world, ctx.content, terrain)(node)) return false;
  const c = terrain.coordsOf(node);
  if (insideSpacing(terrain, signpostNetwork(world).get(player) ?? [], c.x, c.y)) return false;
  return !(peaceGroundFor(world, player)?.bars(c.x, c.y) ?? false);
}

/** Whether `post`'s spacing can cover a node of `area`: the hex distance is at least the row gap and at
 *  least one less than the column gap. */
function spacingReaches(post: SignpostSpot, area: NodeArea): boolean {
  const rows = gapOutside(post.hy, area.minHy, area.maxHy);
  const columns = gapOutside(post.hx, area.minHx, area.maxHx);
  return rows < SIGNPOST_SPACING_NODES && columns - 1 < SIGNPOST_SPACING_NODES;
}

function gapOutside(value: number, min: number, max: number): number {
  return value < min ? min - value : value > max ? value - max : 0;
}

function insideSpacing(terrain: TerrainGraph, posts: readonly SignpostSpot[], x: number, y: number): boolean {
  for (const s of posts) {
    if (
      hexDistanceBetween(s.hx, s.hy, x, y) < SIGNPOST_SPACING_NODES &&
      sameLand(landComponentAt(terrain, s.hx, s.hy), landComponentAt(terrain, x, y))
    )
      return true;
  }
  return false;
}

/** A ready-to-query erectability test for one player: {@link canPlaceSignpost}'s rule with the blocked set
 *  and the player's spacing resolved once, asked per visible node by the placement overlay. */
export interface SignpostProbe {
  /** Whether `player` may erect a signpost at half-cell node `(x, y)`. */
  canPlace(x: number, y: number): boolean;
}

/**
 * Build a {@link SignpostProbe} for `player` over the live blocked set and the current network, so each
 * `canPlace` costs only the player's post count. Both inputs are live views: ask the probe within one
 * decision or frame and build a fresh one after the world changes. A probe asked only `within` a node box
 * keeps just the posts whose spacing can reach into it. With `planned`, the spots the player's scouts
 * are on their way to erect at keep their spacing too, as the placement overlay shows it; the erect
 * command itself judges only standing posts.
 */
export function signpostProbe(
  world: World,
  content: ContentSet,
  terrain: TerrainGraph,
  player: number,
  within?: NodeArea,
  { planned = false }: { readonly planned?: boolean } = {},
): SignpostProbe {
  const placeable = signpostGroundTest(world, content, terrain);
  const network = signpostNetwork(world).get(player) ?? [];
  const spots: readonly SignpostSpot[] = planned
    ? [...network, ...plannedSignposts(world, terrain, player)]
    : network;
  const posts = within === undefined ? spots : spots.filter((post) => spacingReaches(post, within));
  const peace =
    within === undefined ? peaceGroundFor(world, player) : peaceGroundWithin(world, player, within);
  return {
    canPlace: (x, y) =>
      terrain.inBounds(x, y) &&
      placeable(terrain.nodeAt(x, y)) &&
      !insideSpacing(terrain, posts, x, y) &&
      !(peace?.bars(x, y) ?? false),
  };
}

/**
 * Erect a signpost owned by `player` at `node`, the build-guide atomic's completion effect. Re-validates
 * {@link canPlaceSignpost}, since the world may have changed during the hammer swing, and returns null
 * when the spot is no longer legal; otherwise clears the node as a road does and pushes a work flag there
 * to the nearest free field, as a building does. Source basis: observed original, one hammer strike and
 * no materials.
 */
export function erectSignpost(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  node: NodeId,
  player: number,
): Entity | null {
  if (!canPlaceSignpost(world, ctx, terrain, node, player)) return null;
  clearLineGround(world, ctx, [{ hx: terrain.xOf(node), hy: terrain.yOf(node) }]);
  const post = createSignpost(world, terrain, node, player, ctx.content);
  evictWorkFlagsFromCells(world, ctx, terrain, new Set([node]));
  return post;
}

/** Stand `player`'s signpost on `node` with no legality check and link it into the network: the erect's
 *  second half, and how pre-tick assembly, a scene or a fixture stands a post directly. */
export function createSignpost(
  world: World,
  terrain: TerrainGraph,
  node: NodeId,
  player: number,
  content?: ContentSet,
): Entity {
  const c = terrain.coordsOf(node);
  const pos = positionOfNode(c.x, c.y);
  const e = world.create();
  world.add(e, Position, { x: pos.x, y: pos.y });
  world.add(e, Owner, { player });
  world.add(e, Signpost, { links: [] });
  settleSignpostLinks(world, terrain, e, content);
  return e;
}

/** Take a signpost down: its neighbours drop the link, then the entity goes. */
export function razeSignpost(world: World, post: Entity): void {
  unlinkSignpost(world, post);
  world.destroy(post);
}

/**
 * Push every signpost under a just-placed `building`'s walls or on its door to the nearest node the erect
 * rule's ground test accepts, off every doorway and on the same static ground, and re-link it there. It
 * prefers, in turn, a node that keeps every link in range, so the push does not split the network, and a
 * row south of the whole family body. A row merely south of the anchor can still sit behind a projecting
 * wing while the renderer paints the post over it. The post may stay in the building's reserved margin:
 * no later building's zone may overlap that one, so nothing covers the post again. Spacing to the other
 * posts is not re-checked, since the post moves and nobody erects it. A post with no such node within
 * {@link SIGNPOST_DISPLACE_RADIUS_NODES} falls. Project rule, as the original never builds on a post.
 */
export function displaceSignpostsFromFootprint(world: World, ctx: SystemContext, building: Entity): void {
  const terrain = ctx.terrain;
  if (terrain === undefined) return;
  const b = world.tryGet(building, Building);
  const p = world.tryGet(building, Position);
  if (b === undefined || p === undefined) return;
  const anchor = nodeOfPosition(p.x, p.y);
  const covered = buildingFlagBodyNodes(ctx.content, terrain, b, anchor.hx, anchor.hy);
  const footprint = houseFootprintOf(ctx.content, b);
  const door = doorNodeOf(terrain, footprint, anchor.hx, anchor.hy);
  if (door !== null) covered.add(door);
  const enclosed = [...world.query(Signpost, Position)].filter((e) =>
    covered.has(entityNode(world, terrain, e)),
  );
  if (enclosed.length === 0) return;
  let frontRow = anchor.hy;
  for (const cell of footprint?.familyBody ?? []) {
    frontRow = Math.max(frontRow, anchor.hy + cell.dy);
  }
  const doors = buildingDoorwayNodes(world, ctx, terrain);
  // Canonical order, and each relocation lands before the next search, so two posts never share a node.
  for (const post of canonicalById(enclosed)) {
    const from = entityNode(world, terrain, post);
    const ground = terrain.componentOf(from);
    const standable = (n: NodeId): boolean =>
      !doors.has(n) && terrain.componentOf(n) === ground && terrain.allowsRoadOrWall(n);
    const neighbours = world.get(post, Signpost).links.map((e) => entityNode(world, terrain, e));
    const keepsLinks = (n: NodeId): boolean =>
      neighbours.every(
        (m) =>
          hexDistanceBetween(terrain.xOf(n), terrain.yOf(n), terrain.xOf(m), terrain.yOf(m)) <
          SIGNPOST_LINK_RANGE_NODES,
      );
    const search = (accept: (n: NodeId) => boolean): NodeId | null =>
      nearestWorkFlagPlacement(world, ctx, terrain, from, {
        accept,
        withinRadius: SIGNPOST_DISPLACE_RADIUS_NODES,
      });
    const inFront = (n: NodeId): boolean => terrain.yOf(n) > frontRow;
    const to =
      search((n) => standable(n) && keepsLinks(n) && inFront(n)) ??
      search((n) => standable(n) && keepsLinks(n)) ??
      search((n) => standable(n) && inFront(n)) ??
      search(standable);
    if (to === null) razeSignpost(world, post);
    else relocateSignpost(world, terrain, post, to, ctx.content);
  }
}

/** Stand `post` on `node` and re-link it there. The component is re-added rather than the Position written
 *  in place: the placement blocker caches replay Signpost membership and hold a post's cell fixed while it
 *  keeps the component. */
function relocateSignpost(
  world: World,
  terrain: TerrainGraph,
  post: Entity,
  node: NodeId,
  content: ContentSet,
): void {
  unlinkSignpost(world, post);
  world.remove(post, Signpost);
  const c = terrain.coordsOf(node);
  const pos = world.mut(post, Position);
  const centre = positionOfNode(c.x, c.y);
  pos.x = centre.x;
  pos.y = centre.y;
  world.add(post, Signpost, { links: [] });
  settleSignpostLinks(world, terrain, post, content);
}
