import type { ContentSet } from '@open-northland/data';
import {
  Anger,
  AnimalForm,
  AttackOrder,
  CurrentAtomic,
  Engagement,
  Equipment,
  Fleeing,
  Garrison,
  Health,
  HuntFocus,
  isValidPlayer,
  MoveGoal,
  Owner,
  PathFollow,
  PathRequest,
  PathRoute,
  PlayerOrder,
  Position,
  Resting,
  Settler,
  Stance,
  StandIn,
  Stranded,
  UnreachableTargets,
} from '../../components/index.js';
import type { Component, Entity, World } from '../../ecs/world.js';
import type { NodeId, TerrainGraph } from '../../nav/terrain/index.js';
import type { SystemContext } from '../context.js';
import { isManningShelter } from '../defence/index.js';
import { isTravelling } from '../movement/nav-state.js';
import {
  isAggressiveAnimal,
  isAnimalTribe,
  isBattleFighter,
  isFighterJob,
  isHunterJob,
  MILITARY_MODE,
  type MilitaryMode,
  settlerIdentity,
  stanceMode,
} from '../readviews/index.js';
import { atomicHoldsSettler } from '../settlers/atomics/busy.js';
import { hexNodeDistance } from '../spatial/metric.js';
import { entityNode } from '../spatial/nodes.js';
import { ATTACK_RETURN_SLACK_NODES, guardPost } from './chase.js';
import type { CombatIndex } from './combat-index.js';
import { asleepOnDuty } from './engage-combatant.js';
import { DEFEND_RADIUS_NODES } from './engagement.js';
import { ANIMAL_AGGRO_RADIUS_NODES, SIGHT_RADIUS_NODES, wildPursuit } from './targeting.js';
import { garrisonReach, postSpan } from './tower-post.js';
import { armedWith, type WeaponReach } from './weapons.js';

/**
 * Whether `e` may act in this combat pass. False proves `engageCombatant` would leave it with no write and
 * no draw: every rung it reaches either returns or drops state it does not hold, and the target search
 * finds nothing. Asked in the pass's own order, so it reads each unit as the ladder would. `nearStranger`
 * false says the index's `unitsNearStrangers` did not list `e` within {@link PRESENCE_RADIUS}, nor within its
 * {@link reachPastPresence}, and it does not {@link searchesPastPresence}, so an owned unit in a player slot
 * fails every presence test without asking it. A presence test the coarse cells pass is asked again of the
 * members themselves ({@link searchMayFind}).
 */
