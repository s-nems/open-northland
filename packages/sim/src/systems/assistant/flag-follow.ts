import { footprintCellDx } from '@open-northland/data';
import {
  AssistantMovesFlags,
  assistantMovesFlags,
  CurrentAtomic,
  HarvestFocus,
  HaulFlag,
  JobAssignment,
  ownerOf,
  Position,
  ReplantMisses,
  Resource,
  type ResourceFootprintCells,
  Settler,
  WorkFlag,
} from '../../components/index.js';
import { type Fixed, fx } from '../../core/fixed.js';
import { TICKS_PER_SECOND } from '../../core/loop.js';
import type { Entity, World } from '../../ecs/world.js';
import {
  type HalfCellNode,
  nodeHxOfPosition,
  nodeHyOfPosition,
  nodeManhattan,
  positionOfNode,
} from '../../nav/halfcell.js';
import type { NodeId, TerrainGraph } from '../../nav/terrain/index.js';
import { anchorNodeOf } from '../ai-shared/node-geometry.js';
import { ownedBuildings } from '../ai-shared/seat-roster.js';
import {
  bothGates,
  type GathererReach,
  gathererReach,
  limitResourceGate,
  nearestLiveResourceOfGoods,
  reachableResourceGate,
  reachableResourceTest,
  type WorkableTest,
  workableResourceTest,
} from '../computer-player/live-resources.js';
import { walkLowerBound } from '../computer-player/walk-distance.js';
import {
  claimFlagNode,
  type FlagBand,
  type FlagGround,
  flagGround,
  replantSpot,
  type TakenFlagNodes,
} from '../computer-player/workforce/flag-spots.js';
import type { System, SystemContext } from '../context.js';
import { jobGatherGoods, openGatherGoods } from '../economy/gather-goods.js';
import { jobCanHarvest, liveFlagOf, relocateWorkFlag } from '../economy/work-flag.js';
import { tryFootprintCellsOf } from '../footprint/resource-footprint-cells.js';
import { needSubjectOf, settlerMeetsNeed } from '../progression/index.js';
import { isHunterJob } from '../readviews/index.js';
import { anotherSystemOwns } from '../settlers/action-owner.js';
import { wakeIdle } from '../settlers/planner/idle-replan.js';
import { interactionCell } from '../settlers/targets/index.js';
import { type NavigationLimit, navigationLimitFor } from '../signposts/index.js';
import { anyResourceNear } from '../spatial/resources.js';
import { workplaceStocksGood, workplaceStoredGoods } from '../stores/index.js';

/**
 * The assistant's flag follow: with its owner's {@link AssistantMovesFlags} switch on, a flag gatherer's
 * flag, his own or the one his post took, is kept within {@link FOLLOW_FLAG_BAND} of a workable resource
 * of his goods. The moved flag stands on the side toward the owner's building nearest the old flag on foot, so the
 * yard lies between the work and the settlement. A computer seat keeps the switch on and adds its own pull
 * back toward its workshops. Source basis: authored, the switch is this project's addition; the band is
 * the owner's ruling.
 */

/** How far from his resource the follow keeps a gatherer's flag: 3-5 tiles, 6-10 half-cell nodes (owner's
 *  ruling), and any legal node within 5 tiles when that band is blocked. */
export const FOLLOW_FLAG_BAND: FlagBand = { min: 6, max: 10, fallbackMax: 10 };

/** How often one gatherer's flag is checked, in ticks (authored): a patch runs dry over minutes, not ticks.
 *  The flag gatherers are checked in ascending-id slices, one slice a tick, so no tick pays for them all. */
export const FLAG_FOLLOW_CHECK_PERIOD_TICKS = 4 * TICKS_PER_SECOND;

/** Every how many of his checks a gatherer searches for a new flag spot again after one found nothing, and
 *  one whose patch still feeds him may move his flag closer (authored): each search floods for flag spots.
 *  20 s at the base clock. */
export const REPLANT_RETRY_EVERY_CHECKS = 5;

