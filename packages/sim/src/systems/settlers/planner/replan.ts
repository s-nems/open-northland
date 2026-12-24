import type { ContentSet } from '@open-northland/data';
import {
  Age,
  AnimalForm,
  Carrying,
  Chat,
  CurrentAtomic,
  chatAtomicRunning,
  Engagement,
  FamilyDuty,
  FarmTask,
  Fleeing,
  ForageClaim,
  Frightened,
  Garrison,
  HuntFocus,
  IdleStand,
  inPastimeChat,
  JobAssignment,
  MoveGoal,
  NeedOrder,
  ownerOf,
  PathFollow,
  PathRequest,
  PickupClaim,
  PlayerOrder,
  Position,
  Residence,
  Resting,
  removeCurrentAtomic,
  Settler,
  SettlerNeeds,
  Sheltering,
  Stranded,
  SupplyRun,
  UnreachableGoals,
  UnreachableTargets,
  Wedding,
  WorkFlag,
  YardDeliveryRoute,
} from '../../../components/index.js';
import { TICKS_PER_SECOND } from '../../../core/loop.js';
import type { Component, Entity, World } from '../../../ecs/world.js';
import { nodeHxOfPosition, nodeHyOfPosition } from '../../../nav/halfcell.js';
import type { NodeId } from '../../../nav/terrain/index.js';
import type { BattleFront } from '../../conflict/battle-alert.js';
import { mannedPostsOf } from '../../conflict/manned-posts.js';
import { pruneUnreachableTargets } from '../../conflict/unreachable-targets.js';
import type { SystemContext } from '../../context.js';
import type { ShelterSites } from '../../defence/index.js';
import { interactionNodeId } from '../../footprint/interaction.js';
import { NEED_DRIVE_THRESHOLD, stopToDrink } from '../../lifecycle/needs/index.js';
import { clearNavState, isTravelling, onNodeCentre } from '../../movement/nav-state.js';
import { heldJobOf, isMonster, sheltersOnAlarm, trySettlerIdentity } from '../../readviews/index.js';
import { navigationLimitFor } from '../../signposts/index.js';
import type { SupplyTally } from '../../stores/index.js';
import { ACTION_OWNER_MARKERS, anotherSystemOwns, divertsErrand } from '../action-owner.js';
import { atomicHoldsSettler } from '../atomics/busy.js';
import { topsUpAtHome } from '../drives/at-home.js';
import { coinDrillGoesOnInside } from '../drives/coin-drill-coins.js';
import { reconcileYardRoute, yardRouteSettled } from '../drives/economy/index.js';
import { type FarmClaims, releaseFarmTask } from '../drives/farming/index.js';
import { answerNeedInPlace, mayAnswerNeedInPlace } from '../drives/needs.js';
import { planShelter } from '../drives/shelter.js';
import { heldIndoors, stepOut } from '../indoors.js';
import { markLostWay } from '../lost-way.js';
import { releaseBushClaim } from '../targets/index.js';
import { noteUnreachableGoal, pruneUnreachableGoals } from '../unreachable-goals.js';
import { waitsHoldOnBeat, waitsIdle } from './idle-replan.js';

/** How long a stranded walker parks before shedding its failed route and re-planning: long enough that
 *  a permanently blocked target costs one path query per episode, short enough that a transient
 *  blockage heals within seconds. Approximation, the original's retry cadence is not readable. */
const STRANDED_RETRY_TICKS = 4 * TICKS_PER_SECOND;

/** Whether a drive that runs its own failed-route protocol owns `e`'s walk, since it reads and clears
 *  the `failed` flag itself and the planner's stranded recovery must not eat that signal. Narrower than
 *  {@link anotherSystemOwns}: a guard's post and family duty hold a settler off the economy without
 *  owning a route's failure signal. */
function ownsFailedRoute(world: World, e: Entity): boolean {
  return (
    world.has(e, PlayerOrder) ||
    world.has(e, Engagement) ||
    world.has(e, Fleeing) ||
    world.has(e, Frightened) ||
    world.has(e, Wedding) ||
    world.has(e, Chat)
  );
}

/**
 * Whether combat owns `e`'s feet, so a pressing need may only be answered where it stands. A self-committed
 * hunter is excluded: its chase is an economy errand, and gating it off the food ladder would starve a
 * working settler. The opposite call is made for flight, where `conflict/flee.ts` lets a collapsing need
 * stop a fleeing settler even in danger; a fighting unit holds until hunger takes it out between blows
 * (`conflict/hunger-break.ts`).
 */