export function mayEngage(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  index: CombatIndex,
  e: Entity,
  nearStranger = true,
): boolean {
  if (holdsLadderState(world, e)) return true;
  // Every rung a settler manning a shelter reaches stands it down, dropping state it does not hold.
  if (isManningShelter(world, e)) return false;
  // A sleeper in the open reads the battle front; any other clip holds its settler out of the pass.
  if (asleepOnDuty(world, e)) return true;
  if (atomicHoldsSettler(world, e)) return false;
  // A plain move order benches the unit, and so does an attack-move resting after a refused chase.
  const order = world.tryGet(e, PlayerOrder);
  const march = order?.attackMove;
  if (order !== undefined && (march === undefined || ctx.tick < march.blockedUntil)) return false;
  const marching = order !== undefined;
  const settler = settlerIdentity(world, ctx.content, e);
  // A hunter's prey search is never presence-gated, and it keeps its own rest and lock.
  if (isHunterJob(ctx.content, settler.jobType)) return true;
  const garrisoned = world.has(e, Garrison);
  const owner = world.tryGet(e, Owner);
  if (garrisoned && owner === undefined) return true;
  // An attack-move march acts under ATTACK whatever its stance, as the ladder's own acting mode does.
  const mode =
    owner === undefined ? null : marching ? MILITARY_MODE.ATTACK : stanceMode(world, ctx.content, e);
  // The ladder stands down an owned civilian under IGNORE off a post, dropping state it does not hold.
  if (
    mode === MILITARY_MODE.IGNORE &&
    !garrisoned &&
    !isFighterJob(ctx.content, settler.jobType) &&
    !world.has(e, AnimalForm)
  )
    return false;
  // Only a march runs ahead of the rung that leaves a walker to the drive that sent it.
  if (!marching && isTravelling(world, e)) return false;
  const here = entityNode(world, terrain, e);
  if (owner === undefined || mode === null) {
    if (!isAnimalTribe(ctx.content, settler.tribe)) return true; // a scenario civ's search is ungated
    // A passive animal stands down; a provoked one holds Anger.
    if (!isAggressiveAnimal(ctx.content, settler.tribe)) return false;
    const pursuit = wildPursuit(world, ctx, terrain, e, here);
    if (pursuit.kind !== 'search') return pursuit.kind !== 'idle';
    const { center } = pursuit;
    return index.civsWithin(terrain.xOf(center), terrain.yOf(center), ANIMAL_AGGRO_RADIUS_NODES);
  }
  if (!nearStranger && isValidPlayer(owner.player)) {
    // Every search below finds nothing, so only a guard off its anchor acts, and not from a manned post.
    if (
      !guardsAnchor(ctx.content, mode, settler.jobType, world.has(e, AnimalForm)) ||
      !awayFromAnchor(world, ctx, terrain, e, here)
    )
      return false;
    return !garrisoned || index.mannedPost(world, ctx, e) === null;
  }
  const x = terrain.xOf(here);
  const y = terrain.yOf(here);
  // A manned post searches its weapon's reach raised by the tower, and neither flees nor walks back.
  const post = garrisoned ? index.mannedPost(world, ctx, e) : null;
  if (post !== null) {
    const reach = postedSearchReach(world, ctx, terrain, e, post);
    return index.othersWithin(owner.player, x, y, reach) && index.bandHoldsMember(owner.player, x, y, reach);
  }
  // With nothing to fight, a guard walks back to its anchor and drops its route state.
  const guard = guardsAnchor(ctx.content, mode, settler.jobType, world.has(e, AnimalForm));
  if (guard && awayFromAnchor(world, ctx, terrain, e, here)) return true;
  // Every owned search stays inside this, bar a fighter's weapon reach where that is longer: a fighter
  // takes up whatever enters its reach.
  const radius = isBattleFighter(world, ctx.content, e)
    ? Math.max(PRESENCE_RADIUS, reachOf(world, ctx, e))
    : PRESENCE_RADIUS;
  if (radius > PRESENCE_RADIUS && index.clearOfStrangers(e, radius)) return false;
  if (!index.othersWithin(owner.player, x, y, radius)) return false;
  return searchMayFind(world, ctx, terrain, index, e, owner.player, here, guard);
}

/**
 * Whether the ladder could do anything for owned `e`, standing on `here` with a stranger in the coarse
 * cells around it: its search lists a member ({@link CombatIndex.bandHoldsMember}), or its break-off walks
 * a fighter back to an anchor it strayed from. A guard home beside a covered anchor searches the ground
 * around that anchor, so its band reaches that much farther from `here`.
 */
function searchMayFind(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  index: CombatIndex,
  e: Entity,
  player: number,
  here: NodeId,
  guard: boolean,
): boolean {
  // A guard's break-off drops the stand-in routing left it on.
  if (guard && world.has(e, StandIn)) return true;
  let radius = Math.max(PRESENCE_RADIUS, reachOf(world, ctx, e));
  const anchor = world.tryGet(e, Stance)?.anchorCell ?? null;
  // A guard standing on its covered anchor steps off to the post beside it.
  if (guard && guardPost(world, ctx, terrain, anchor ?? here, here) !== here) return true;
  if (anchor !== null && anchor !== here) {
    const off = hexNodeDistance(terrain, anchor, here);
    if (guard) radius += off;
    else if (off > ATTACK_RETURN_SLACK_NODES) return true;
  }
  return index.bandHoldsMember(player, terrain.xOf(here), terrain.yOf(here), radius);
}

