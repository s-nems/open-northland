import type { ContentSet } from '@open-northland/data';
import {
  AiControl,
  aiControlEntity,
  Building,
  ComputerStrategy,
  type EconomicArchetype,
  type EconomicSide,
  JobAssignment,
  Settler,
  StalledPlacements,
} from '../../../../components/index.js';
import { contentIndex } from '../../../../core/content-index.js';
import type { Entity, World } from '../../../../ecs/world.js';
import type { HalfCellNode } from '../../../../nav/halfcell.js';
import { goodTypeByContentId } from '../../../ai-shared/content-lookup.js';
import { homeBuildings, homeSettlers } from '../../../ai-shared/home-roster.js';
import { anchorNodeOf } from '../../../ai-shared/node-geometry.js';
import { isBuilt } from '../../../ai-shared/seat-roster.js';
import type { SystemContext } from '../../../context.js';
import { heldGatherGood } from '../../../economy/gather-goods.js';
import { jobCanHarvestGood, liveWorkFlag } from '../../../economy/work-flag.js';
import { needSubjectOf, settlerMeetsNeed } from '../../../progression/index.js';
import { ownedRoadSites } from '../../../roads/site-index.js';
import { roadConstructionBill, roadPavingGood } from '../../../roads/sites.js';
import type { BuildOrder, LineStatuses } from '../../build-order/order/entries.js';
import { sitePace } from '../../build-order/order/limits.js';
import { seatHasSide } from '../../build-order/order/seat-order.js';
import { collectorGoodStocked, collectorGoodsWanted } from '../../build-order/steps/status.js';
import { type ComputerProfile, computerProfileOf } from '../../difficulty.js';
import {
  BUILDING_GOODS_FOLLOW_SITES_FROM_TICKS,
  BUILDING_GOODS_GROW_FROM_TICKS,
  type GamePhase,
  gamePhase,
  LATE_GAME_FROM_TICKS,
  MID_GAME_FROM_TICKS,
} from '../../game-phase.js';
import { MAX_PENDING_ROAD_SITES, ROADS_PAST_SETTLERS } from '../../road-build.js';
import type { SeatSupply } from '../supply.js';

/** The goods the gatherers collect from game start, by stable content id (authored). An id absent from
 *  the content set is skipped; the build order adds its `collector` entries' goods once reached. */
export const COLLECTED_GOOD_IDS: readonly string[] = ['mud', 'stone', 'wood'];

/** The goods the construction sites drain, by stable content id (authored): their shortage posts follow
 *  the sites from {@link BUILDING_GOODS_GROW_FROM_TICKS} on ({@link siteShortagePosts}). The opening's row
 *  is the standard one gatherer each, filled ahead of the builder reserve; what grows it by the
 *  {@link EXTRA_GATHERERS_BY_GOOD_ID} schedule is best-effort. */
export const COLLECTOR_TARGET_BY_GOOD_ID: Readonly<Record<string, number>> = {
  wood: 1,
  stone: 1,
};

/** One step of an extra-post schedule: `posts` more gatherers from `fromTick` on. */
export interface ExtraPostsStep {
  readonly fromTick: number;
  readonly posts: number;
}

/**
 * The posts a good gains by the game clock (authored), steps ascending, filled at the top-up rung once
 * the seat can spare the men. From the mid game every good whose standing resource takes ground a
 * building could use holds posts, wood most: a settlement that has spread out by then fells and digs
 * itself room for its late-game buildings. A seat that digs its room out holds its {@link DIGGING_BY_ARCHETYPE}
 * posts earlier. Clay and mushrooms block nothing and gain none.
 */
export const EXTRA_GATHERERS_BY_GOOD_ID: Readonly<Record<string, readonly ExtraPostsStep[]>> = {
  wood: [
    { fromTick: MID_GAME_FROM_TICKS, posts: 3 },
    { fromTick: LATE_GAME_FROM_TICKS, posts: 4 },
  ],
  stone: [
    { fromTick: MID_GAME_FROM_TICKS, posts: 2 },
    { fromTick: LATE_GAME_FROM_TICKS, posts: 3 },
  ],
  iron: [{ fromTick: MID_GAME_FROM_TICKS, posts: 1 }],
  gold: [{ fromTick: MID_GAME_FROM_TICKS, posts: 1 }],
};