export function combatOwnsFeet(world: World, e: Entity): boolean {
  return world.has(e, Engagement) && !world.has(e, HuntFocus);
}

/**
 * Answer a combatant's pressing need mid-route, which the drive ladder cannot do because it never runs for a
 * travelling settler. A meal or mead stops the walk, since nothing else here pauses a path follower;
 * waiting for the end of a leg keeps the eater on the lattice. A draught drunk on the spot needs no stop.
 * A failed route is left alone so the chase still reads its flag.
 */
function feedOnTheMarch(
  world: World,
  ctx: SystemContext,
  front: BattleFront,
  e: Entity,
  routeFailed: boolean,
): void {
  if (routeFailed || !combatOwnsFeet(world, e) || !onNodeCentre(world, e)) return;
  if (!mayAnswerNeedInPlace(world, ctx.tick, e)) return;
  const settler = trySettlerIdentity(world, ctx.content, e);
  if (settler === undefined || !answerNeedInPlace(world, ctx, front, e, settler)) return;
  clearNavState(world, e);
}

/**
 * Whether travelling or fleeing `e` of a trade that takes cover claims a door of its owner's buildings on
 * alarm, which only a player order, an existing shelter or buildings with no place left keep it from.
 */
function seeksShelterEnRoute(
  world: World,
  ctx: SystemContext,
  e: Entity,
  shelters: ShelterSites,
  front: BattleFront,
): boolean {
  // The owner's room first: it refuses nearly every walker, and it implies the owner has shelters.
  if (ctx.terrain === undefined || world.has(e, Sheltering) || !shelterHasRoom(shelters, ownerOf(world, e))) {
    return false;
  }
  const settler = trySettlerIdentity(world, ctx.content, e);
  if (
    settler === undefined ||
    !takesCoverFrom(world, ctx.content, e, shelters) ||
    world.has(e, PlayerOrder) ||
    !(isTravelling(world, e) || world.has(e, Fleeing))
  ) {
    return false;
  }
  const p = world.get(e, Position);
  const hx = nodeHxOfPosition(p.x, p.y);
  const hy = nodeHyOfPosition(p.x, p.y);
  return planShelter(
    world,
    ctx,
    ctx.terrain,
    e,
    settler,
    ctx.terrain.nodeAtClamped(hx, hy),
    hx,
    hy,
    navigationLimitFor(world, ctx.content, ctx.terrain, e),
    shelters,
    front,
  );
}

/** The stores {@link idleRelease} reads of the settler: their membership, and the values below. A yard
 *  route also reads its flag's `DeliveryFlag`, which the sweep watches on the flag. */
export const RELEASE_IDLE_MEMBERSHIP: readonly Component<unknown>[] = [
  AnimalForm,
  YardDeliveryRoute,
  Carrying,
  WorkFlag,
  UnreachableGoals,
  UnreachableTargets,
  Garrison,
  IdleStand,
  CurrentAtomic,
  Chat,
  MoveGoal,
  PathRequest,
  PathFollow,
  SupplyRun,
  PickupClaim,
  ForageClaim,
  FarmTask,
  Resting,
  JobAssignment,
  Sheltering,
  // Engagement, Wedding and FamilyDuty among them.
  ...ACTION_OWNER_MARKERS,
];
export const RELEASE_IDLE_VALUES: readonly Component<unknown>[] = [
  CurrentAtomic,
  Chat,
  PathRequest,
  Settler,
  YardDeliveryRoute,
  Carrying,
  WorkFlag,
];
/** What {@link idleRelease} reads of a settler holding an {@link Engagement} alone: its need order, and its
 *  bars, which the needs pass writes on the tick one rises onto a band, the drive level among them. */
export const RELEASE_MARCH_MEMBERSHIP: readonly Component<unknown>[] = [NeedOrder];
export const RELEASE_MARCH_VALUES: readonly Component<unknown>[] = [SettlerNeeds];

/**
 * Why the sweep's visit of a settler changes nothing: an atomic holds it or it walks a quiet route, so
 * {@link releaseStaleIntent} passes it by; it has no trade and nothing that call sheds, so no ladder
 * runs after it; or it stands idle off its re-plan beat, where the idle gate skips a release that sheds
 * nothing or the whole visit of a wait inside a building.
 */
export type IdleRelease = 'held' | 'travelling' | 'jobless' | 'idle';

