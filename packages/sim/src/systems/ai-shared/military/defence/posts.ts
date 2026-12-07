import { type MapSiege, weaponClassOf } from '@open-northland/data';
import { Building, ownerOf, Settler } from '../../../../components/index.js';
import type { PlayerCommand } from '../../../../core/commands/index.js';
import { contentIndex, type WorkerPost } from '../../../../core/content-index.js';
import type { Entity, World } from '../../../../ecs/world.js';
import type { NodeId, TerrainGraph } from '../../../../nav/terrain/index.js';
import type { SystemContext } from '../../../context.js';
import { houseNationOf, isFighterJob, playedClass } from '../../../readviews/index.js';
import { interactionCell } from '../../../settlers/targets/index.js';
import { hexNodeDistance, manhattan } from '../../../spatial/metric.js';
import { entityNode } from '../../../spatial/nodes.js';
import { assignedWorkers } from '../../../stores/assigned-workers.js';
import { takesPost, workerPostsOf } from '../../../stores/index.js';
import { isBuilt } from '../../seat-roster.js';
import { spokenFor } from '../errand.js';
import {
  nearestRaiderWithin,
  type Raider,
  THREAT_STAND_DOWN_MARGIN_NODES,
  threatWatchNodes,
} from './threat.js';

/**
 * How many archers the strategic seat walls into each tower it raises. A posted man leaves the field army
 * for good ({@link import('../census.js').takeCensus} drops him), so a seat with five soldiers and a
 * standing tower holds its wave back rather than leave the wall silent.
 */
export const TOWER_GARRISON_ARCHERS = 3;

/** Archers on each post the scripted handler keeps in a tower while no raider is near it. Original
 *  behavior; it fills every post to its count while the tower is in defence mode. */
export const MAP_AI_PEACE_ARCHERS_PER_CLASS = 1;

/** How near a tower an archer must stand to take one of the extra posts a raider opens there, in map
 *  points. Original behavior for every post; the peace posts here take any reachable archer. */
export const MAP_AI_DEFENCE_REACH_POINTS = 20;

/**
 * Who decides how many archers a tower holds: the strategic seat ({@link TOWER_GARRISON_ARCHERS} in all),
 * or the scripted handler ({@link MAP_AI_PEACE_ARCHERS_PER_CLASS} per class, every slot while a raider
 * is near, the extra men sent back out once he is gone).
 */
export type TowerCrewRule = 'computer-player' | 'map-ai';

/** The men a computer plan's held `manTowers` task keeps on each of the seat's finished towers under
 *  either rule: a count dealt over the tower's posts, or every post. */
export type PlannedCrew = number | 'every post';

/** The postings this decision made, and the men they spend. */
export interface PostOrders {
  readonly commands: readonly PlayerCommand[];
  /** Men sent to a wall this decision. Their assignment only applies next tick, so the army has to be told
   *  here or it would march them off again in the same batch. */
  readonly claimed: ReadonlySet<Entity>;
}

/**
 * Man the seat's towers by `rule` from its free archers, nearest the door first, taken only from classes
 * the tower offers a slot for. The towers take one man per round in turn, so a seat short of archers
 * spreads them over every wall rather than filling the first ones it owns. A `planned` crew stands in
 * for the strategic garrison and for the scripted quiet crew: the towers want it in peace too, take it
 * from any reachable archer and keep it once calm.
 *
 * A fighting slot is manned, not trained into (`economy/jobs/openings.ts`), so a seat whose archers are all
 * of the wrong class leaves the wall empty rather than reach into the drafting rung.
 *
 * Approximation for the scripted rule: the original holds a tower's defence mode for 360 ticks after the
 * last blow nearby; here a raider inside the tower's watch band fills it, and the extra men leave once no
 * raider stands within a further {@link THREAT_STAND_DOWN_MARGIN_NODES}. The original visits one tower per
 * turn and takes only men within {@link MAP_AI_DEFENCE_REACH_POINTS}; here every tower is manned each
 * decision, and only the extra posts keep that reach, so a quiet tower far from the soldiers still gets
 * its archer while an authored band elsewhere is not pulled off its task by a raid.
 */
