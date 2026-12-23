import { MoveGoal, ownerOf, Position, type SettlerIdentity, Sheltering } from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { positionOfNode } from '../../../nav/halfcell.js';
import type { NodeId, TerrainGraph } from '../../../nav/terrain/index.js';
import type { BattleFront } from '../../conflict/battle-alert.js';
import type { SystemContext } from '../../context.js';
import { releaseShelter, type ShelterSite, type ShelterSites } from '../../defence/index.js';
import { sheltersOnAlarm } from '../../readviews/index.js';
import { type NavigationLimit, rankFromSpot } from '../../signposts/index.js';
import { hexNodeDistance } from '../../spatial/metric.js';
import { rankLength, rankWalk } from '../../spatial/walk-rank.js';
import { enterBuilding } from '../enter-building.js';
import { isInside } from '../indoors.js';
import { interactionCell } from '../targets/index.js';
import { isUnreachableGoal, unreachableGoals } from '../unreachable-goals.js';
import { answerNeedInPlace } from './needs.js';

/**
 * THE RUN FOR COVER - the top rung of the drive ladder while its owner has a building on alarm: a civilian
 * drops what it was doing, runs to the nearest defence-mode building with room, and waits inside.
 *
 * Nothing takes a sheltering settler back out while the alarm stands: not hunger, not fatigue, not a chat,
 * not an attack order, and it does not flee. Inside it eats what it carries or what the shelter stocks. A
 * player move order still walks the unit out, and this rung walks it straight back on arrival. A settler
 * that already holds a claim keeps it; the DefenceSystem is what breaks it.
 *
 * Source basis: the defence mode is extracted; that civilians shelter in it, who counts as a civilian, and
 * how many fit are approximations. `(fromHx, fromHy)` is the settler's half-cell node, unclamped.
 */
export function planShelter(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  e: Entity,
  settler: SettlerIdentity,
  here: NodeId,
  fromHx: number,
  fromHy: number,
  limit: NavigationLimit | null,
  shelters: ShelterSites,
  front: BattleFront,
): boolean {
  const held = world.tryGet(e, Sheltering)?.shelter;
  if (held !== undefined) return walkInto(world, ctx, terrain, front, e, settler, held, here, limit);
  if (shelters.size === 0 || !sheltersOnAlarm(ctx.content, settler.jobType)) return false;
  const owner = ownerOf(world, e);
  if (owner === undefined) return false;
  const shelter = nearestShelterWithRoom(
    world,
    ctx,
    terrain,
    e,
    owner,
    here,
    fromHx,
    fromHy,
    limit,
    shelters,
  );
  if (shelter === null) return false;
  shelter.free--;
  world.add(e, Sheltering, { shelter: shelter.entity });
  return walkInto(world, ctx, terrain, front, e, settler, shelter.entity, here, limit);
}

const NO_SHELTERS: readonly ShelterSite[] = [];

/**
 * The nearest of the player's shelters that still has room and whose door this settler may head for. Ties
 * break on the ascending entity id the ledger is already sorted by.
 */
function nearestShelterWithRoom(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  e: Entity,
  player: number,
  here: NodeId,
  fromHx: number,
  fromHy: number,
  limit: NavigationLimit | null,
  shelters: ShelterSites,
): ShelterSite | null {
  // Read at the first door asked about: most asks find no site with room.
  let failed: ReturnType<typeof unreachableGoals> | undefined;
  const walk = rankWalk(rankFromSpot(limit, here));
  let best: ShelterSite | null = null;
  let bestDistance = 0;
  const sites = shelters.get(player) ?? NO_SHELTERS;
  for (let i = 0; i < sites.length; i++) {
    const site = sites[i] as ShelterSite;
    if (site.free <= 0) continue;
    // By straight line a door is resolved only for a candidate that beats the running best: the resolve
    // walks the footprint's approach cells. Under a walk every site with room pays it, since the door is
    // what the walk is measured to, and no walk undercuts the door's hex distance.
    let distance = Math.abs(site.hx - fromHx) + Math.abs(site.hy - fromHy);
    if (walk === undefined && best !== null && distance >= bestDistance) continue;
    const door = interactionCell(world, ctx, terrain, site.entity, here);
    if (walk !== undefined && best !== null && hexNodeDistance(terrain, here, door) >= bestDistance) continue;
    if (failed === undefined) failed = unreachableGoals(world, ctx, e);
    if (!doorIsWalkable(door, limit, failed)) continue;
    if (walk !== undefined) {
      distance = rankLength(walk, door, distance, best === null ? undefined : bestDistance);
      if (best !== null && distance >= bestDistance) continue;
    }
    best = site;
    bestDistance = distance;
  }
  return best;
}

/** Whether this settler may head for `door`: inside its signpost confinement, which the alarm does not
 *  suspend, and not a goal its routes have just failed to reach. */
function doorIsWalkable(
  door: NodeId,
  limit: NavigationLimit | null,
  failed: ReturnType<typeof unreachableGoals>,
): boolean {
  if (limit !== null && !limit.allowsNode(door)) return false;
  return !isUnreachableGoal(failed, door);
}

/**
 * Walk `e` to its shelter's door, step it inside on arrival, and hold it there; under cover it can only
 * answer a need with what it carries or the shelter stocks. Returns false only when the door has stopped
 * being walkable, giving up the claim rather than standing outside a door forever.
 */
function walkInto(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  front: BattleFront,
  e: Entity,
  settler: SettlerIdentity,
  shelter: Entity,
  here: NodeId,
  limit: NavigationLimit | null,
): boolean {
  if (isInside(world, e, shelter)) {
    answerNeedInPlace(world, ctx, front, e, settler, shelter);
    return true;
  }
  const door = interactionCell(world, ctx, terrain, shelter, here);
  if (!doorIsWalkable(door, limit, unreachableGoals(world, ctx, e))) {
    releaseShelter(world, e);
    return false;
  }
  // A mid-leg reroute can already round into the door's node bucket. Wait for its exact centre
  // before entering; otherwise the shelter would swallow the last fraction of a visible walk.
  if (here === door) {
    const d = terrain.coordsOf(door);
    const centre = positionOfNode(d.x, d.y);
    const p = world.get(e, Position);
    if (p.x !== centre.x || p.y !== centre.y) {
      world.add(e, MoveGoal, { cell: door });
      return true;
    }
  }
  enterBuilding(world, e, shelter, here, door);
  return true;
}