/** The extra posts of the {@link CLEARING_GOOD_IDS} a seat that must dig out its room to build holds from
 *  `fromTick`, by stable content id. With `whateverStock` it keeps them, and its scheduled posts, however
 *  much of the good lies in store; otherwise they drop at the glut like the schedule's. */
export interface DiggingShare {
  readonly fromTick: number;
  readonly posts: Readonly<Record<string, number>>;
  readonly whateverStock: boolean;
}

/**
 * Each archetype's {@link DiggingShare} (owner ruling: the cramped seat, as on mroczny_las, puts its free
 * men on wood and stone from the start and piling wood up is fine there; the standard seat of medium room,
 * as on krwawa_rzeka, digs some from the growth clock, when the opening's first sites stand; a rich seat
 * has room and digs only by the schedule, since its extra wood piled up on magiczny_las). The cramped
 * share is the schedule's first step, the standard one smaller (authored). Islands seats are left out.
 */
export const DIGGING_BY_ARCHETYPE: Readonly<Partial<Record<EconomicArchetype, DiggingShare>>> = {
  cramped: { fromTick: 0, posts: { wood: 3, stone: 2 }, whateverStock: true },
  standard: { fromTick: BUILDING_GOODS_GROW_FROM_TICKS, posts: { wood: 2, stone: 1 }, whateverStock: false },
};

/** `player`'s seat's {@link DiggingShare}, or null when its archetype digs none or it has no strategy. */
function seatDigging(world: World, player: number): DiggingShare | null {
  const carrier = aiControlEntity(world, player);
  const strategy = carrier === null ? undefined : world.tryGet(carrier, ComputerStrategy);
  return strategy === undefined ? null : (DIGGING_BY_ARCHETYPE[strategy.economy.archetype] ?? null);
}

/**
 * The extra posts over a good's row it keeps this decision (owner ruling: gatherers past the need piled
 * wood up on magiczny_las, mushrooms and clay elsewhere): dropped at the good's glut line and taken back
 * under its comfort line, `held` telling whether its men work them now. A good without supply lines keeps
 * them. The consuming workshops' posts and, unless the seat digs whatever the stock, the schedule's read it.
 * The surplus leaves out the `shelved` units ({@link consumerShelfUnits}).
 */
function keptExtraPosts(
  supply: SeatSupply,
  goodType: number,
  posts: number,
  held: boolean,
  shelved: number,
): number {
  const lines = supply.lines(goodType);
  const surplus = supply.surplus(goodType);
  if (posts === 0 || lines === undefined || surplus === undefined) return posts;
  return surplus - shelved < lines[held ? 'glut' : 'comfort'] ? posts : 0;
}

/** The goods whose standing resource takes ground a building could use, by stable content id, the one
 *  the generic posts go for first ahead (authored): a tree blocks the walk and the build, a rock the
 *  build; clay and mushrooms block nothing and the ore lies up in the mountains. */
export const CLEARING_GOOD_IDS: readonly string[] = ['wood', 'stone'];

/** The scheduled extra posts of `goodId` at `tick`: its last step reached, else none, at least the
 *  `digging` share's posts of the good once that share's clock is reached. */
export function extraGatherers(goodId: string, tick: number, digging: DiggingShare | null = null): number {
  let posts = 0;
  for (const step of EXTRA_GATHERERS_BY_GOOD_ID[goodId] ?? []) {
    if (tick >= step.fromTick) posts = step.posts;
  }
  const dug = digging !== null && tick >= digging.fromTick ? (digging.posts[goodId] ?? 0) : 0;
  return Math.max(posts, dug);
}

/** The shortage posts one site's drain justifies until {@link BUILDING_GOODS_FOLLOW_SITES_FROM_TICKS}. */
export const OPENING_SITE_SHORTAGE_POSTS = 1;