export function towerPostOrders(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  owned: readonly Entity[],
  ready: readonly Entity[],
  rule: TowerCrewRule,
  planned: PlannedCrew | null,
  raiders: () => readonly Raider[],
): PostOrders {
  const commands: PlayerCommand[] = [];
  const claimed = new Set<Entity>();
  // Nobody to post, and the strategic rule sends nobody out.
  if (rule === 'computer-player' && ready.length === 0) return { commands, claimed };
  const walls = standingWalls(world, ctx, terrain, owned, rule, planned, raiders);
  if (rule === 'map-ai') commands.push(...releaseOrders(walls));
  let open = walls.filter(wantsMore);
  while (open.length > 0 && claimed.size < ready.length) {
    const next: Wall[] = [];
    for (const wall of open) {
      const pick = nearestFreeArcher(world, ctx, terrain, ready, claimed, wall);
      if (pick === null) continue;
      claimed.add(pick.archer);
      wall.crew.set(pick.post, (wall.crew.get(pick.post) ?? 0) + 1);
      commands.push({
        kind: 'assignWorker',
        entity: pick.archer,
        building: wall.tower,
        jobPriority: [pick.jobType],
      });
      if (wantsMore(wall)) next.push(wall);
    }
    open = next;
  }
  return { commands, claimed };
}

const garrisonSlotMemo = new WeakMap<SystemContext['content'], Map<number, ReadonlyMap<number, number>>>();

/** The fighters' posts a building offers and how many men each takes (the towers' `logicworker 40/41`
 *  bow-soldier posts), keyed by the post's place among its type's worker posts ({@link postIndexOf}); empty
 *  for every building staffed by civilians alone. The shared per-content table; never mutate it. */
export function garrisonSlots(
  world: World,
  ctx: SystemContext,
  building: Entity,
): ReadonlyMap<number, number> {
  const buildingType = world.get(building, Building).buildingType;
  let byType = garrisonSlotMemo.get(ctx.content);
  if (byType === undefined) {
    byType = new Map();
    garrisonSlotMemo.set(ctx.content, byType);
  }
  const held = byType.get(buildingType);
  if (held !== undefined) return held;
  const slots = new Map<number, number>();
  const posts = workerPostsOf(ctx.content, buildingType);
  for (let i = 0; i < posts.length; i++) {
    const post = posts[i] as WorkerPost;
    if (isFighterJob(ctx.content, post.jobType) && !slots.has(i)) slots.set(i, post.count);
  }
  byType.set(buildingType, slots);
  return slots;
}

/** The place among `building`'s worker posts of the post a man of trade `jobType` played as `armedClass`
 *  (undefined for none) takes there, or undefined when it offers him none. */
export function postIndexOf(
  world: World,
  ctx: SystemContext,
  building: Entity,
  jobType: number | null,
  armedClass: number | undefined,
): number | undefined {
  const posts = workerPostsOf(ctx.content, world.get(building, Building).buildingType);
  const at = posts.findIndex((post) => takesPost(ctx.content, post, jobType, armedClass));
  return at < 0 ? undefined : at;
}

/** {@link postIndexOf} of the post settler `e` takes at `building` as he stands. */
function postOfMan(world: World, ctx: SystemContext, building: Entity, e: Entity): number | undefined {
  const jobType = world.tryGet(e, Settler)?.jobType ?? null;
  return postIndexOf(world, ctx, building, jobType, playedClass(world, ctx.content, e));
}

/** The standing towers of `owned` with a garrison posted: the ones that shoot. In `owned`'s order. */
export function mannedTowers(world: World, ctx: SystemContext, owned: readonly Entity[]): Entity[] {
  return owned.filter(
    (e) => isBuilt(world, e) && garrisonSlots(world, ctx, e).size > 0 && assignedWorkers(world, e).length > 0,
  );
}

/** One standing tower this decision mans: the men it wants on each post and in all, the men of each post
 *  it keeps before sending one out, where its door is, and who holds it, counted as men are posted. */
interface Wall {
  readonly tower: Entity;
  readonly door: NodeId;
  readonly want: ReadonlyMap<number, number>;
  readonly keep: ReadonlyMap<number, number>;
  /** Men of each post any reachable archer may fill; a place past this takes only a near one. */
  readonly open: ReadonlyMap<number, number>;
  readonly total: number;
  readonly crew: Map<number, number>;
  readonly posted: ReadonlyMap<number, readonly Entity[]>;
}

