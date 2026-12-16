import {
  atPeace,
  Building,
  fightsPlayer,
  Health,
  isWildlife,
  Owner,
  ownerOf,
  Palisade,
  Position,
  Projectile,
  Resting,
  Settler,
} from '../../components/index.js';
import { eventAt } from '../../core/events.js';
import { fx } from '../../core/fixed.js';
import type { Entity, World } from '../../ecs/world.js';
import { hexNeighboursOf, nodeHxOfPosition, nodeHyOfPosition } from '../../nav/halfcell.js';
import type { NodeId, TerrainGraph } from '../../nav/terrain/index.js';
import type { System, SystemContext } from '../context.js';
import { landStrandedDrops } from '../economy/goods-evict.js';
import { grantFightExperience, WHOLE_CLIP } from '../progression/index.js';
import { trySettlerIdentity } from '../readviews/index.js';
import {
  applyPendingHitReactions,
  type PendingHitReaction,
  resolveCombatHit,
} from '../settlers/atomics/effects/combat/index.js';
import { fellStruckTree } from '../settlers/atomics/effects/goods/index.js';
import { canonicalById, entityNode } from '../spatial/nodes.js';
import { resourcesAtNode } from '../spatial/resources.js';
import { passIndexOf } from './combat-index.js';
import { targetBodyNodes } from './target-node.js';
import { isStructureTarget, mayTarget } from './targeting.js';
import { wallsCoveringNode } from './wall-cover.js';
import { damageVsTarget, hitSoundVsMaterial, targetMaterial, weaponDamageVsTarget } from './weapons.js';

type Flight = NonNullable<(typeof Projectile)['__value']>;

/** The most objects one shot strikes. Original behavior: the list a landing collects holds 100. */
const STRUCK_LIST_CAPACITY = 100;

/**
 * ProjectileSystem - carry every in-flight {@link Projectile} along its release-time chord and, on its land
 * tick, strike what stands where it comes down. The launch is the AtomicSystem's `attack` effect at the
 * shooter's release frame, or a defence-mode building's own shot; each hit runs the same
 * {@link resolveCombatHit} a melee swing does.
 *
 * Projectiles are visited in canonical ascending-id order and a victim's reaction is deferred past the
 * loop, so a flinch tie-break is order-independent. Cost scales with the count of active projectiles:
 * nothing else scans them, a landing asks the combat index and the wall cover about one node (seven for an
 * area shot), and a spent shot is destroyed the instant it lands.
 */
export const projectileSystem: System = (world, ctx) => {
  // Deferred reactions from any survivor struck this tick, so a flinch added mid-loop cannot perturb a
  // later projectile's hit decision.
  const pendingReactions: PendingHitReaction[] = [];
  const shots = world.canonicalQuery(Projectile, Position);
  for (let i = 0; i < shots.length; i++) {
    const p = shots[i] as Entity;
    const proj = world.get(p, Projectile);
    // Loosed this tick: it does not move, so a shot is observable at its launch point (approximated - the
    // sub-tick release instant is unreadable).
    if (proj.launchTick === ctx.tick) continue;
    if (ctx.tick >= proj.landTick) land(world, ctx, p, proj, pendingReactions);
    else fly(world, p, proj, ctx.tick);
  }
  applyPendingHitReactions(world, ctx, pendingReactions);
};

/**
 * Place shot `p` on its chord for `tick`. It reaches the aim the tick before it lands and is held there
 * for that one snapshot, so presentation interpolates the final segment instead of removing the arrow
 * short of it.
 */
function fly(world: World, p: Entity, proj: Flight, tick: number): void {
  const span = fx.fromInt(Math.max(1, proj.landTick - proj.launchTick - 1));
  const flown = fx.fromInt(Math.min(tick - proj.launchTick, fx.toInt(span)));
  const pos = world.mut(p, Position);
  pos.x = fx.add(proj.originX, fx.mulDiv(fx.sub(proj.aimX, proj.originX), flown, span));
  pos.y = fx.add(proj.originY, fx.mulDiv(fx.sub(proj.aimY, proj.originY), flown, span));
}

/**
 * Bring shot `p` down at its aim: the blow lands on what it strikes there, or the shot thuds into the dirt.
 * A siege shot's burst is announced either way for its smoke.
 */