/** The shortage posts the construction sites alone justify for a {@link COLLECTOR_TARGET_BY_GOOD_ID} good
 *  (authored): none before {@link BUILDING_GOODS_GROW_FROM_TICKS}, when a workshop consuming the good is
 *  the only thing that adds one, {@link OPENING_SITE_SHORTAGE_POSTS} until
 *  {@link BUILDING_GOODS_FOLLOW_SITES_FROM_TICKS}, then one per site the clock lets draw the good at once
 *  ({@link sitePace}). */
export function siteShortagePosts(profile: ComputerProfile, tick: number): number {
  if (tick < BUILDING_GOODS_GROW_FROM_TICKS) return 0;
  if (tick < BUILDING_GOODS_FOLLOW_SITES_FROM_TICKS) return OPENING_SITE_SHORTAGE_POSTS;
  return sitePace(profile, tick).sites;
}

/** The shortage posts the paving good gains while the seat has road sites pending (authored): a road
 *  crew draws stone on top of the building sites, and without this post the stone fell to a few units
 *  in a six-seat run with a full road backlog. */
export const ROAD_SITE_SHORTAGE_POSTS = 1;

/** How many settlers before the roads start the seat digs stone for them (authored): ten, a few minutes
 *  of a growing seat, so the first road sites find their stone in store. */
const ROAD_STONE_LEAD_SETTLERS = 10;

/** The stone posts the coming roads add (owner ruling: the roads take much stone, so the seat puts more
 *  men on it ahead of them). */
export const ROAD_STONE_POSTS = 1;

/**
 * The road stone posts the seat keeps this decision: {@link ROAD_STONE_POSTS} once it counts
 * {@link ROAD_STONE_LEAD_SETTLERS} fewer settlers than the roads start at, until its stone covers the
 * line `held` reads (the glut while its men work them, comfort otherwise) plus a full road backlog's bill,
 * the stone bank the road sites draw on.
 */
function roadStonePosts(
  world: World,
  ctx: SystemContext,
  player: number,
  supply: SeatSupply,
  goodType: number,
  held: boolean,
): number {
  if (homeSettlers(world, ctx, player).length <= ROADS_PAST_SETTLERS - ROAD_STONE_LEAD_SETTLERS) return 0;
  const lines = supply.lines(goodType);
  const surplus = supply.surplus(goodType);
  if (lines === undefined || surplus === undefined) return ROAD_STONE_POSTS;
  let perSite = 0;
  for (const line of roadConstructionBill(world, ctx.content))
    if (line.goodType === goodType) perSite += line.amount;
  const bank = MAX_PENDING_ROAD_SITES * perSite;
  return surplus < lines[held ? 'glut' : 'comfort'] + bank ? ROAD_STONE_POSTS : 0;
}

function roadShortagePosts(world: World, ctx: SystemContext, player: number): number {
  if (ctx.terrain === undefined) return 0;
  return ownedRoadSites(world, ctx.terrain, player).size > 0 ? ROAD_SITE_SHORTAGE_POSTS : 0;
}

/** The target of a good with no {@link COLLECTOR_TARGET_BY_GOOD_ID} row and no reached collector entry. */
export const DEFAULT_COLLECTOR_TARGET = 1;

/** A good with no fixed target gets one gatherer more per this many planned operators of the seat's built
 *  workshops consuming it (authored): the pottery tier planning two potters brings a second clay gatherer,
 *  and two smithies' four smiths two iron gatherers over the entry's one. */
export const OPERATORS_PER_EXTRA_GATHERER = 2;

export { GENERIC_COLLECTOR_TARGET } from '../../../ai-shared/workforce/pool.js';

/** While a placement finds no spot, one extra collect-anything gatherer per this many civilians clears
 *  ground near the base, at least one and at most {@link MAX_CLEARING_COLLECTORS} (authored). */
export const CIVILIANS_PER_CLEARING_COLLECTOR = 5;
export const MAX_CLEARING_COLLECTORS = 10;

/** How far the seat's farthest home may stand from its base before collect-anything gatherers start
 *  clearing room to build, and how many nodes further each next one is called for, in lattice Manhattan
 *  nodes (authored). */
