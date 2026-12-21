import {
  Health,
  HoldsPlace,
  MoveGoal,
  Settler,
  StayPoint,
  WildHabitat,
  YoungAnimal,
} from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import { hexRingHx, hexRingHy, hexRingLength } from '../../nav/halfcell.js';
import type { NodeId, Traversal } from '../../nav/terrain/index.js';
import { angryAnimal } from '../conflict/targeting.js';
import type { SystemContext } from '../context.js';
import { buildingDoorwayNodes } from '../footprint/index.js';
import { SIDESTEP_REACH_NODES } from '../movement/animal-wander.js';
import { herdLeaderOf, leadItself } from '../movement/herd-leader.js';
import { followSpot } from '../movement/herding.js';
import { insideLeash, leashOf } from '../movement/leash.js';
import { isTravelling } from '../movement/nav-state.js';
import { SPACING_PROBES } from '../movement/spacing.js';
import { settlerMovementNode, settlerTraversal } from '../movement/traversal.js';
import { herdParams, settlerIdentity } from '../readviews/index.js';
import { hexNodeDistance, manhattan } from '../spatial/metric.js';
import { animalClipTicks, EAT_ATOMIC, idleClipTicks } from './clips.js';
import {
  birthRangeOf,
  goAwayPoint,
  grassNear,
  isGrass,
  nextGrazePoint,
  settleStayPoint,
  stayRangeOf,
  type WalkGround,
} from './range.js';

/** Original behavior: a meal adds 100..499 to an animal's hunger and a tenth of that to its hitpoints. */
const MEAL_MIN = 100;
const MEAL_SPREAD = 400;
const MEAL_HEAL_DIVISOR = 10;
/** Original behavior: a hostile adult eats nothing, and each decision costs its own food one, its fight
 *  over or not. */
const HOSTILE_FOOD_COST = 1;
/** Original behavior: one idle decision in five sends the animal to a nearby free point instead. */
const GO_AWAY_ODDS = 5;
/** How near its graze point a leader must end its leg for the leg to count as reached. Approximation:
 *  a walk that ends in a crowd stops beside the point rather than on it. */
const GRAZE_ARRIVAL_SLACK = 2;
/** How far a holder standing on ground it may not keep looks for open ground. Approximation: a doorway
 *  passage is a few map points long. */
const OPEN_GROUND_REACH = 8;

/** One pass's shared walk state: the ground every target is tested against and the spots followers took. */
export interface StayPass extends WalkGround {
  readonly ctx: SystemContext;
  readonly taken: Set<NodeId>;
}

/**
 * Original behavior, an animal's stay decision, made when its last clip or walk ends. A hungry animal eats
 * (grass under it) or walks to grass within `maximumleaderdistance`; a hostile adult skips the meal. A
 * leader then heads for a new graze point when its food is used up or it stands farther than
 * `maximumdistancetostaypoint` plus `maximumdistancetobirthpoint` from its birth point, walks back when
 * farther than `maximumdistancetostaypoint` from its stay point, and otherwise idles. A follower joins its
 * leader when farther than `maximumleaderdistance` from it or when the leader is on a graze leg, and
 * otherwise idles. Under a script's leash the leash takes the place of both ranges, an animal outside it
 * walks back before it eats, a follower outside it rejoins its leader too, and no walk the decision starts
 * ends outside it.
 *
 * An animal that holds its place decides as {@link holdStay} says.
 */