function land(
  world: World,
  ctx: SystemContext,
  p: Entity,
  proj: Flight,
  pendingReactions: PendingHitReaction[],
): void {
  const at = eventAt(proj.aimX, proj.aimY);
  let struckAny = false;
  let woundedAny = false;
  let woundedLiving = false;
  let blockedAny = false;
  const victims = struckVictims(world, ctx, proj);
  for (let i = 0; i < victims.length; i++) {
    const victim = victims[i] as Entity;
    if (peaceSpares(world, proj, victim)) continue;
    const hitSoundType = hitSoundVsMaterial(proj, targetMaterial(world, ctx, victim));
    const source = atWar(world, proj.player ?? undefined, ownerOf(world, victim))
      ? 'projectile'
      : 'collateral';
    // Original behavior: a shot that does its victim no damage thuds like one that strikes nothing.
    const wound = strike(world, ctx, proj, victim, source, pendingReactions);
    if (wound === null) continue;
    // A blocked arrow wounds no one and trains its shooter nothing; it sounds the block, not a hit.
    if ('blocked' in wound) {
      blockedAny = true;
      ctx.events.emit({
        kind: 'arrowBlocked',
        projectile: p,
        shooter: proj.source,
        ...(proj.player !== null ? { shooterPlayer: proj.player } : {}),
        target: victim,
        munitionType: proj.munitionType,
        soundType: wound.blocked.soundType,
        at,
      });
      continue;
    }
    struckAny = true;
    // A script-shielded victim takes no hitpoints and so trains no one.
    if (wound.damage > 0) {
      woundedAny = true;
      if (!isStructureTarget(world, victim)) woundedLiving = true;
    }
    // Ranged: the projectile announces its own `projectileHit`, not a melee `combatHit`.
    ctx.events.emit({
      kind: 'projectileHit',
      ...wound,
      projectile: p,
      shooter: proj.source,
      ...(proj.player !== null ? { shooterPlayer: proj.player } : {}),
      ...(source === 'collateral' ? { collateral: true } : {}),
      target: victim,
      munitionType: proj.munitionType,
      at,
      ...(hitSoundType !== undefined ? { soundType: hitSoundType } : {}),
      ...(isStructureTarget(world, victim) ? { structure: true } : {}),
    });
  }
  // Original behavior: a shot that did damage trains its shooter once, however many it struck; our rule
  // gives the full share when any of them lived.
  if (woundedAny) {
    const struck = woundedLiving ? 'living' : 'structure';
    const weapon = proj.weaponMainType ?? undefined;
    const share = proj.blowShare ?? WHOLE_CLIP;
    grantFightExperience(world, ctx, proj.source, weapon, 'shot', proj.blowTicks, struck, share);
  }
  if (!struckAny && !blockedAny) {
    ctx.events.emit({
      kind: 'projectileMissed',
      projectile: p,
      shooter: proj.source,
      munitionType: proj.munitionType,
      at,
      missSounds: proj.missSounds,
    });
  }
  if (proj.area) fellTreesUnder(world, ctx, proj);
  if (proj.impact !== null) {
    ctx.events.emit({
      kind: 'groundBurst',
      projectile: p,
      munitionType: proj.munitionType,
      at,
      ...(proj.impact.smokeTicks !== null ? { smokeTicks: proj.impact.smokeTicks } : {}),
    });
  }
  world.destroy(p);
}

/**
 * Land shot `proj`'s blow on `victim`; null when computed damage is non-positive, the block when the
 * victim's weapon blocked the arrow. The victim's armor picks the damage column,
 * as a melee swing's does. Original behavior: the blow comes from where the shot was loosed, which a
 * person's hit direction reads, and a siege shot (the only kind with an `impact`) is a vehicle's, which the
 * commander's amulets do not raise. A side not at war with the shooter, which only a `hitSelf` weapon reaches,
 * takes the wound without turning hostile over it (approximation: the original's diplomacy reaction to
 * friendly splash is unconfirmed).
 */
function strike(
  world: World,
  ctx: SystemContext,
  proj: Flight,
  victim: Entity,
  source: 'projectile' | 'collateral',
  pendingReactions: PendingHitReaction[],
): ReturnType<typeof resolveCombatHit> {
  const material = targetMaterial(world, ctx, victim);
  const blow = {
    damage: damageVsTarget(
      world,
      ctx,
      victim,
      weaponDamageVsTarget(world, ctx.content, proj, victim, material),
      proj.impact !== null,
    ),
    weaponMainType: proj.weaponMainType,
    hitSoundType: hitSoundVsMaterial(proj, material) ?? null,
    from: { x: proj.originX, y: proj.originY },
    side: proj.player,
    vehicleShot: proj.impact !== null,
    blowTicks: proj.blowTicks,
    ...(proj.blowShare !== undefined ? { blowShare: proj.blowShare } : {}),
    ...(proj.frostOnHitPct !== undefined ? { frostOnHitPct: proj.frostOnHitPct } : {}),
  };
  return resolveCombatHit(world, ctx, proj.source, victim, blow, pendingReactions, source);
}

/** Whether a blow between these owners is an act of war: either side fights the other ({@link fightsPlayer}),
 *  or one of them is no player (wildlife and neutral bodies take no diplomacy). */