export const CLEAR_GROUND_FROM_NODES = 24;
export const NODES_PER_CLEARING_GATHERER = 8;

/** The extra gatherers a stalled placement calls for, or 0 while the build order places freely or is
 *  switched off. The count follows the seat's `civilians` each decision, so it grows with the settlement
 *  while the stall lasts. */
export function clearingCollectors(world: World, player: number, civilians: number): number {
  const carrier = aiControlEntity(world, player);
  // Only a step holding its line is a stalled placement: a passed-over step's retry alone is not one.
  if (carrier === null || (world.tryGet(carrier, StalledPlacements)?.holding.size ?? 0) === 0) return 0;
  // Only the build order clears the record, so a seat whose script switched it off keeps a stale one.
  if (!(world.tryGet(carrier, AiControl)?.modules.houseBuild ?? false)) return 0;
  return Math.min(
    MAX_CLEARING_COLLECTORS,
    Math.max(1, Math.floor(civilians / CIVILIANS_PER_CLEARING_COLLECTOR)),
  );
}

/**
 * The extra collect-anything gatherers the seat's spread calls for: one per
 * {@link NODES_PER_CLEARING_GATHERER} its farthest home (sites included) stands past `clearGroundPct`
 * percent of {@link CLEAR_GROUND_FROM_NODES} from `baseNode` (the seat's archetype's, all of it on the
 * standard one), at most {@link MAX_CLEARING_COLLECTORS}. Homes are placed
 * with no affinity, nearest the base first, so the farthest one measures how far the nearest free ground
 * has moved away from it, and felling what stands nearer makes room there again.
 */
export function farGroundExtras(
  world: World,
  ctx: SystemContext,
  owned: readonly Entity[],
  baseNode: HalfCellNode,
  clearGroundPct = 100,
): number {
  const index = contentIndex(ctx.content);
  const from = Math.floor((CLEAR_GROUND_FROM_NODES * clearGroundPct) / 100);
  let farthest = 0;
  for (const e of owned) {
    if (index.buildings.get(world.get(e, Building).buildingType)?.kind !== 'home') continue;
    const node = anchorNodeOf(world, e);
    if (node === null) continue;
    farthest = Math.max(farthest, Math.abs(node.hx - baseNode.hx) + Math.abs(node.hy - baseNode.hy));
  }
  const extras = Math.floor((farthest - from) / NODES_PER_CLEARING_GATHERER);
  return Math.min(MAX_CLEARING_COLLECTORS, Math.max(0, extras));
}

/**
 * The goods whose planned posts a seat of each side fills ahead of the builder reserve, by stable content
 * id (owner ruling: an iron-rich seat dresses its army in plate and chain from four to six upper smithies).
 * Behind the reserve those posts starve, since a best-effort top-up takes only spare men already practised
 * in the good (authored, from skirmish observation). As minimum posts they take a collect-anything
 * gatherer, a qualified spare or a stone or clay veteran, one per decision, and the
 * {@link SHORTAGE_BUILDER_FLOOR} still keeps the builders. The shortage posts stay best-effort.
 */
export const FED_AHEAD_GOOD_IDS_BY_SIDE: Readonly<Partial<Record<EconomicSide, readonly string[]>>> = {
  ironArms: ['iron'],
};

/** Whether `player`'s seat fills `goodId`'s planned posts ahead of the reserve
 *  ({@link FED_AHEAD_GOOD_IDS_BY_SIDE}). */
export function fedAhead(world: World, player: number, goodId: string): boolean {
  for (const [side, goods] of Object.entries(FED_AHEAD_GOOD_IDS_BY_SIDE) as [
    EconomicSide,
    readonly string[],
  ][]) {
    if (goods.includes(goodId) && seatHasSide(world, player, side)) return true;
  }
  return false;
}

/**
 * The units of `goodType` the input shelves of the seat's built workshops consuming it hold when full. The
 * seat's stock counts what lies on those shelves, so for a {@link FED_AHEAD_GOOD_IDS_BY_SIDE} good they are
 * left out of the surplus its posts read: full shelves with empty stores would otherwise read as a glut and
 * drop the consumers' gatherer posts.
 */