/** After this many searches from one flag in a row found nothing, a worked-out gatherer searches again
 *  only every {@link HOPELESS_REPLANT_RETRY_EVERY_CHECKS} of his checks (authored): a post that keeps
 *  missing rarely gains a patch within seconds, and each miss paid the full search. 60 s at the base
 *  clock, a multiple of the first retry phase. */
export const REPLANT_MISSES_BEFORE_SLOW_RETRY = 3;
export const HOPELESS_REPLANT_RETRY_EVERY_CHECKS = 15;

export const flagFollowSystem: System = (world, ctx) => {
  const terrain = ctx.terrain;
  if (terrain === undefined) return; // mapless: no cells to plant a flag on
  if (world.lowestEntityWith(AssistantMovesFlags) === null) return; // nobody has the switch on
  const holders = world.canonicalQuery(WorkFlag);
  // Posted carriers hold one too; the harvest gate in `followFlag` passes them over.
  const posted = world.canonicalQuery(HaulFlag);
  const slice = ctx.tick % FLAG_FOLLOW_CHECK_PERIOD_TICKS;
  if (slice >= holders.length && slice >= posted.length) return;
  const round = Math.floor(ctx.tick / FLAG_FOLLOW_CHECK_PERIOD_TICKS);
  const switchedOn = new Map<number, boolean>();
  let search: FollowSearch | null = null;
  const check = (e: Entity | undefined): void => {
    const owner = e === undefined ? undefined : ownerOf(world, e);
    if (e === undefined || owner === undefined) return;
    let on = switchedOn.get(owner);
    if (on === undefined) {
      on = assistantMovesFlags(world, owner);
      switchedOn.set(owner, on);
    }
    if (!on) return;
    search ??= followSearch(world, ctx, terrain);
    followFlag(world, ctx, terrain, e, round, search);
  };
  // Ascending ids, own flags before post flags: a re-plant claims its spot against the later ones of the
  // same slice.
  for (let i = slice; i < holders.length; i += FLAG_FOLLOW_CHECK_PERIOD_TICKS) check(holders[i]);
  for (let i = slice; i < posted.length; i += FLAG_FOLLOW_CHECK_PERIOD_TICKS) check(posted[i]);
};

/** One slice's shared search state: the reach and workable tests and the spots already handed out. */
interface FollowSearch {
  readonly reach: GathererReach;
  readonly workable: WorkableTest;
  readonly taken: TakenFlagNodes;
}

function followSearch(world: World, ctx: SystemContext, terrain: TerrainGraph): FollowSearch {
  return {
    reach: gathererReach(world, ctx, terrain),
    workable: workableResourceTest(world, ctx, terrain),
    taken: new Set(),
  };
}

/**
 * Check one gatherer's flag and move it after the resources once the nearest stands past the band or his
 * circle is worked out. A worked-out flag goes to the resource nearest the owner's building the shortest
 * walk from the old flag, so the work stays toward the settlement; one still fed moves only toward the
 * resource nearest it, and only on his retry phase, since he has work meanwhile. Either way a resource
 * whose walk runs a long detour round water or a ridge is passed over. A hunter keeps his hunting ground and a
 * fisher his yard: neither works a standing resource.
 */
