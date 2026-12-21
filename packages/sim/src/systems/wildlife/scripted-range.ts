import {
  Anger,
  Frightened,
  HerdMember,
  HoldsPlace,
  Owner,
  StayPoint,
  WildHabitat,
} from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import type { HalfCellNode } from '../../nav/halfcell.js';
import type { TerrainGraph } from '../../nav/terrain/index.js';
import type { SystemContext } from '../context.js';
import { herdRoster } from '../movement/herd-roster.js';
import { sameLeash } from '../movement/leash.js';
import { stopAtNextNode } from '../movement/nav-state.js';

/** The narrowest leash, in map points. A stacked animal steps up to 2 points aside to clear its neighbour;
 *  a narrower leash would call it straight back and the two would alternate. The content's own ranges are
 *  at least 3. */
export const LEASH_FLOOR_POINTS = 3;

/** Keep the wild animals `members` within `range` map points of `point` from now on, as {@link leashAnimal}
 *  binds each, parting the herds the line leaves bound unlike. */
export function leashGroup(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  members: readonly Entity[],
  point: HalfCellNode,
  range: number,
): void {
  for (const e of members) leashAnimal(world, ctx, terrain, e, point, range);
  partUnlikeHerds(world, members);
}

/**
 * Make the wild animals `members` hold their places from now on, or with `on` false let them roam again.
 * Each one that starts to hold stops at its next map point and decides at once; one that stops looks for a
 * herd anew. A herd holds no animal that holds its place, so each leaves its herd and its followers part.
 * An animal a seat owns or claimed is left as it is.
 */
export function holdGroupPlaces(
  world: World,
  ctx: SystemContext,
  members: readonly Entity[],
  on: boolean,
): void {
  for (const e of members) {
    if (!world.has(e, WildHabitat) || world.has(e, Owner) || world.has(e, HoldsPlace) === on) continue;
    if (on) {
      world.add(e, HoldsPlace, { point: world.get(e, WildHabitat).birth });
      world.mut(e, WildHabitat).nextStayAt = ctx.tick;
      if (!world.has(e, Frightened) && !world.has(e, Anger)) stopAtNextNode(world, e);
    } else {
      world.remove(e, HoldsPlace);
      if (world.has(e, HerdMember)) world.remove(e, HerdMember);
    }
  }
  partUnlikeHerds(world, members);
}

/** A herd holds only animals bound alike: a member of `members` whose leader is bound otherwise, and a
 *  follower bound otherwise than its leader among them, leaves that herd and looks for one anew. */
function partUnlikeHerds(world: World, members: readonly Entity[]): void {
  const roster = herdRoster(world);
  roster.update();
  const parted: Entity[] = [];
  for (const e of members) {
    const leader = world.tryGet(e, HerdMember)?.leader;
    if (leader !== undefined && leader !== e && !sameLeash(world, e, leader)) parted.push(e);
    if (leader !== e) continue;
    for (const follower of roster.membersOf(e)) {
      if (follower !== e && !sameLeash(world, follower, e)) parted.push(follower);
    }
  }
  for (const e of parted) world.remove(e, HerdMember);
}

/**
 * Keep the wild animal `e` within `range` map points of `point` from now on, and never less than
 * {@link LEASH_FLOOR_POINTS}: its birth, stay and work-center points, and a held place, move there, the
 * range bounds its roaming in place of its species' own, and it decides again at once. A walk is cut at its next map point; a fight or
 * a flight runs on, and the animal comes back after. An animal already bound so, and one a seat owns or
 * claimed, is left as it is.
 */
function leashAnimal(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  e: Entity,
  point: HalfCellNode,
  range: number,
): void {
  const habitat = world.tryGet(e, WildHabitat);
  if (habitat === undefined || world.has(e, Owner)) return;
  const anchor = terrain.nodeAtClamped(point.hx, point.hy);
  const leash = Math.max(LEASH_FLOOR_POINTS, range);
  if (habitat.birth === anchor && habitat.leash === leash) return;
  const bound = world.mut(e, WildHabitat);
  bound.birth = anchor;
  bound.workCenter = anchor;
  bound.leash = leash;
  bound.food = 0;
  bound.nextPoint = undefined;
  bound.nextStayAt = ctx.tick;
  if (world.get(e, StayPoint).cell !== anchor) world.mut(e, StayPoint).cell = anchor;
  if (world.has(e, HoldsPlace)) world.mut(e, HoldsPlace).point = anchor;
  if (!world.has(e, Frightened) && !world.has(e, Anger)) stopAtNextNode(world, e);
}