function consumerShelfUnits(world: World, ctx: SystemContext, player: number, goodType: number): number {
  const index = contentIndex(ctx.content);
  let units = 0;
  for (const e of homeBuildings(world, ctx, player)) {
    if (!isBuilt(world, e)) continue;
    const typeId = world.get(e, Building).buildingType;
    const consumes = index.mergedRecipeByBuilding.get(typeId)?.inputs.some((i) => i.goodType === goodType);
    if (consumes === true) units += index.stockSlotCapacityByBuilding.get(typeId)?.get(goodType) ?? 0;
  }
  return units;
}

/** A wanted collector good with its resolved gatherer trade, harvest atomic, and staffing target. */
export interface WantedGood {
  readonly good: ContentSet['goods'][number];
  readonly harvestAtomic: number;
  readonly job: number;
  readonly target: number;
  /** How many of the target's posts are filled ahead of the builder reserve, one per decision: the first,
   *  a building good's whole {@link COLLECTOR_TARGET_BY_GOOD_ID} row, every one while a good the sites
   *  build with ({@link COLLECTED_GOOD_IDS}) runs short from {@link BUILDING_GOODS_GROW_FROM_TICKS} on,
   *  and the planned posts of a {@link FED_AHEAD_GOOD_IDS_BY_SIDE} good. */
  readonly min: number;
  /** The posts held whatever the stock: the good's fixed row, else its reached entries' count, at least
   *  {@link DEFAULT_COLLECTOR_TARGET} unless every collector step of the good stands stocked. */
  readonly row: number;
}

/** `wanted` cut to each good's {@link WantedGood.row}: what a seat short of builders keeps, its extra posts
 *  going back to the sites. */
export function rowPosts(wanted: readonly WantedGood[]): WantedGood[] {
  return wanted.map((w) => ({ ...w, target: Math.min(w.target, w.row), min: Math.min(w.min, w.row) }));
}

/** The lowest gatherer trade whose grants include this harvest atomic, or null. */
function harvestJobFor(ctx: SystemContext, harvestAtomic: number): number | null {
  const index = contentIndex(ctx.content);
  let best: number | null = null;
  for (const job of index.harvestJobs) {
    if (!(index.atomicsByJob.get(job)?.has(harvestAtomic) ?? false)) continue;
    if (best === null || job < best) best = job;
  }
  return best;
}

/** The generalist gatherer trade: the harvest job that can flag-harvest the most goods, ties to the
 *  lowest typeId, so the winner never depends on set iteration order. Null when the content has no
 *  harvest trade. */
export function genericCollectorJob(ctx: SystemContext): number | null {
  const index = contentIndex(ctx.content);
  let best: number | null = null;
  let bestCount = -1;
  for (const job of index.harvestJobs) {
    let count = 0;
    for (let i = 0; i < ctx.content.goods.length; i++) {
      const good = ctx.content.goods[i];
      if (good === undefined) continue;
      if (jobCanHarvestGood(ctx, job, good.typeId)) count++;
    }
    if (count > bestCount || (count === bestCount && best !== null && job < best)) {
      best = job;
      bestCount = count;
    }
  }
  return best;
}

/** The wanted collector goods - the base set plus the build order's reached `collector` steps - in
 *  plan order. A target is the good's fixed row, else its entries' largest `count` (at least
 *  {@link DEFAULT_COLLECTOR_TARGET}) grown by {@link OPERATORS_PER_EXTRA_GATHERER}, either grown by the
 *  good's {@link EXTRA_GATHERERS_BY_GOOD_ID} schedule, the extras as far as they are kept
 *  ({@link keptExtraPosts}), plus the paving good's road stone posts ({@link roadStonePosts}) and the
 *  shortage posts ({@link shortageGatherers});
 *  nothing lowers it below a reached entry's `count`, since a released holder would regress the entry and
 *  stall the order. A good missing from the content set or with no harvest trade is skipped. */