function followFlag(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  e: Entity,
  round: number,
  search: FollowSearch,
): void {
  const jobType = world.get(e, Settler).jobType;
  if (jobType === null || !jobCanHarvest(ctx, jobType) || isHunterJob(ctx.content, jobType)) return;
  // Mid-action his patch reads as working, and a walk another system owns (an order, a flight, a wedding)
  // must not lose its route to a moved flag.
  if (world.has(e, CurrentAtomic) || anotherSystemOwns(world, e)) return;
  const flag = liveFlagOf(world, e);
  const flagNode = flag === undefined ? null : anchorNodeOf(world, flag.flag);
  if (flag === undefined || flagNode === null) return;
  const goods = followedGoods(world, ctx, e, jobType);
  if (goods.length === 0) return; // his counters stop every good he may dig: an idle patch is the player's call
  const { reach, taken } = search;
  const limit = navigationLimitFor(world, ctx.content, terrain, e);
  const flagCell = terrain.nodeAtClamped(flagNode.hx, flagNode.hy);
  const reachable = reachableResourceTest(world, ctx, terrain, flagNode, search.workable);
  const workable: WorkableTest =
    limit === null
      ? reachable
      : (r) =>
          mayWorkInside(world, limit, r) &&
          reachable(r) &&
          limit.allowsNode(interactionCell(world, ctx, terrain, r, flagCell));
  const witness = reach.patchWitness(e, flagNode, flag.radius, (g) => goods.includes(g));
  const fed = witness !== null;
  if (fed) {
    // The witness is a cache hint, so it may only save the band query, never change its answer: it counts
    // only when it passes that query's own test.
    if (
      inBand(world, witness, goods, flagNode, workable) ||
      resourceInBand(world, goods, flagNode, workable)
    ) {
      forgetReplantMisses(world, e);
      return;
    }
    if ((round + e) % REPLANT_RETRY_EVERY_CHECKS !== 0) return;
  } else if (!replantDue(world, e, flagNode, round)) return;
  const ground = flagGround(world, ctx, terrain, limit);
  const origin = settlementSide(world, ctx, terrain, ground, e, flagNode);
  const from = fed ? flagNode : origin;
  const fromNode = terrain.nodeAtClamped(from.hx, from.hy);
  // `workable`'s anchor gate: on islands or inside a signpost network most of the map's resources fail
  // it on their node alone, before anything of theirs is read.
  const gate = bothGates(
    limitResourceGate(ctx, terrain, limit),
    reachableResourceGate(ctx, terrain, flagNode),
  );
  // The walk test last: it floods.
  const nearest = (untried: WorkableTest): Entity | null =>
    nearestLiveResourceOfGoods(
      world,
      goods,
      from,
      (r) =>
        workable(r) &&
        untried(r) &&
        shortWalk(terrain, ground, from, interactionCell(world, ctx, terrain, r, fromNode)),
      gate,
    );
  const replant = replantSpot(world, ground, e, flag.radius, nearest, origin, reach, taken, FOLLOW_FLAG_BAND);
  if (replant === 'dry' || replant === null) {
    // A fed gatherer's miss says nothing about his post: only a worked-out one counts toward retiring it.
    if (!fed) replantMissed(world, e, flagNode);
    return;
  }
  const { spot } = replant;
  forgetReplantMisses(world, e);
  claimFlagNode(taken, spot);
  // As a moved flag does: the node being approached may lie outside the new circle.
  if (world.has(e, HarvestFocus)) world.remove(e, HarvestFocus);
  relocateWorkFlag(world, flag.flag, positionOfNode(spot.hx, spot.hy), e);
  wakeIdle(world, e); // a worked-out gatherer idles: he plans from the new flag this tick
}

/**
 * Whether `limit` may allow the cell resource `r` is worked from, read before that cell is resolved: the
 * cell is one of the footprint's work cells, a neighbour of the anchor, or the anchor itself, so a limit
 * that admits nothing within that reach of the anchor rules the resource out. A search over a confined
 * holder's whole map of trees then skips the stance picks of every tree outside his network.
 */
function mayWorkInside(world: World, limit: NavigationLimit, r: Entity): boolean {
  const footprint = tryFootprintCellsOf(world, r);
  const p = world.tryGet(r, Position);
  if (limit.mayAllowNear === undefined || footprint === undefined || p === undefined) return true;
  const ax = nodeHxOfPosition(p.x, p.y);
  const ay = nodeHyOfPosition(p.x, p.y);
  return limit.mayAllowNear(ax, ay, workReachOf(footprint, ay));
}

/** A work cell's farthest fallback from its anchor, in Manhattan nodes: a lattice neighbour, two off
 *  when it slants a column. */
const NEIGHBOUR_REACH = 2;

/** Per shared footprint, its work reach on an even and an odd anchor row: a work cell's x offset
 *  shifts with the anchor row's parity, nothing else about the anchor. */
const workReaches = new WeakMap<ResourceFootprintCells, readonly [number, number]>();