function atWar(world: World, shooter: number | undefined, victim: number | undefined): boolean {
  if (shooter === undefined || victim === undefined) return true;
  if (shooter === victim) return false;
  return fightsPlayer(world, shooter, victim) || fightsPlayer(world, victim, shooter);
}

/**
 * What a shot coming down at its aim strikes. Original behavior: a shot strikes the first thing standing
 * where it lands, men and beasts before a house or a wall, and an area shot strikes everything on the
 * landing point and its six neighbours: the men and beasts out in the open, and the vehicles, houses and
 * walls whose bodies cover a node. A shot passes over its own side's, and also, as an approximation, over
 * those of friends and neutrals; a `hitSelf` weapon passes over nobody.
 *
 * Approximation, differing on any shared node: the original takes the first entry of the node's own list
 * of standing units, then the house there, and never prefers the victim it was loosed at. Here the first
 * thing is that victim when it stands there, then the lowest-id man, beast or vehicle, then a house whose
 * body covers the node, then a wall. An area shot here collects every man and beast of the seven nodes
 * before any house, where the original fills its list node by node; the two differ only past its
 * 100-object cap. With no combat pass this tick no fight was possible, so only the victim loosed at, or
 * the house it went into, can be struck.
 */
function struckVictims(world: World, ctx: SystemContext, proj: Flight): readonly Entity[] {
  const terrain = ctx.terrain;
  const target = proj.target !== null && strikeable(world, proj.target) ? proj.target : null;
  if (terrain === undefined) return target === null ? [] : [target];
  const landing = landingNode(terrain, proj);
  const nodes = proj.area ? [landing, ...inBoundsNeighbours(terrain, landing)] : [landing];
  const targetThere = target !== null && nodes.some((node) => stands(world, ctx, terrain, target, node));
  const shelter = shelterStruck(world, ctx, terrain, proj, nodes);
  const index = passIndexOf(world, ctx.tick);
  if (index === null) return targetThere && target !== null ? [target] : shelter === null ? [] : [shelter];
  if (targetThere && target !== null && !proj.area) return [target];
  const seeker = proj.hitSelf ? null : proj.player;
  const onNode = (building: boolean) => (e: Entity) =>
    world.has(e, Building) === building && strikeable(world, e) && strayMayStrike(world, ctx, proj, e);
  if (!proj.area) {
    const x = terrain.xOf(landing);
    const y = terrain.yOf(landing);
    const first =
      index.nearest(x, y, 0, 0, onNode(false), seeker)?.entity ??
      shelter ??
      index.nearest(x, y, 0, 0, onNode(true), seeker)?.entity ??
      wallsCovering(world, ctx, terrain, proj, nodes)[0];
    return first === undefined ? [] : [first];
  }
  const struck = new Set<Entity>();
  for (const building of [false, true]) {
    for (const node of nodes) {
      const x = terrain.xOf(node);
      const y = terrain.yOf(node);
      const room = STRUCK_LIST_CAPACITY - struck.size;
      if (room <= 0) break;
      for (const { entity } of index.nearestFew(x, y, 0, 0, onNode(building), room, seeker, 0)) {
        struck.add(entity);
      }
    }
  }
  if (shelter !== null && struck.size < STRUCK_LIST_CAPACITY) struck.add(shelter);
  for (const wall of wallsCovering(world, ctx, terrain, proj, nodes)) {
    if (struck.size >= STRUCK_LIST_CAPACITY) break;
    struck.add(wall);
  }
  return [...struck];
}

/**
 * The house that takes a shot whose victim went indoors before it landed: the one the victim is inside,
 * when the shot comes down on the doorstep the victim stands on there and may strike that house. Not the
 * original's rule: without it such a shot thuds into the empty doorstep, since a house's body leaves its
 * door node out.
 */
function shelterStruck(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  proj: Flight,
  nodes: readonly NodeId[],
): Entity | null {
  if (proj.target === null || !world.has(proj.target, Position)) return null;
  const house = world.tryGet(proj.target, Resting)?.at;
  if (house === undefined || !strikeable(world, house) || !strayMayStrike(world, ctx, proj, house))
    return null;
  if (sparedSide(world, proj, ownerOf(world, house))) return null;
  return nodes.includes(entityNode(world, terrain, proj.target)) ? house : null;
}

/**
 * Topple every tree anchored on area shot `proj`'s landing point or its six neighbours. Original behavior:
 * one catapult stone fells each full-grown such tree outright and clears a young one, whoever's ground it
 * stands on; a falling tree is no
 * hit, so it neither trains the shooter nor keeps the shot from thudding. The original keys this on the
 * catapult's weapon type, the content's only area weapon. The drops a fall leaves cut off are carried to
 * the landing point once every tree is down, since a tree felled first is still hemmed in by the rest.
 */