export function stayDecision(world: World, pass: StayPass, e: Entity): void {
  const { ctx, terrain } = pass;
  const herd = herdParams(ctx.content, world.get(e, Settler).tribe);
  if (herd === null) {
    idle(world, pass, e);
    return;
  }
  const here = settlerMovementNode(world, terrain, e);
  const traversal = settlerTraversal(world, e);
  if (world.has(e, HoldsPlace)) {
    holdStay(world, pass, e, here, traversal);
    return;
  }
  const leader = herdLeaderOf(world, e);
  const reached = world.get(e, WildHabitat).nextPoint;
  if (reached !== undefined) {
    if (leader === e && hexNodeDistance(terrain, here, reached) <= GRAZE_ARRIVAL_SLACK) {
      settleStayPoint(world, terrain, e, here);
    }
    world.mut(e, WildHabitat).nextPoint = undefined;
  }

  if (hostileAdult(world, ctx, e)) {
    world.mut(e, WildHabitat).food -= HOSTILE_FOOD_COST;
  } else if (
    world.get(e, WildHabitat).fedUntil - ctx.tick < 1 &&
    traversal === 'land' &&
    insideLeash(terrain, leashOf(world, e), here)
  ) {
    // Approximation: a swimmer has no grass and never feeds. One outside its leash goes back before it eats.
    eat(world, pass, e, leader, here, herd.leaderDistance, traversal);
    return;
  }
  if (leader !== e) {
    followerStays(world, pass, e, leader, here, herd.leaderDistance, herd.maxGroupSize, traversal);
    return;
  }
  const habitat = world.get(e, WildHabitat);
  const stay = world.get(e, StayPoint).cell;
  const stayRange = stayRangeOf(world, e, herd.stayPointRange);
  const birthRange = birthRangeOf(world, e, stayRange, herd.birthPointRange);
  if (hexNodeDistance(terrain, here, habitat.birth) > stayRange + birthRange) {
    world.mut(e, WildHabitat).food = 0;
    goToNextPoint(world, pass, e, here, traversal);
  } else if (habitat.food < 1) {
    goToNextPoint(world, pass, e, here, traversal);
  } else if (hexNodeDistance(terrain, here, stay) > stayRange) {
    walkTo(world, pass, e, here, stay);
  } else {
    idleOrGoAway(world, pass, e, here, traversal);
  }
}

/** Original behavior: an adult of an aggressive species, or a provoked one whose anger still runs, is
 *  hostile. */
function hostileAdult(world: World, ctx: SystemContext, e: Entity): boolean {
  return !world.has(e, YoungAnimal) && angryAnimal(world, ctx, e, world.get(e, Settler).tribe);
}

/**
 * The stay decision of an animal its anger alone holds: a hostile adult spends one food, then a leader
 * farther than its stay range from its stay point walks back to it, and otherwise the animal idles where it
 * stands. Original behavior: a leader that dropped its target at the leash walks home at once.
 * Approximation: the original's angry animal also follows its leader and grazes its range; here it stands
 * inside its range until the anger lapses, so the fight search, which skips walkers, keeps running. Answers
 * whether it decided; a provoked young one, or one whose anger lapsed, waits as before. A hostile adult
 * that holds its place decides as {@link holdStay} says, so it walks back to its point at once.
 */
export function angryStay(world: World, pass: StayPass, e: Entity): boolean {
  if (!hostileAdult(world, pass.ctx, e)) return false;
  if (world.has(e, HoldsPlace)) {
    holdStay(world, pass, e, settlerMovementNode(world, pass.terrain, e), settlerTraversal(world, e));
    return true;
  }
  world.mut(e, WildHabitat).food -= HOSTILE_FOOD_COST;
  const herd = herdParams(pass.ctx.content, world.get(e, Settler).tribe);
  const stay = world.tryGet(e, StayPoint)?.cell;
  if (herd !== null && stay !== undefined && herdLeaderOf(world, e) === e) {
    const here = settlerMovementNode(world, pass.terrain, e);
    if (hexNodeDistance(pass.terrain, here, stay) > stayRangeOf(world, e, herd.stayPointRange)) {
      walkTo(world, pass, e, here, stay);
      return true;
    }
  }
  idle(world, pass, e);
  return true;
}

function eat(
  world: World,
  pass: StayPass,
  e: Entity,
  leader: Entity,
  here: NodeId,
  range: number,
  traversal: Traversal,
): void {
  const { terrain } = pass;
  if (!isGrass(terrain, here)) {
    const grass = grassNear(pass, here, range, traversal, leashOf(world, e));
    if (grass !== null) walkTo(world, pass, e, here, grass);
    else if (leader === e) goToNextPoint(world, pass, e, here, traversal);
    else idle(world, pass, e);
    return;
  }
  feed(world, pass, e, leader);
}