/** The farthest of `footprint`'s work cells and the lattice neighbours from an anchor on row `ay`. Exported for
 *  its row-parity test, which no public path isolates: the reach only pre-filters a limit's search. */
export function workReachOf(footprint: ResourceFootprintCells, ay: number): number {
  let reaches = workReaches.get(footprint);
  if (reaches === undefined) {
    reaches = [workReachOnRow(footprint, EVEN_ROW), workReachOnRow(footprint, ODD_ROW)];
    workReaches.set(footprint, reaches);
  }
  return (ay & 1) === 0 ? reaches[0] : reaches[1];
}

const EVEN_ROW = 0;
const ODD_ROW = 1;

function workReachOnRow(footprint: ResourceFootprintCells, ay: number): number {
  let reach = NEIGHBOUR_REACH;
  for (const cell of footprint.work) {
    reach = Math.max(reach, Math.abs(footprintCellDx(ay, cell)) + Math.abs(cell.dy));
  }
  return reach;
}

/** Whether a live resource of `goods` that `workable` accepts stands within the band of `flagNode`: one
 *  bounded box query, so a gatherer whose flag already stands by his work pays no wider search. */
function resourceInBand(
  world: World,
  goods: readonly number[],
  flagNode: HalfCellNode,
  workable: WorkableTest,
): boolean {
  return anyResourceNear(world, flagNode.hx, flagNode.hy, FOLLOW_FLAG_BAND.max, (r) =>
    inBand(world, r, goods, flagNode, workable),
  );
}

/** Whether `r` is a live resource of `goods` within the band of `flagNode` that `workable` accepts. */
function inBand(
  world: World,
  r: Entity,
  goods: readonly number[],
  flagNode: HalfCellNode,
  workable: WorkableTest,
): boolean {
  const res = world.get(r, Resource);
  if (res.remaining <= 0 || !goods.includes(res.goodType)) return false;
  const at = anchorNodeOf(world, r);
  return at !== null && nodeManhattan(at, flagNode) <= FOLLOW_FLAG_BAND.max && workable(r);
}

/** How much longer than the open ground's walk a re-plant's walk to its resource may be, and the flat
 *  allowance on top in tiles (authored): a deposit across a river or round a ridge whose walk runs half the
 *  map is no neighbour of the flag, however near it stands as the crow flies. */
const DETOUR_FACTOR = 2;
const DETOUR_SLACK = fx.fromInt(8);

/** Whether the walk from `from` to `cell` stays within the detour allowance over the open-ground walk. */
function shortWalk(terrain: TerrainGraph, ground: FlagGround, from: HalfCellNode, cell: NodeId): boolean {
  const open = walkLowerBound(from.hx, from.hy, terrain.xOf(cell), terrain.yOf(cell));
  return ground.walksWithin(from, cell, fx.add(fx.mulInt(open, DETOUR_FACTOR), DETOUR_SLACK));
}

/** The anchor of the owner's building the shortest walk from `flagNode` to its door, HQ, store or any
 *  other, which the new flag faces so the carriers' walk to it stays short. When the walk reaches none (a
 *  flag sealed in a pocket, a settlement past the walk budget), the building on the flag's own land
 *  nearest as the crow flies; the old flag when that land holds none, so a building across water never
 *  turns the flag away from its ground. Ties to the lower id. */