function fellTreesUnder(world: World, ctx: SystemContext, proj: Flight): void {
  const terrain = ctx.terrain;
  if (terrain === undefined) return;
  const landing = landingNode(terrain, proj);
  const felled: NodeId[] = [];
  for (const node of [landing, ...inBoundsNeighbours(terrain, landing)]) {
    // Copied: felling removes the tree from the index's live bucket.
    for (const tree of [...resourcesAtNode(world, terrain.xOf(node), terrain.yOf(node))]) {
      const cell = fellStruckTree(world, ctx, tree);
      if (cell !== null) felled.push(cell);
    }
  }
  for (const cell of felled) landStrandedDrops(world, ctx, terrain, cell, landing);
}

/** The map point shot `proj` comes down on. */
function landingNode(terrain: TerrainGraph, proj: Flight): NodeId {
  return terrain.nodeAtClamped(
    nodeHxOfPosition(proj.aimX, proj.aimY),
    nodeHyOfPosition(proj.aimX, proj.aimY),
  );
}

/**
 * The walls whose bodies cover one of `nodes` and that `proj` may strike, ascending by id. The combat index
 * holds no wall, so the held wall cover names the candidates.
 */
function wallsCovering(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  proj: Flight,
  nodes: readonly NodeId[],
): Entity[] {
  const covering = new Set<Entity>();
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i] as NodeId;
    const coveringNode = wallsCoveringNode(world, ctx, terrain, node);
    for (let j = 0; j < coveringNode.length; j++) {
      const wall = coveringNode[j] as Entity;
      covering.add(wall);
    }
  }
  const walls: Entity[] = [];
  for (const wall of covering) {
    if (!strikeable(world, wall) || !strayMayStrike(world, ctx, proj, wall)) continue;
    if (!sparedSide(world, proj, ownerOf(world, wall))) walls.push(wall);
  }
  return canonicalById(walls);
}

/** The sides the combat index never offers a shot: its own, and one at peace with it both ways. A
 *  `hitSelf` weapon spares none. */
function sparedSide(world: World, proj: Flight, owner: number | undefined): boolean {
  if (proj.hitSelf || proj.player === null || owner === undefined) return false;
  return owner === proj.player || !atWar(world, proj.player, owner);
}

/** Whether a lobby peace binds `e`'s owner to the side that loosed `proj`. Keyed on the side the flight
 *  recorded at launch, so a shot still spares the partners once its shooter is gone; a `hitSelf` weapon
 *  spares them too. */
function peaceSpares(world: World, proj: Flight, e: Entity): boolean {
  const owner = ownerOf(world, e);
  return proj.player !== null && owner !== undefined && atPeace(world, proj.player, owner);
}

/** The six map-point neighbours of `node` that lie on the map. */
function inBoundsNeighbours(terrain: TerrainGraph, node: NodeId): NodeId[] {
  return hexNeighboursOf(terrain.xOf(node), terrain.yOf(node))
    .filter((n) => terrain.inBounds(n.hx, n.hy))
    .map((n) => terrain.nodeAt(n.hx, n.hy));
}

/**
 * Whether a stray shot strikes `e`, beyond the player sides the combat index already spares. A wild
 * animal is struck like anyone else, and so is every man under a `hitSelf` weapon. A side without a
 * player, an unowned shooter or bystander, is otherwise spared unless its tribe is hostile to the
 * shooter's, and an ownerless house or wall is never struck.
 */
function strayMayStrike(world: World, ctx: SystemContext, proj: Flight, e: Entity): boolean {
  if (e === proj.source || peaceSpares(world, proj, e)) return false;
  if (world.has(e, Building) || world.has(e, Palisade)) return world.has(e, Owner);
  if (isWildlife(world, e) || proj.hitSelf) return true;
  if (proj.player !== null && world.has(e, Owner)) return true;
  const shooter = trySettlerIdentity(world, ctx.content, proj.source);
  const bystander = world.tryGet(e, Settler);
  if (shooter === undefined || bystander === undefined) return false;
  return mayTarget(world, ctx, proj.source, shooter.tribe, shooter.jobType, e, bystander.tribe);
}

/** Whether `e` is there to be struck: alive, placed, and not sheltering indoors. */
function strikeable(world: World, e: Entity): boolean {
  const health = world.tryGet(e, Health);
  if (health === undefined || health.hitpoints <= 0) return false;
  return world.has(e, Position) && !world.has(e, Resting);
}

/** Whether `e` stands on `node`: its own node, or any node of a building's, a wall's or a vehicle's body. */
function stands(world: World, ctx: SystemContext, terrain: TerrainGraph, e: Entity, node: NodeId): boolean {
  const body = targetBodyNodes(world, ctx, terrain, e);
  return body === null ? entityNode(world, terrain, e) === node : body.includes(node);
}