/** The stores whose membership, or whose values for {@link READY_VALUES}, can change {@link readinessOf},
 *  {@link searchesPastPresence} or {@link reachPastPresence}. A job change arrives through the settler
 *  trade log instead of a Settler value feed. */
export const READY_MEMBERSHIP: readonly Component<unknown>[] = [
  Settler,
  AnimalForm,
  Health,
  Position,
  Owner,
  Engagement,
  AttackOrder,
  Anger,
  Fleeing,
  HuntFocus,
  UnreachableTargets,
  Garrison,
  Stance,
  CurrentAtomic,
  Resting,
  MoveGoal,
  PathRequest,
  PathFollow,
  PathRoute,
  Stranded,
  Equipment,
];
export const READY_VALUES: readonly Component<unknown>[] = [Owner, Stance, CurrentAtomic, Equipment];

/** How a combatant might pass {@link mayEngage} ({@link readinessOf}). */
export type Readiness = 'ready' | 'posted' | 'astray' | 'settled' | 'none';

/**
 * How combatant `e` might pass {@link mayEngage}, read off `e`'s own {@link READY_MEMBERSHIP} stores and,
 * for an anchored guard at rest, its node. `ready` covers every `true` that function returns without the
 * index's presence test wherever `e` stands: a superset. `posted` is a garrison in a player slot holding
 * none of those, which passes only off its post or by its presence test ({@link idleAtPost}). A guard at
 * rest is `astray` off its anchor, where it passes as `ready` does, and `settled` on it; the answer holds
 * until its node changes. `settled` and `none` pass only when an owned one's presence test does.
 */
export function readinessOf(
  world: World,
  content: ContentSet,
  terrain: TerrainGraph | undefined,
  e: Entity,
): Readiness {
  if (holdsLadderState(world, e)) return 'ready';
  // A sleeper in the open, or one asleep on its tower.
  const garrisoned = world.has(e, Garrison);
  if (world.tryGet(e, CurrentAtomic)?.effect.kind === 'sleep' && (garrisoned || !world.has(e, Resting)))
    return 'ready';
  const settler = settlerIdentity(world, content, e);
  if (isHunterJob(content, settler.jobType)) return 'ready';
  const owner = world.tryGet(e, Owner);
  if (owner === undefined) {
    const acts =
      garrisoned || !isAnimalTribe(content, settler.tribe) || isAggressiveAnimal(content, settler.tribe);
    return acts ? 'ready' : 'none';
  }
  // Outside the player slots it holds no bit the presence test could find it by.
  if (!isValidPlayer(owner.player)) return 'ready';
  if (garrisoned) return 'posted';
  const mode = stanceMode(world, content, e);
  if (!guardsAnchor(content, mode, settler.jobType, world.has(e, AnimalForm)) || isTravelling(world, e))
    return 'none';
  if (world.has(e, PathRoute) || world.has(e, Stranded)) return 'ready';
  const anchor = world.tryGet(e, Stance)?.anchorCell ?? null;
  if (anchor === null) return 'none';
  // Beside a covered anchor only `guardPost` says whether the guard is home, so `mayEngage` asks it.
  return terrain !== undefined && entityNode(world, terrain, e) === anchor ? 'settled' : 'astray';
}

/**
 * Whether `posted` garrison `e` ({@link readinessOf}) stands idle on its post: it holds it and its search
 * over its reach raised by the tower can list no one, the presence test {@link mayEngage} would fail it
 * on.
 */
export function idleAtPost(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  index: CombatIndex,
  e: Entity,
): boolean {
  const post = index.mannedPost(world, ctx, e);
  if (post === null) return false;
  const reach = postedSearchReach(world, ctx, terrain, e, post);
  if (index.clearOfStrangers(e, reach)) return true;
  const owner = world.tryGet(e, Owner);
  if (owner === undefined) return false;
  const here = entityNode(world, terrain, e);
  const x = terrain.xOf(here);
  const y = terrain.yOf(here);
  return !index.othersWithin(owner.player, x, y, reach) || !index.bandHoldsMember(owner.player, x, y, reach);
}