/**
 * How the sweep's visit of `e` changes nothing, or null when it may: an atomic holds it, or it walks
 * a live route that only a shelter of its owner on alarm diverts ({@link takesCoverFrom}), and it
 * carries nothing {@link releaseStaleIntent} reconciles on the way (a yard route still whole is
 * nothing) or the busy branch wakes, an errand
 * mattering only under an owner that walks it elsewhere ({@link divertsErrand}), a combatant only while a
 * need of its presses at `tick` ({@link feedOnTheMarch}); or it has no trade and nothing to shed,
 * which an alarm never draws; or it stands idle carrying nothing that call sheds, or waits inside a
 * building ({@link waitsInside}, {@link waitsOutDutyIndoors}); or it is a growing settler with nothing to
 * shed, whose ladder only strolls on its idle beat. Keep in step with that call's early-outs.
 */
export function idleRelease(world: World, e: Entity, tick: number): IdleRelease | null {
  if (!yardRouteSettled(world, e) || world.has(e, UnreachableGoals) || world.has(e, UnreachableTargets)) {
    return null;
  }
  if (world.has(e, IdleStand)) {
    return shedsNothing(world, e) || waitsInside(world, e) || waitsOutDutyIndoors(world, e) ? 'idle' : null;
  }
  if (world.has(e, Garrison)) return null;
  if (atomicHoldsSettler(world, e)) return 'held';
  // A monster holds no job either, but its species plays it one, whose ladder the planner runs.
  if (world.get(e, Settler).jobType === null && !isMonster(world, e) && shedsNothing(world, e))
    return 'jobless';
  // A shelter it holds and has yet to enter is walked into on every visit.
  if (world.has(e, Age) && !world.has(e, Sheltering) && shedsNothing(world, e)) return 'idle';
  const quiet =
    isTravelling(world, e) &&
    !(hasErrand(world, e) && divertsErrand(world, e)) &&
    !(world.has(e, Engagement) && mayAnswerNeedInPlace(world, tick, e)) &&
    world.tryGet(e, PathRequest)?.failed !== true;
  return quiet ? 'travelling' : null;
}

/** Whether the settler holds a supply run, a pickup claim or a bush claim, the errands a re-plan releases. */
function hasErrand(world: World, e: Entity): boolean {
  return world.has(e, SupplyRun) || world.has(e, PickupClaim) || world.has(e, ForageClaim);
}

/** Whether {@link releaseStaleIntent} returns true for `e` without a write: nothing holds or walks it,
 *  no errand or farm claim to release, not indoors or on a post, and no clip but a pastime chat's, which
 *  it keeps. A flight only matters to an alarm, and the sweep visits every idler an alarm may draw every
 *  tick. */
function shedsNothing(world: World, e: Entity): boolean {
  return (
    !world.has(e, Garrison) &&
    !isTravelling(world, e) &&
    !hasErrand(world, e) &&
    !world.has(e, FarmTask) &&
    !world.has(e, Resting) &&
    (!world.has(e, CurrentAtomic) || (inPastimeChat(world, e) && chatAtomicRunning(world, e)))
  );
}

/**
 * Whether idle `e` waits inside the building that holds it: seated at its craft or waiting there for an
 * input on its way, manning its tower, or under cover. Its visit off its beat runs nothing, since
 * {@link releaseStaleIntent} would shed the wait the ladder re-derives; a batch change or the end of the
 * cover wakes it, and losing the building's hold makes it re-plan at once.
 */
export function waitsInside(world: World, e: Entity): boolean {
  const at = world.tryGet(e, Resting)?.at;
  const holder = world.tryGet(e, Sheltering)?.shelter ?? world.tryGet(e, JobAssignment)?.workplace;
  if (
    at === undefined ||
    at !== holder ||
    isTravelling(world, e) ||
    hasErrand(world, e) ||
    world.has(e, FarmTask) ||
    world.has(e, Engagement) ||
    world.has(e, Chat) ||
    world.has(e, FamilyDuty)
  ) {
    return false;
  }
  const atomic = world.tryGet(e, CurrentAtomic);
  return atomic === undefined || (atomic.effect.kind === 'produce' && !world.has(e, Wedding));
}

/**
 * Whether idle `e` waits a family duty out indoors on its seat's beat ({@link waitsHoldOnBeat}) with
 * nothing {@link releaseStaleIntent} would shed: the duty keeps it inside, and a visit off its beat runs
 * only the shelter rung. One that holds a shelter stays acting, since the alarm scan passes shelter
 * holders by.
 */