function standingWalls(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  owned: readonly Entity[],
  rule: TowerCrewRule,
  planned: PlannedCrew | null,
  raiders: () => readonly Raider[],
): Wall[] {
  const walls: Wall[] = [];
  for (let i = 0; i < owned.length; i++) {
    const tower = owned[i] as Entity;
    if (!isBuilt(world, tower)) continue;
    const slots = garrisonSlots(world, ctx, tower);
    if (slots.size === 0) continue;
    const tribe = houseNationOf(ctx.content, world.get(tower, Building));
    const door = interactionCell(world, ctx, terrain, tower);
    const posted = postedMen(world, ctx, tower);
    const crew = new Map([...posted].map(([job, men]) => [job, men.length]));
    if (rule === 'computer-player') {
      walls.push({
        tower,
        door,
        want: planned === null ? slots : plannedSlots(slots, planned),
        keep: slots,
        open: slots,
        total: planned === null ? TOWER_GARRISON_ARCHERS : Number.POSITIVE_INFINITY,
        crew,
        posted,
      });
      continue;
    }
    const at = terrain.coordsOf(door);
    const watch = threatWatchNodes(ctx, tribe) + THREAT_STAND_DOWN_MARGIN_NODES;
    const near = raiders();
    const threatened = nearestRaiderWithin(near, at.x, at.y, watch, null) !== null;
    const calm =
      !threatened &&
      nearestRaiderWithin(near, at.x, at.y, watch + THREAT_STAND_DOWN_MARGIN_NODES, null) === null;
    const quiet = planned === null ? peaceSlots(slots) : plannedSlots(slots, planned);
    walls.push({
      tower,
      door,
      want: threatened ? slots : quiet,
      keep: calm ? calmKeep(world, ctx, tower, slots, quiet) : slots,
      open: quiet,
      total: Number.POSITIVE_INFINITY,
      crew,
      posted,
    });
  }
  return walls;
}

const peaceSlotMemo = new WeakMap<ReadonlyMap<number, number>, ReadonlyMap<number, number>>();

/** The scripted rule's quiet crew for a tower of `slots`, shared like the slots it derives from. */
function peaceSlots(slots: ReadonlyMap<number, number>): ReadonlyMap<number, number> {
  let peace = peaceSlotMemo.get(slots);
  if (peace === undefined) {
    const quiet = new Map<number, number>();
    for (const [job, count] of slots) quiet.set(job, Math.min(count, MAP_AI_PEACE_ARCHERS_PER_CLASS));
    peace = quiet;
    peaceSlotMemo.set(slots, peace);
  }
  return peace;
}

const plannedSlotMemo = new WeakMap<ReadonlyMap<number, number>, Map<number, ReadonlyMap<number, number>>>();

/** A plan's crew for a tower of `slots`: every post, or `planned` men dealt one at a time over the posts in
 *  their order, none past a post's own count. Shared like the slots it derives from. */
function plannedSlots(slots: ReadonlyMap<number, number>, planned: PlannedCrew): ReadonlyMap<number, number> {
  if (planned === 'every post') return slots;
  let byCount = plannedSlotMemo.get(slots);
  if (byCount === undefined) {
    byCount = new Map();
    plannedSlotMemo.set(slots, byCount);
  }
  const held = byCount.get(planned);
  if (held !== undefined) return held;
  const dealt = new Map<number, number>();
  for (const post of slots.keys()) dealt.set(post, 0);
  let left = planned;
  let dealing = true;
  while (left > 0 && dealing) {
    dealing = false;
    for (const [post, count] of slots) {
      const men = dealt.get(post) ?? 0;
      if (left === 0 || men >= count) continue;
      dealt.set(post, men + 1);
      left--;
      dealing = true;
    }
  }
  byCount.set(planned, dealt);
  return dealt;
}

const heldCrewMemo = new WeakMap<
  MapSiege,
  WeakMap<ReadonlyMap<number, number>, ReadonlyMap<number, number>>
>();

/**
 * The men of each post a calm tower of `slots` keeps under the scripted rule: its `quiet` crew, or for the
 * stronghold seat of a map's siege that mans its towers, that garrison where larger, so the program
 * never sends the siege's archers back out. Shared like the quiet crew it derives from.
 */