export function wantedCollectorGoods(
  world: World,
  ctx: SystemContext,
  player: number,
  order: BuildOrder,
  statuses: LineStatuses,
  supply: SeatSupply,
): WantedGood[] {
  const goodIds = [...COLLECTED_GOOD_IDS];
  const entryCounts = collectorGoodsWanted(order, statuses, ctx.tick);
  for (const goodId of entryCounts.keys()) {
    if (!goodIds.includes(goodId)) goodIds.push(goodId);
  }
  const phase = gamePhase(ctx.tick);
  const profile = computerProfileOf(world, player);
  const roadGood = roadPavingGood(ctx.content);
  const wanted: WantedGood[] = [];
  const digging = seatDigging(world, player);
  let holdersByGood: ReadonlyMap<number, number> | undefined;
  const holdersOf = (goodType: number): number => {
    holdersByGood ??= flagHoldersByGood(world, ctx, player);
    return holdersByGood.get(goodType) ?? 0;
  };
  for (const goodId of goodIds) {
    const good = goodTypeByContentId(ctx.content, goodId);
    const harvestAtomic = good?.atomics?.harvest;
    if (good === undefined || harvestAtomic === undefined) continue; // not in this content set
    const job = harvestJobFor(ctx, harvestAtomic);
    if (job === null) continue;
    const consumers = supply.plannedConsumers(good.typeId);
    const fixed = COLLECTOR_TARGET_BY_GOOD_ID[goodId];
    const entryCount = entryCounts.get(goodId) ?? 0;
    // A good whose every collector step stands stocked keeps no base post either.
    const stocked =
      fixed === undefined &&
      entryCount === 0 &&
      collectorGoodStocked(world, ctx, player, order, goodId, good.typeId, holdersOf(good.typeId));
    const base = fixed ?? (stocked ? 0 : Math.max(DEFAULT_COLLECTOR_TARGET, entryCount));
    const fed = fixed === undefined && fedAhead(world, player, goodId);
    const shelved = fed ? consumerShelfUnits(world, ctx, player, good.typeId) : 0;
    let consumerPosts = fixed === undefined ? Math.floor(consumers / OPERATORS_PER_EXTRA_GATHERER) : 0;
    let scheduled = extraGatherers(goodId, ctx.tick, digging);
    if (consumerPosts + scheduled > 0) {
      const held = holdersOf(good.typeId) > base;
      consumerPosts = keptExtraPosts(supply, good.typeId, consumerPosts, held, shelved);
      if (digging?.whateverStock !== true)
        scheduled = keptExtraPosts(supply, good.typeId, scheduled, held, shelved);
    }
    const roadPosts =
      good.typeId === roadGood
        ? roadStonePosts(world, ctx, player, supply, good.typeId, holdersOf(good.typeId) > base)
        : 0;
    let target = Math.max(base + consumerPosts + scheduled + roadPosts, entryCount);
    const planned = target;
    const sitePosts =
      (fixed === undefined ? 0 : siteShortagePosts(profile, ctx.tick)) +
      (good.typeId === roadGood ? roadShortagePosts(world, ctx, player) : 0);
    const mostExtra = Math.max(sitePosts, Math.ceil(consumers / OPERATORS_PER_EXTRA_GATHERER));
    // A building good's row stands whole before the reserve (authored): the standard one gatherer
    // each is what a seat of fifteen men keeps in its first minutes, its other men building.
    // The road stone posts too, so the stone lies in store before the road sites open.
    let min = Math.min(planned, (fixed ?? (fed ? planned : Math.min(1, planned))) + roadPosts);
    if (mostExtra > 0) {
      const heldExtra = Math.max(0, holdersOf(good.typeId) - target);
      const extra = shortageGatherers(supply, good.typeId, heldExtra, mostExtra, phase, shelved);
      if (extra > 0) {
        target += extra;
        // Iron or gold running short idles the smiths, not the builders, so its posts wait behind the
        // reserve like any other extra. So do a building good's until the growth clock (authored): a
        // seat of fifteen men whose first sites ate its starting stock would otherwise turn half of them
        // into gatherers at once, with nobody left to raise what they bring in.
        if (COLLECTED_GOOD_IDS.includes(goodId) && ctx.tick >= BUILDING_GOODS_GROW_FROM_TICKS) min = target;
      }
    }
    wanted.push({ good, harvestAtomic, job, target, min, row: Math.max(base, entryCount) });
  }
  return wanted;
}