function waitsOutDutyIndoors(world: World, e: Entity): boolean {
  return (
    world.has(e, FamilyDuty) &&
    world.has(e, Resting) &&
    !world.has(e, Garrison) &&
    !world.has(e, Sheltering) &&
    !world.has(e, CurrentAtomic) &&
    !isTravelling(world, e) &&
    !hasErrand(world, e) &&
    !world.has(e, FarmTask) &&
    waitsHoldOnBeat(world, e)
  );
}

/** Whether `e` keeps its wait through this pass: {@link waitsInside} off its beat, and no alarm of its
 *  owner may draw it, which runs its whole ladder. `shelterRoom` is the pass's {@link ownersWithShelterRoom}. */
export function standsThroughPass(
  world: World,
  ctx: SystemContext,
  shelters: ShelterSites,
  shelterRoom: ReadonlySet<number>,
  e: Entity,
): boolean {
  return waitsIdle(world, ctx.tick, e) && keepsWaitInside(world, ctx, shelters, shelterRoom, e);
}

/** {@link standsThroughPass} for `e` already known to wait idle off its beat. */
export function keepsWaitInside(
  world: World,
  ctx: SystemContext,
  shelters: ShelterSites,
  shelterRoom: ReadonlySet<number>,
  e: Entity,
): boolean {
  if (!waitsInside(world, e)) return false;
  if (shelters.size === 0 || world.has(e, Sheltering)) return true;
  const owner = ownerOf(world, e);
  return owner === undefined || !shelterRoom.has(owner) || !takesCoverFrom(world, ctx.content, e, shelters);
}

const NO_OWNERS: ReadonlySet<number> = new Set();

/**
 * The owners whose shelters on alarm have a place left, read when a pass begins. An idler waiting inside a
 * building is drawn from its wait only by an alarm of such an owner: with every shelter full when the pass
 * began it keeps its beat. Read once, so a crewmate planned earlier in the pass and the sweep agree on who
 * is visited even after the last place went.
 */
export function ownersWithShelterRoom(shelters: ShelterSites): ReadonlySet<number> {
  if (shelters.size === 0) return NO_OWNERS;
  const owners = new Set<number>();
  for (const owner of shelters.keys()) if (shelterHasRoom(shelters, owner)) owners.add(owner);
  return owners;
}

/** Whether one of `owner`'s buildings on alarm has a place left this pass. A pass only hands places out,
 *  so once this fails it fails for the rest of the pass. */
export function shelterHasRoom(shelters: ShelterSites, owner: number | undefined): boolean {
  const sites = owner === undefined ? undefined : shelters.get(owner);
  if (sites === undefined) return false;
  for (const site of sites) if (site.free > 0) return true;
  return false;
}

/** Whether one of `e`'s owner's buildings on alarm may draw it off its route or its idle wait: the owner
 *  has one, and `e` is of a trade that runs for cover, a monster by the job its species is played as. */
export function takesCoverFrom(
  world: World,
  content: ContentSet,
  e: Entity,
  shelters: ShelterSites,
): boolean {
  const owner = ownerOf(world, e);
  if (owner === undefined || !shelters.has(owner)) return false;
  const jobType = heldJobOf(world, content, e);
  return jobType !== null && sheltersOnAlarm(content, jobType);
}

/**
 * Reconcile `e`'s leftover intent and report whether the drive ladder should run for it this tick.
 *
 * Returns false while the settler is spoken for: an atomic is running, it walks a live route, or it
 * parks a failed one. A failed route is not travel and nothing on the nav side retries it, so a settler
 * left in that state would stand forever.
 *
 * Returns true once the settler is genuinely re-planning, having released what the previous intent held.
 * A drive that still wants one of those holds re-stamps it within the same tick, so the render never sees
 * a gap, and releasing the farm claim keeps a settler from blocking itself out of the field it walked to.
 */