function calmKeep(
  world: World,
  ctx: SystemContext,
  tower: Entity,
  slots: ReadonlyMap<number, number>,
  quiet: ReadonlyMap<number, number>,
): ReadonlyMap<number, number> {
  const siege = ctx.mapModules?.siege;
  const garrison = siege?.towerGarrison;
  if (siege === undefined || garrison === undefined || ownerOf(world, tower) !== siege.stronghold.seat)
    return quiet;
  let byQuiet = heldCrewMemo.get(siege);
  if (byQuiet === undefined) {
    byQuiet = new WeakMap();
    heldCrewMemo.set(siege, byQuiet);
  }
  let keep = byQuiet.get(quiet);
  if (keep === undefined) {
    const held = new Map(quiet);
    for (const slot of garrison.slots) {
      const at = siegePostIndex(world, ctx, tower, slot);
      if (at === undefined) continue;
      const posts = slots.get(at) ?? 0;
      held.set(at, Math.max(held.get(at) ?? 0, Math.min(slot.count, posts)));
    }
    keep = held;
    byQuiet.set(quiet, keep);
  }
  return keep;
}

/** The place among `tower`'s worker posts of a siege's tower slot. */
export function siegePostIndex(
  world: World,
  ctx: SystemContext,
  tower: Entity,
  slot: NonNullable<MapSiege['towerGarrison']>['slots'][number],
): number | undefined {
  const index = contentIndex(ctx.content);
  const jobType = index.jobTypeBySlug.get(slot.job);
  if (jobType === undefined) return undefined;
  if (slot.weapon === undefined) return postIndexOf(world, ctx, tower, jobType, undefined);
  // A slot names its class by a weapon good, which plays the job as the class whatever tribe holds it.
  const weaponGood = index.goodTypeBySlug.get(slot.weapon);
  const armedClass = weaponGood === undefined ? undefined : weaponClassOf(ctx.content, jobType, weaponGood);
  return armedClass === undefined ? undefined : postIndexOf(world, ctx, tower, jobType, armedClass);
}

/** The men employed at `tower`, by the post each holds. */
function postedMen(world: World, ctx: SystemContext, tower: Entity): Map<number, Entity[]> {
  const posted = new Map<number, Entity[]>();
  const workers = assignedWorkers(world, tower);
  for (let i = 0; i < workers.length; i++) {
    const e = workers[i] as Entity;
    const post = postOfMan(world, ctx, tower, e);
    if (post === undefined) continue;
    const men = posted.get(post);
    if (men === undefined) posted.set(post, [e]);
    else men.push(e);
  }
  return posted;
}

function wantsMore(wall: Wall): boolean {
  let held = 0;
  let room = false;
  for (const [post, want] of wall.want) {
    const count = wall.crew.get(post) ?? 0;
    held += count;
    if (count < want) room = true;
  }
  return room && held < wall.total;
}

/** One man of each post a tower holds beyond its `keep`, the highest id, taken off the wall so he joins
 *  the free soldiers again. */
function releaseOrders(walls: readonly Wall[]): PlayerCommand[] {
  const commands: PlayerCommand[] = [];
  for (const wall of walls) {
    for (const [post, keep] of wall.keep) {
      const men = wall.posted.get(post) ?? [];
      if (men.length <= keep) continue;
      const leaving = men.reduce((a, b) => (b > a ? b : a));
      commands.push({ kind: 'unassignWorker', entity: leaving });
      wall.crew.set(post, men.length - 1);
    }
  }
  return commands;
}

/**
 * The free archer closest to the `wall`'s door it still wants, or null. The gates mirror `assignWorker`'s
 * own, so a refused command is never issued. `ready` arrives ascending-id, so the strict `<` keeps the
 * lowest id among equal distances.
 */
function nearestFreeArcher(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  ready: readonly Entity[],
  claimed: ReadonlySet<Entity>,
  wall: Wall,
): { archer: Entity; post: number; jobType: number } | null {
  const reachable = terrain.componentOf(wall.door);
  let best: { archer: Entity; post: number; jobType: number } | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const e of ready) {
    if (claimed.has(e)) continue;
    const jobType = world.get(e, Settler).jobType;
    if (jobType === null) continue;
    const post = postOfMan(world, ctx, wall.tower, e);
    if (post === undefined) continue;
    const want = wall.want.get(post);
    const held = wall.crew.get(post) ?? 0;
    if (want === undefined || held >= want) continue;
    if (spokenFor(world, e)) continue;
    const at = entityNode(world, terrain, e);
    if (terrain.componentOf(at) !== reachable) continue;
    if (
      held >= (wall.open.get(post) ?? 0) &&
      hexNodeDistance(terrain, at, wall.door) > MAP_AI_DEFENCE_REACH_POINTS
    )
      continue;
    const distance = manhattan(terrain, at, wall.door);
    if (distance >= bestDistance) continue;
    best = { archer: e, post, jobType };
    bestDistance = distance;
  }
  return best;
}