/** `e` eats the grass under it; the meal comes out of its `leader`'s food. */
function feed(world: World, pass: StayPass, e: Entity, leader: Entity): void {
  const { ctx } = pass;
  const meal = MEAL_MIN + ctx.rng.int(MEAL_SPREAD);
  const habitat = world.mut(e, WildHabitat);
  habitat.fedUntil += meal;
  habitat.nextStayAt =
    ctx.tick + animalClipTicks(ctx.content, settlerIdentity(world, ctx.content, e), EAT_ATOMIC);
  const health = world.tryGet(e, Health);
  if (health !== undefined && health.hitpoints < health.max) {
    const healed = world.mut(e, Health);
    healed.hitpoints = Math.min(healed.max, healed.hitpoints + Math.floor(meal / MEAL_HEAL_DIVISOR));
  }
  if (world.has(leader, WildHabitat)) world.mut(leader, WildHabitat).food -= meal;
}

/**
 * The stay decision of an animal that holds its place: off its point it walks back, on it a hungry animal
 * eats the grass under it (a hostile adult eats nothing) and otherwise it idles. It walks nowhere else.
 * Beside its point, where a sidestep leaves it, it waits while another animal stands there, and takes the
 * spot it stands on as its point when that animal holds its own place there. Holders waiting off one point
 * take turns by id, so holders placed together part once and stay apart. A point no animal may stand on
 * moves to where the animal stands, after it walks off ground it may not keep, such as a doorway.
 */
function holdStay(world: World, pass: StayPass, e: Entity, here: NodeId, traversal: Traversal): void {
  const { ctx, terrain } = pass;
  const doorways = buildingDoorwayNodes(world, ctx, terrain);
  const standable = (node: NodeId): boolean =>
    terrain.traversable(node, traversal) && !pass.blocked.has(node) && !doorways.has(node);
  let point = world.get(e, HoldsPlace).point;
  if (here !== point || !standable(here)) {
    if (!standable(here)) {
      const ground = openGroundBeside(pass, here, standable);
      if (ground === null) idle(world, pass, e);
      else walkTo(world, pass, e, here, ground);
      return;
    }
    const open = standable(point);
    const neighbour = open ? neighbourAt(world, pass, e, point) : 'none';
    const beside = manhattan(terrain, here, point) <= SIDESTEP_REACH_NODES;
    if (open && (neighbour === 'none' || !beside)) {
      walkTo(world, pass, e, here, point);
      return;
    }
    if (neighbour === 'roaming' || pass.fields.keeperAt(here) !== e) {
      idle(world, pass, e);
      return;
    }
    world.mut(e, HoldsPlace).point = here;
    point = here;
  }
  if (world.get(e, StayPoint).cell !== point) world.mut(e, StayPoint).cell = point;
  const hungry = world.get(e, WildHabitat).fedUntil - ctx.tick < 1;
  if (hungry && traversal === 'land' && isGrass(terrain, here) && !hostileAdult(world, ctx, e)) {
    feed(world, pass, e, e);
  } else {
    idle(world, pass, e);
  }
}

/** Who stands within the stander spacing of `point` besides `e`: no one, an animal holding its own place
 *  there, or one `e` waits for. A holder waiting off its own point is in the way of a holder with a higher
 *  id only, so of two waiting the lower walks in first. */
function neighbourAt(world: World, pass: StayPass, e: Entity, point: NodeId): 'none' | 'holding' | 'roaming' {
  const { terrain, fields } = pass;
  const x = terrain.xOf(point);
  const y = terrain.yOf(point);
  let found: 'none' | 'holding' = 'none';
  for (const [dx, dy] of SPACING_PROBES) {
    if (!terrain.inBounds(x + dx, y + dy)) continue;
    const node = terrain.nodeAt(x + dx, y + dy);
    const keeper = fields.keeperAt(node);
    if (keeper === undefined || keeper === e) continue;
    const held = world.tryGet(keeper, HoldsPlace)?.point;
    if (held === node) found = 'holding';
    else if (held === undefined || keeper < e) return 'roaming';
  }
  return found;
}

/** The nearest node to `here`, ring by ring out to {@link OPEN_GROUND_REACH}, on its island that is
 *  `standable` and clear of every standing animal's field; null when none is. */