export function releaseStaleIntent(
  world: World,
  ctx: SystemContext,
  e: Entity,
  farmClaims: FarmClaims,
  supply: SupplyTally,
  shelters: ShelterSites,
  front: BattleFront,
): boolean {
  reconcileYardRoute(world, e);
  pruneUnreachableGoals(world, ctx, e);
  pruneUnreachableTargets(world, ctx, e);
  // A garrison that no longer mans its tower gives the post up above the busy and travel early-outs:
  // the marker hides it from the render, so waiting for it to fall idle would march an invisible
  // settler across the map. Read off the held posts: a garrison is visited every tick.
  if (world.has(e, Garrison) && mannedPostsOf(world, ctx.content).mannedPost(ctx, e) === null) {
    stepOut(world, e);
  }
  if (atomicHoldsSettler(world, e)) return false;
  const seekShelter = shelters.size > 0 && seeksShelterEnRoute(world, ctx, e, shelters, front);
  // An alarm outranks an autonomous economy route. Let the shelter rung select a real door this pass;
  // only a successful claim may displace flight. The old PathFollow remains for a continuous mid-leg
  // splice, but an old request cannot block the new goal.
  if (seekShelter) {
    world.remove(e, Fleeing);
    world.remove(e, PathRequest);
    if (world.tryGet(e, Resting)?.at === world.get(e, Sheltering).shelter) clearNavState(world, e);
  }
  // A non-atomic owner has diverted this settler from its errand. Release its promises before a combat,
  // flight or player-order route hits the travel early-out below. Nothing below stamps an errand, so one
  // without any has none to release at the end either.
  const errand = hasErrand(world, e);
  if (errand && divertsErrand(world, e)) releaseErrands(world, supply, e);
  // Fresh read - reconcileYardRoute may have cleared the request.
  const request = world.tryGet(e, PathRequest);
  if (request?.failed === true && !ownsFailedRoute(world, e)) {
    const stranded = world.tryGet(e, Stranded);
    if (stranded === undefined) {
      world.add(e, Stranded, { retryAt: ctx.tick + STRANDED_RETRY_TICKS });
      return false;
    }
    if (ctx.tick < stranded.retryAt) return false;
    // Remember what failed before shedding the route: the re-plan runs the same deterministic
    // nearest-first pick, so without the memo it re-chooses this very goal and loops forever.
    // Wildlife rides this same recovery, and a retry of a goal already given up is not news, so only
    // the first refusal of a goal marks the settler lost.
    const fresh = noteUnreachableGoal(world, ctx, e, request.goal);
    if (fresh && !calledHomeTo(world, ctx, e, request.goal)) markLostWay(world, ctx, e, request.goal);
    clearNavState(world, e); // sheds Stranded with the route - fall through and re-plan this tick
  } else if (isTravelling(world, e) && !seekShelter) {
    feedOnTheMarch(world, ctx, front, e, request?.failed === true);
    return false;
  }
  releaseFarmTask(world, e, farmClaims);
  // These holds keep their Resting through a re-plan because other systems own those exits: shedding a
  // sheltering settler's marker would pop it out of cover and back in every tick the alarm stands. A
  // settler mid-way through its at-home top-up keeps it too, so the chain runs its rounds indoors, as does
  // a coin driller between two repetitions, and a garrison still on its tower keeps it because anything
  // else already gave the post up above. One outdoors has nothing to step out of, and a garrison counts as
  // held.
  if (
    world.has(e, Resting) &&
    !heldIndoors(world, e) &&
    !topsUpAtHome(world, ctx, supply, e) &&
    !coinDrillGoesOnInside(world, ctx, e)
  ) {
    // Mead is drunk inside, out of sight, rather than in the doorway the settler would step out to.
    if (stopToDrink(world, ctx, front, e, NEED_DRIVE_THRESHOLD)) return false;
    stepOut(world, e);
  }
  // The guard above returned for anything the atomic holds, so what is left is safe to shed: the producer
  // drive below re-derives a craft clip from its workplace's own batch clock in this same pass, and a
  // pastime chat's clip is shed with the chat once a drive takes the settler.
  if (!inPastimeChat(world, e)) removeCurrentAtomic(world, e);
  // Releasing through the tally keeps its counts in lockstep with the store.
  if (errand) releaseErrands(world, supply, e);
  return true;
}

/** Whether `goal` is the door a child order calls `e` home to: the order names that closed way itself. */
function calledHomeTo(world: World, ctx: SystemContext, e: Entity, goal: NodeId): boolean {
  const home = world.has(e, FamilyDuty) ? world.tryGet(e, Residence)?.home : undefined;
  if (home === undefined || ctx.terrain === undefined) return false;
  return interactionNodeId(world, ctx, ctx.terrain, home) === goal;
}

function releaseErrands(world: World, supply: SupplyTally, e: Entity): void {
  supply.releaseErrands(e);
  releaseBushClaim(world, e);
}