/** The radius (map points) {@link mayEngage}'s presence test asks for an owned unit that
 *  {@link searchesPastPresence} leaves out: the sight and defend radii. */
export const PRESENCE_RADIUS = Math.max(SIGHT_RADIUS_NODES, DEFEND_RADIUS_NODES);

/**
 * Whether owned unit `e` in a player slot may ask {@link mayEngage}'s presence test past
 * {@link PRESENCE_RADIUS} wherever it stands: a garrison, whose manned post searches its reach raised by
 * the tower. Read off `e`'s own {@link READY_MEMBERSHIP} stores alone.
 */
export function searchesPastPresence(world: World, e: Entity): boolean {
  const owner = world.tryGet(e, Owner);
  return owner !== undefined && isValidPlayer(owner.player) && world.has(e, Garrison);
}

/**
 * How far past {@link PRESENCE_RADIUS} owned fighter `e` in a player slot searches: its weapon's reach in
 * map points when that is longer, else 0. Its presence test passes only with a stranger inside that reach.
 * Read off `e`'s own {@link READY_MEMBERSHIP} stores alone.
 */
export function reachPastPresence(world: World, ctx: Pick<SystemContext, 'content'>, e: Entity): number {
  const owner = world.tryGet(e, Owner);
  if (owner === undefined || !isValidPlayer(owner.player)) return 0;
  if (!isBattleFighter(world, ctx.content, e)) return 0;
  const reach = reachOf(world, ctx, e);
  return reach > PRESENCE_RADIUS ? reach : 0;
}

/** Whether a unit under `mode` holds a guard's anchor: DEFEND, or IGNORE on a fighter. */
function guardsAnchor(
  content: ContentSet,
  mode: MilitaryMode,
  jobType: number | null,
  animal = false,
): boolean {
  return (
    mode === MILITARY_MODE.DEFEND ||
    (mode === MILITARY_MODE.IGNORE && (animal || isFighterJob(content, jobType)))
  );
}

/** Whether guard `e` standing on `here` has a walk back to its post to make or route state to drop. */
function awayFromAnchor(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  e: Entity,
  here: NodeId,
): boolean {
  if (world.has(e, PathRoute) || world.has(e, Stranded)) return true;
  const anchor = world.tryGet(e, Stance)?.anchorCell ?? here;
  return anchor !== here && guardPost(world, ctx, terrain, anchor, here) !== here;
}

/** Whether `e` holds state the engage ladder resolves, re-checks or reaps whoever stands near it. */
function holdsLadderState(world: World, e: Entity): boolean {
  return (
    world.has(e, Engagement) ||
    world.has(e, AttackOrder) ||
    world.has(e, Anger) ||
    world.has(e, Fleeing) ||
    world.has(e, HuntFocus) ||
    world.has(e, UnreachableTargets)
  );
}

/** How far `e`'s weapon strikes in map points, 0 when it holds none. */
function reachOf(world: World, ctx: Pick<SystemContext, 'content'>, e: Entity): number {
  return heldReach(world, ctx, e)?.maxRange ?? 0;
}

function heldReach(world: World, ctx: Pick<SystemContext, 'content'>, e: Entity): WeaponReach | null {
  return armedWith(world, ctx, e);
}

/** How far from his own node in map points posted `e` on `post` looks: his {@link garrisonReach} from the
 *  post's walls and the post's span; 0 when he holds no weapon. */
function postedSearchReach(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  e: Entity,
  post: Entity,
): number {
  const held = heldReach(world, ctx, e);
  return held === null
    ? 0
    : garrisonReach(ctx.content, held).maxRange + postSpan(world, ctx, terrain, post, held);
}