function openGroundBeside(pass: StayPass, here: NodeId, standable: (node: NodeId) => boolean): NodeId | null {
  const { terrain } = pass;
  const island = terrain.componentOf(here);
  const x = terrain.xOf(here);
  const y = terrain.yOf(here);
  for (let r = 1; r <= OPEN_GROUND_REACH; r++) {
    for (let i = 0; i < hexRingLength(r); i++) {
      const hx = hexRingHx(x, y, r, i);
      const hy = hexRingHy(y, r, i);
      if (!terrain.inBounds(hx, hy)) continue;
      const node = terrain.nodeAt(hx, hy);
      if (!standable(node) || terrain.componentOf(node) !== island) continue;
      if (pass.fields.keeperNear(node) === undefined) return node;
    }
  }
  return null;
}

function followerStays(
  world: World,
  pass: StayPass,
  e: Entity,
  leader: Entity,
  here: NodeId,
  range: number,
  maxGroupSize: number,
  traversal: Traversal,
): void {
  const { terrain } = pass;
  const leaderNode = settlerMovementNode(world, terrain, leader);
  const leg = isTravelling(world, leader) ? world.tryGet(leader, WildHabitat)?.nextPoint : undefined;
  const leash = leashOf(world, e);
  if (
    leg === undefined &&
    hexNodeDistance(terrain, here, leaderNode) <= range &&
    insideLeash(terrain, leash, here)
  ) {
    idleOrGoAway(world, pass, e, here, traversal);
    return;
  }
  const centre = leg ?? leaderNode;
  if (terrain.componentOf(centre) !== terrain.componentOf(here)) {
    leaveHerd(world, pass, e, here, maxGroupSize);
    return;
  }
  const spot = followSpot(
    terrain,
    pass.fields,
    pass.taken,
    pass.blocked,
    here,
    centre,
    range,
    traversal,
    (node) => insideLeash(terrain, leash, node),
  );
  // A leash too tight for the herd leaves a member inside it with no free spot standing where it is, since
  // a walk onto the leader would only be pushed off again.
  const noRoom = spot === centre && insideLeash(terrain, leash, here);
  if (leash !== undefined && (noRoom || !insideLeash(terrain, leash, spot))) idle(world, pass, e);
  else walkTo(world, pass, e, here, spot);
}

/**
 * Original behavior: a follower whose walk to its leader fails leaves that herd and, of a species that
 * herds at all, leads itself, then idles. Approximation: it resets its grazing as the leadership drive's
 * new leader does; the walk counts as failed before it starts when its target lies off the follower's
 * island, and one a building or wall blocks is not caught here.
 */
function leaveHerd(world: World, pass: StayPass, e: Entity, here: NodeId, maxGroupSize: number): void {
  leadItself(world, e, here, maxGroupSize);
  idle(world, pass, e);
}

function goToNextPoint(world: World, pass: StayPass, e: Entity, here: NodeId, traversal: Traversal): void {
  const { workCenter } = world.get(e, WildHabitat);
  const target = nextGrazePoint(pass, pass.ctx.rng, workCenter, here, traversal, leashOf(world, e));
  if (target === null || target === here) {
    idle(world, pass, e);
    return;
  }
  world.mut(e, WildHabitat).nextPoint = target;
  world.add(e, MoveGoal, { cell: target });
}

function idleOrGoAway(world: World, pass: StayPass, e: Entity, here: NodeId, traversal: Traversal): void {
  const spot =
    pass.ctx.rng.int(GO_AWAY_ODDS) === 0
      ? goAwayPoint(pass, pass.ctx.rng, here, traversal, leashOf(world, e))
      : null;
  if (spot !== null) walkTo(world, pass, e, here, spot);
  else idle(world, pass, e);
}

function idle(world: World, pass: StayPass, e: Entity): void {
  const { ctx } = pass;
  world.mut(e, WildHabitat).nextStayAt =
    ctx.tick + idleClipTicks(ctx.content, ctx.rng, settlerIdentity(world, ctx.content, e));
}

/** A walk the decision ends in; the animal decides again when it stands free. */
function walkTo(world: World, pass: StayPass, e: Entity, here: NodeId, target: NodeId): void {
  if (target === here) idle(world, pass, e);
  else world.add(e, MoveGoal, { cell: target });
}