/**
 * The extra gatherers a good calls for while it runs short for the seat's sites (authored): one per unit
 * its surplus lies under the line the lack is measured to, rounded up, at most `mostExtra`: one per
 * {@link OPERATORS_PER_EXTRA_GATHERER} planned operators of the built workshops consuming it, the same
 * rate the target grows at, or the {@link siteShortagePosts} of a good the sites themselves drain, plus
 * the {@link ROAD_SITE_SHORTAGE_POSTS} of the paving good while road sites are pending. The
 * workshop eats the good faster than its gatherers bring it, and what lies on its shelf is not the
 * builders'. The posts are hired under one line and, while any is held, kept up to the next, so the stock
 * crossing one line does not hire and release a man every few decisions: short and comfort in the
 * opening, then comfort and glut from the mid game, when the seat hoards its building goods. From the
 * growth clock a building good's posts are filled ahead of the builder reserve, since a settlement with
 * no stone to build with has no use for builders; before it they wait behind the reserve like any extra.
 * The surplus leaves out the `shelved` units ({@link consumerShelfUnits}).
 */
function shortageGatherers(
  supply: SeatSupply,
  goodType: number,
  heldExtra: number,
  mostExtra: number,
  phase: GamePhase,
  shelved: number,
): number {
  const lines = supply.lines(goodType);
  const stocked = supply.surplus(goodType);
  if (lines === undefined || stocked === undefined) return 0;
  const surplus = stocked - shelved;
  const opening = phase === 'opening';
  const hireLine = opening ? lines.short : lines.comfort;
  const holdLine = opening ? lines.comfort : lines.glut;
  if (surplus >= (heldExtra > 0 ? holdLine : hireLine)) return 0;
  const lacking = Math.ceil((holdLine - surplus) / lines.unit);
  // The posts already held keep one man over the count the lack calls for, so the stock crossing a unit
  // step does not release a gatherer for the next unit to re-post.
  return Math.min(Math.max(lacking, Math.min(heldExtra, lacking + 1)), mostExtra);
}

/** The seat's men holding a live flag of each good with a trade that harvests it: what
 *  `classifyWorkforce` seats on the good before its target caps them. */
function flagHoldersByGood(world: World, ctx: SystemContext, player: number): Map<number, number> {
  const holders = new Map<number, number>();
  const settlers = homeSettlers(world, ctx, player);
  for (let i = 0; i < settlers.length; i++) {
    const e = settlers[i] as Entity;
    if (world.has(e, JobAssignment)) continue;
    const job = world.get(e, Settler).jobType;
    if (job === null || liveWorkFlag(world, e) === undefined) continue;
    const goodType = heldGatherGood(world, ctx, e);
    if (goodType !== undefined && jobCanHarvestGood(ctx, job, goodType))
      holders.set(goodType, (holders.get(goodType) ?? 0) + 1);
  }
  return holders;
}

/** Whether this settler's accrued XP clears the good's `needforgood` thresholds - the same gate
 *  `nearestHarvestableFor` applies, so the allocator never posts a collector its own target scan would
 *  refuse. */
export function meetsNeed(world: World, ctx: SystemContext, e: Entity, goodType: number): boolean {
  return settlerMeetsNeed(world, ctx, needSubjectOf(world, e), 'good', goodType);
}

/** Whether an accrued-XP threshold gates the good for this tribe, so only a settler who already
 *  earned that XP elsewhere can work it. An ungated good accepts any fresh hire. */
export function needsVeteran(ctx: SystemContext, tribe: number, goodType: number): boolean {
  const tribeType = contentIndex(ctx.content).tribes.get(tribe);
  if (tribeType === undefined) return false;
  return tribeType.jobRequirements.some(
    (r) => r.requirement === 'need' && r.target === 'good' && r.targetId === goodType,
  );
}