function settlementSide(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  ground: FlagGround,
  e: Entity,
  flagNode: HalfCellNode,
): HalfCellNode {
  const owner = ownerOf(world, e);
  if (owner === undefined) return flagNode;
  const flagCell = terrain.nodeAtClamped(flagNode.hx, flagNode.hy);
  const component = terrain.componentOf(flagCell);
  const doors: SettlementDoor[] = [];
  let nearest = flagNode;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const b of ownedBuildings(world, owner)) {
    const at = anchorNodeOf(world, b);
    if (at === null) continue;
    const door = interactionCell(world, ctx, terrain, b, flagCell);
    if (terrain.componentOf(door) !== component) continue;
    const distance = nodeManhattan(at, flagNode);
    if (distance < nearestDistance) {
      nearest = at;
      nearestDistance = distance;
    }
    const open = walkLowerBound(flagNode.hx, flagNode.hy, terrain.xOf(door), terrain.yOf(door));
    doors.push({ building: b, at, door, open });
  }
  // Cheapest open ground first: the walk never undercuts it, so once it reaches the best walk found no
  // later door can win, and the flood stops at the winner's door instead of the farthest one asked.
  doors.sort((a, b) => a.open - b.open || a.building - b.building);
  let walked: SettlementDoor | null = null;
  let walkedCost = Number.POSITIVE_INFINITY;
  for (const door of doors) {
    if (door.open > walkedCost) break;
    // An open walk equal to the best can only tie it, which the lower id wins.
    if (walked !== null && door.open === walkedCost && door.building > walked.building) continue;
    const cost = ground.walkFrom(flagNode, door.at, 0).costTo(door.door);
    if (cost === undefined || cost > walkedCost) continue;
    if (walked !== null && cost === walkedCost && door.building > walked.building) continue;
    walked = door;
    walkedCost = cost;
  }
  return walked?.at ?? nearest;
}

/** One building {@link settlementSide} weighs: its anchor, its door seen from the flag, and the open-ground
 *  walk there, which no walk undercuts. */
interface SettlementDoor {
  readonly building: Entity;
  readonly at: HalfCellNode;
  readonly door: NodeId;
  readonly open: Fixed;
}

/** The goods his flag follows: those his counters leave open, his post stocks and his experience lets him
 *  dig, so the re-plant's few attempts never go to a deposit he would turn down. */
function followedGoods(world: World, ctx: SystemContext, e: Entity, jobType: number): number[] {
  const open = openGatherGoods(world, ctx, e, jobType);
  const workplace = world.tryGet(e, JobAssignment)?.workplace;
  const stored = workplace === undefined ? undefined : workplaceStoredGoods(world, ctx, workplace);
  const subject = needSubjectOf(world, e);
  return (open === undefined ? jobGatherGoods(ctx, jobType) : [...open]).filter(
    (g) =>
      (stored === undefined || workplaceStocksGood(ctx, stored, g)) &&
      settlerMeetsNeed(world, ctx, subject, 'good', g),
  );
}

/** Whether a worked-out gatherer searches for a re-plant on this check: at once when no search from his
 *  flag has missed yet, then on his phase of every {@link REPLANT_RETRY_EVERY_CHECKS}, and of every
 *  {@link HOPELESS_REPLANT_RETRY_EVERY_CHECKS} once {@link REPLANT_MISSES_BEFORE_SLOW_RETRY} have missed. */
function replantDue(world: World, e: Entity, flagNode: HalfCellNode, round: number): boolean {
  const misses = replantMissesAt(world, e, flagNode);
  if (misses === 0) return true;
  const every =
    misses < REPLANT_MISSES_BEFORE_SLOW_RETRY
      ? REPLANT_RETRY_EVERY_CHECKS
      : HOPELESS_REPLANT_RETRY_EVERY_CHECKS;
  return (round + e) % every === 0;
}

/** How many re-plant searches from `flagNode` in a row found nothing for `e`. */
export function replantMissesAt(world: World, e: Entity, flagNode: HalfCellNode): number {
  const record = world.tryGet(e, ReplantMisses);
  return record !== undefined && record.hx === flagNode.hx && record.hy === flagNode.hy ? record.misses : 0;
}

function replantMissed(world: World, e: Entity, flagNode: HalfCellNode): void {
  const misses = replantMissesAt(world, e, flagNode) + 1;
  if (world.has(e, ReplantMisses)) {
    const live = world.mut(e, ReplantMisses);
    live.hx = flagNode.hx;
    live.hy = flagNode.hy;
    live.misses = misses;
  } else {
    world.add(e, ReplantMisses, { hx: flagNode.hx, hy: flagNode.hy, misses });
  }
}

export function forgetReplantMisses(world: World, e: Entity): void {
  if (world.has(e, ReplantMisses)) world.remove(e, ReplantMisses);
}
