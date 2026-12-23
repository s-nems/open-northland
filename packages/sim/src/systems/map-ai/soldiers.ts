import { hexDistanceBetween, type MapAiTask, MISSION_BEHAVIOUR } from '@open-northland/data';
import {
  AttackOrder,
  Building,
  diplomacyStance,
  Engagement,
  Equipment,
  hasMissionBehaviour,
  isIndestructible,
  JobAssignment,
  type MapAiAttackGroupRecord,
  type MapAiDefaultPosition,
  type MapAiSoldierRecord,
  Owner,
  Position,
  Rider,
  wearsArmor,
} from '../../components/index.js';
import type { PlayerCommand } from '../../core/commands/index.js';
import type { Entity, World } from '../../ecs/world.js';
import { type HalfCellNode, nodeOfPosition } from '../../nav/halfcell.js';
import type { TerrainGraph } from '../../nav/terrain/index.js';
import { stanceOrder } from '../ai-shared/military/stance.js';
import { ownedSettlers } from '../ai-shared/seat-roster.js';
import type { SystemContext } from '../context.js';
import { houseFootprintOf, translatedCells } from '../footprint/geometry.js';
import { isTravelling } from '../movement/nav-state.js';
import { isFighter, isHero, isMilitaryMode, MILITARY_MODE } from '../readviews/index.js';
import { isSoldierTask, isStrikeKind, type SoldierTask, type TaskGroup } from './tasks.js';

// The soldiers of one seat's program, as the original's scripted AI handler lists, tasks, forms and
// clears them (`docs/formats/MISSIONS.md`, AI data).

/** How many soldiers one handler lists. */
const SOLDIER_LIST_LIMIT = 200;
/** A man ranks this much farther from a task he is not already on, and again for each of a bare weapon
 *  slot and a bare armor slot, so the armed and the already posted go first. */
const RANK_PENALTY = 10000;
/** A Defend post's man walks back when farther than this from the post, whatever its range. */
const DEFEND_SLACK = 10;
/** The stance a Defend post's man holds; an Attack task names its own. */
const DEFEND_STANCE = MILITARY_MODE.DEFEND;

/**
 * Keep the list to the seat's fighters and heroes that man no workhouse and stand within the
 * player's control (`MISSIONS.md`, behaviour bit 5), dropping the men who left and listing the new
 * ones, ascending by entity id, up to the list's size. A listed man's task and default-position
 * marks survive the walk. `wanted` are the men the seat's towers are about to post, left out so the
 * program's first walk cannot carry them past the wall (the original attaches the towers before it
 * lists, on every turn).
 */
export function updateSoldierList(
  world: World,
  ctx: SystemContext,
  seat: number,
  records: MapAiSoldierRecord[],
  wanted: ReadonlySet<Entity>,
): void {
  const listed = new Map<Entity, MapAiSoldierRecord>();
  for (let i = 0; i < records.length; i++) {
    const record = records[i] as MapAiSoldierRecord;
    if (qualifies(world, ctx, seat, record.entity)) listed.set(record.entity, record);
  }
  records.length = 0;
  const settlers = ownedSettlers(world, seat);
  for (let i = 0; i < settlers.length; i++) {
    const e = settlers[i] as Entity;
    if (records.length >= SOLDIER_LIST_LIMIT) break;
    if (wanted.has(e) || !qualifies(world, ctx, seat, e)) continue;
    records.push(listed.get(e) ?? { entity: e, task: null, onDefault: false });
  }
}

function qualifies(world: World, ctx: SystemContext, seat: number, e: Entity): boolean {
  if (world.tryGet(e, Owner)?.player !== seat) return false;
  if (!isFighter(world, ctx.content, e) && !isHero(world, e)) return false;
  if (hasMissionBehaviour(world, e, MISSION_BEHAVIOUR.NOT_CONTROLLABLE)) return false;
  return !world.has(e, JobAssignment) && !world.has(e, Rider) && world.has(e, Position);
}

/** One turn's soldiers of a seat's program and the tasks they are dealt to. */
export interface SoldierTurn {
  /** The seat's tasks; `groups` are the active soldier tasks among them. */
  readonly defs: readonly MapAiTask[];
  readonly groups: readonly TaskGroup[];
  readonly records: MapAiSoldierRecord[];
  readonly attackGroups: MapAiAttackGroupRecord[];
  /** Where a man no task takes stands, or null to leave him. */
  readonly defaultPosition: MapAiDefaultPosition | null;
}

/** Drop the task of every man whose task is no longer among the active groups. */
export function clearInvalidTasks({ defs, groups, records }: SoldierTurn): void {
  for (const record of records) {
    if (record.task === null || record.onDefault) continue;
    if (groupOf(defs, groups, record) === null) record.task = null;
  }
}

/** The active group a listed man's task belongs to, matched by the task's description as the
 *  original compares it, or null. */
export function groupOf(
  defs: readonly MapAiTask[],
  groups: readonly TaskGroup[],
  record: MapAiSoldierRecord,
): TaskGroup | null {
  if (record.task === null) return null;
  const own = defs[record.task];
  if (own === undefined || !isSoldierTask(own)) return null;
  // A task of the format's own is a group of its own, named by its index.
  if (own.kind !== 'defend' && own.kind !== 'attack')
    return groups.find((group) => group.tasks[0] === record.task) ?? null;
  for (const group of groups) {
    const lead = defs[group.tasks[0] ?? -1];
    if (lead !== undefined && sameTask(own, lead)) return group;
  }
  return null;
}

function sameTask(a: MapAiTask, b: MapAiTask): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'defend' && b.kind === 'defend') {
    return a.x === b.x && a.y === b.y && a.range === b.range && a.min === b.min && a.max === b.max;
  }
  if (a.kind === 'attack' && b.kind === 'attack') {
    return (
      a.x === b.x &&
      a.y === b.y &&
      a.range === b.range &&
      a.min === b.min &&
      a.max === b.max &&
      a.rallyX === b.rallyX &&
      a.rallyY === b.rallyY &&
      a.stance === b.stance
    );
  }
  return false;
}

/** The assignment's view of one group: how many men it wants this pass and whether it was served. */
interface GroupShare {
  readonly group: TaskGroup;
  want: number;
  served: boolean;
}

/**
 * Hand the seat's listed men to the active groups by pooled priority, the nearest men first, then send
 * whoever is left to the default position. A landing's band set ashore keeps its men first. Every other
 * group gets the share of the free men its priority earns, held between its min (or it gets none this
 * pass) and its max; a Defend group that caps neither side waits for the second pass, which fills it
 * from what the first left. A man already on a group's task keeps it and gets no new order; a man
 * switched onto a task gets its stance.
 */
export function assignSoldiers(
  world: World,
  { defs, groups, records, attackGroups, defaultPosition }: SoldierTurn,
): PlayerCommand[] {
  const commands: PlayerCommand[] = [];
  const claimed = new Set<Entity>();
  const shares: GroupShare[] = groups.map((group) => ({ group, want: 0, served: false }));
  let left = records.length;

  for (const share of shares) {
    if (share.group.members === null) continue;
    share.served = true;
    const taken = keepMembers(world, defs, share.group, share.group.members, records, claimed);
    left -= taken.kept;
    commands.push(...taken.commands);
  }

  // Pass one: the groups that bound their band, by priority share of the men still free.
  for (;;) {
    const candidates = shares.filter(
      (s) => !s.served && (isStrikeKind(s.group.kind) || (s.group.min !== 0 && s.group.max !== 0)),
    );
    const total = candidates.reduce((sum, s) => sum + s.group.priority, 0);
    if (total === 0) break;
    const filled: GroupShare[] = [];
    // Every candidate of one round is sized off the same pool; the round's takings come off after.
    const pool = left;
    for (const share of candidates) {
      let want = roundedShare(share.group.priority, pool, total);
      if (share.group.max !== 0) want = Math.min(want, share.group.max);
      if (want < share.group.min) continue;
      share.want = want;
      left -= want;
      filled.push(share);
    }
    if (filled.length === 0) break;
    for (const share of filled) {
      share.served = true;
      const taken = takeSoldiers(world, defs, share, records, claimed);
      commands.push(...taken.commands);
      formOrAttack(world, share.group, taken.band, attackGroups);
    }
  }

  // Pass two: the rest, when their share of the whole priority pool fills their cap to at least their
  // min (an uncapped group only with no min), sized off their share among themselves of the men the
  // first pass left, and never more than the group may still take.
  const pooled = shares.reduce((sum, s) => sum + s.group.priority, 0);
  const rest = shares.filter((s) => {
    if (s.served) return false;
    const { min, max, priority } = s.group;
    const fill = max === 0 || pooled === 0 ? 0 : roundedShare(priority * max, 1, pooled);
    return min <= fill;
  });
  const total = rest.reduce((sum, s) => sum + s.group.priority, 0);
  for (const share of rest) {
    let want = roundedShare(share.group.priority, left, total);
    if (share.group.max !== 0) want = Math.min(want, share.group.max);
    if (want < share.group.min) continue;
    share.want = Math.min(want, eligible(world, share.group, records, claimed).length);
    if (share.want < share.group.min) continue;
    share.served = true;
    const taken = takeSoldiers(world, defs, share, records, claimed);
    commands.push(...taken.commands);
    formOrAttack(world, share.group, taken.band, attackGroups);
  }

  // A shrinking or unfilled task releases its previous men. Only actual allocations are claims;
  // autonomous planning may use the remainder when the map has no fallback position.
  for (const record of records) {
    if (claimed.has(record.entity)) continue;
    record.task = null;
    record.onDefault = defaultPosition !== null && !fighting(world, record.entity);
  }
  return commands;
}

/** The listed men of `members` join `group`, whose task they serve whatever the shares; a man switched
 *  onto it gets its stance. */
function keepMembers(
  world: World,
  defs: readonly MapAiTask[],
  group: TaskGroup,
  members: readonly Entity[],
  records: MapAiSoldierRecord[],
  claimed: Set<Entity>,
): { kept: number; commands: PlayerCommand[] } {
  const lead = group.tasks[0];
  const def = lead === undefined ? undefined : defs[lead];
  if (lead === undefined || def === undefined || !isSoldierTask(def)) return { kept: 0, commands: [] };
  const held = new Set(members);
  const commands: PlayerCommand[] = [];
  let kept = 0;
  for (const record of records) {
    if (!held.has(record.entity) || claimed.has(record.entity)) continue;
    claimed.add(record.entity);
    kept++;
    if (record.task !== lead) {
      record.task = lead;
      commands.push(...taskStanceOrder(world, record.entity, stanceOf(def)));
    }
    record.onDefault = false;
  }
  return { kept, commands };
}

const stanceOf = (def: SoldierTask): number => (def.kind === 'defend' ? DEFEND_STANCE : def.stance);

/** `priority / total` of `left`, rounded half up in integers. */
function roundedShare(priority: number, left: number, total: number): number {
  return Math.floor((2 * priority * left + total) / (2 * total));
}

/** The listed men a group may still take: the unclaimed, and for a striking band no hero. */
function eligible(
  world: World,
  group: TaskGroup,
  records: readonly MapAiSoldierRecord[],
  claimed: ReadonlySet<Entity>,
): MapAiSoldierRecord[] {
  return records.filter(
    (r) => !claimed.has(r.entity) && !(isStrikeKind(group.kind) && isHero(world, r.entity)),
  );
}

/** The `want` eligible men nearest the group's point join it, and come back as the band it took this
 *  pass: a man already on the task is preferred by the rank penalty, and only a man switched onto the
 *  task gets a fresh stance order. */
function takeSoldiers(
  world: World,
  defs: readonly MapAiTask[],
  share: GroupShare,
  records: MapAiSoldierRecord[],
  claimed: Set<Entity>,
): { commands: PlayerCommand[]; band: MapAiSoldierRecord[] } {
  const { group } = share;
  const lead = group.tasks[0];
  const leadDef = lead === undefined ? undefined : defs[lead];
  if (lead === undefined || leadDef === undefined || !isSoldierTask(leadDef))
    return { commands: [], band: [] };
  const ranked: Array<{ record: MapAiSoldierRecord; rank: number }> = [];
  const eligibleRecords = eligible(world, group, records, claimed);
  for (let i = 0; i < eligibleRecords.length; i++) {
    const record = eligibleRecords[i] as MapAiSoldierRecord;
    const at = pointOf(world, record.entity);
    let rank = hexDistanceBetween(at.hx, at.hy, group.hx, group.hy);
    if (groupOf(defs, [group], record) === null) rank += RANK_PENALTY;
    if (world.tryGet(record.entity, Equipment)?.weapon == null) rank += RANK_PENALTY;
    if (!wearsArmor(world, record.entity)) rank += RANK_PENALTY;
    ranked.push({ record, rank });
  }
  // Ascending rank; the list is ascending by entity id already, and the sort is stable.
  ranked.sort((a, b) => a.rank - b.rank);
  const commands: PlayerCommand[] = [];
  const band: MapAiSoldierRecord[] = [];
  for (const { record } of ranked.slice(0, share.want)) {
    claimed.add(record.entity);
    band.push(record);
    if (groupOf(defs, [group], record) === null) {
      record.task = lead;
      commands.push(...taskStanceOrder(world, record.entity, stanceOf(leadDef)));
    }
    record.onDefault = false;
  }
  return { commands, band };
}

/** A stance order, unless the man already holds that stance or the script named no real one. The
 *  guard stance is issued on arrival instead, since this build anchors it where the man stands. */
function taskStanceOrder(world: World, e: Entity, mode: number): PlayerCommand[] {
  return !isMilitaryMode(mode) || mode === DEFEND_STANCE ? [] : stanceOrder(world, e, mode);
}

/**
 * Judge the band a striking group took this pass: enough of it at the target keeps the attack on; a
 * band too scattered around its foremost man falls back to regroup at the rally point, tightly,
 * before it goes in again. The thresholds are stricter while regrouping.
 */
function formOrAttack(
  world: World,
  group: TaskGroup,
  band: readonly MapAiSoldierRecord[],
  attackGroups: MapAiAttackGroupRecord[],
): void {
  if (!isStrikeKind(group.kind) || group.rally === null) return;
  const lead = group.tasks[0];
  if (lead === undefined) return;
  let state = attackGroups.find((g) => g.task === lead);
  if (state === undefined) {
    state = { task: lead, regrouping: false, range: 0 };
    attackGroups.push(state);
    attackGroups.sort((a, b) => a.task - b.task);
  }
  const n = band.length;
  const near = state.regrouping ? Math.floor(n / 2) : Math.floor(n / 3);
  const spread = state.regrouping ? 2 * n : 3 * n;
  state.regrouping = false;
  if (n < 2) return;
  let atTarget = 0;
  for (const r of band) {
    const at = pointOf(world, r.entity);
    if (hexDistanceBetween(at.hx, at.hy, group.hx, group.hy) <= group.range) atTarget++;
  }
  if (atTarget >= near) return;
  let foremost: HalfCellNode | null = null;
  let closest = Number.POSITIVE_INFINITY;
  for (const r of band) {
    const at = pointOf(world, r.entity);
    const d = hexDistanceBetween(group.hx, group.hy, at.hx, at.hy);
    if (d < closest) {
      closest = d;
      foremost = at;
    }
  }
  if (foremost === null) return;
  let together = 0;
  for (const r of band) {
    const at = pointOf(world, r.entity);
    if (hexDistanceBetween(at.hx, at.hy, foremost.hx, foremost.hy) <= spread) together++;
  }
  if (together < near) {
    state.regrouping = true;
    state.range = Math.floor(n / 3);
  }
}

/** Whether a listed man's order still sends him at a house his task let go of when a map script made it
 *  indestructible. The order never ends by itself, as nothing fells the house. */
export function aimedAtDroppedHouse(
  world: World,
  { defs, groups }: SoldierTurn,
  record: MapAiSoldierRecord,
): boolean {
  const aimed = world.tryGet(record.entity, AttackOrder)?.target;
  if (aimed === undefined || !isIndestructible(world, aimed)) return false;
  const held = groupOf(defs, groups, record)?.target ?? null;
  return held !== null && held !== aimed;
}

/**
 * One turn of orders for the listed men: a Defend post's man walks back to within half the range of
 * his post and guards there; a patrol's man walks on to within reach of its point; an Attack band's man
 * goes for the enemy house on the target, else within half the range of the target, an `attackPlayer`
 * band's man for its target, or he gathers at the rally point while the band regroups. A man fighting
 * or still walking an order out is left to it, unless he is among the `reassigned`.
 */
export function workOrders(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  seat: number,
  { defs, groups, records, attackGroups, defaultPosition }: SoldierTurn,
  reassigned: ReadonlySet<Entity>,
): PlayerCommand[] {
  const commands: PlayerCommand[] = [];
  // The house on each Attack target, resolved once per turn rather than once per man.
  const houses = new Map<TaskGroup, Entity | null>();
  for (let i = 0; i < records.length; i++) {
    const record = records[i] as MapAiSoldierRecord;
    const e = record.entity;
    if (!reassigned.has(e) && (fighting(world, e) || isTravelling(world, e))) continue;
    if (record.onDefault) {
      if (defaultPosition !== null) commands.push(...holdPost(world, terrain, e, defaultPosition));
      continue;
    }
    const group = groupOf(defs, groups, record);
    if (group === null) continue;
    if (group.kind === 'defend') {
      commands.push(...holdPost(world, terrain, e, { hx: group.hx, hy: group.hy, range: group.range }));
      continue;
    }
    const at = pointOf(world, e);
    // A patrol's man walks on to his point, a gathering landing's to the rally point.
    if (group.kind === 'patrol' || (group.kind === 'landing' && group.members === null)) {
      if (hexDistanceBetween(at.hx, at.hy, group.hx, group.hy) > group.range)
        commands.push(...attackMove(terrain, e, group));
      continue;
    }
    const state = attackGroups.find((g) => g.task === group.tasks[0]);
    if (state?.regrouping && group.rally !== null) {
      if (hexDistanceBetween(at.hx, at.hy, group.rally.hx, group.rally.hy) > state.range) {
        commands.push(...attackMove(terrain, e, group.rally));
      }
      continue;
    }
    let house = houses.get(group);
    if (house === undefined) {
      house = group.target ?? enemyHouseAt(world, ctx, terrain, seat, group);
      houses.set(group, house);
    }
    if (house !== null) {
      // Owner rule: an assault, which turns aside to first-tier enemies on the way; the original orders it
      // plainly.
      if (world.tryGet(e, AttackOrder)?.target !== house)
        commands.push({ kind: 'attackUnit', entity: e, target: house, assault: true });
      continue;
    }
    if (hexDistanceBetween(at.hx, at.hy, group.hx, group.hy) > Math.floor(group.range / 2)) {
      commands.push(...attackMove(terrain, e, group));
    }
  }
  return commands;
}

/** Walk back to the post when past the slack and past half its range, else guard where he stands. */
function holdPost(
  world: World,
  terrain: TerrainGraph,
  e: Entity,
  post: MapAiDefaultPosition,
): PlayerCommand[] {
  const at = pointOf(world, e);
  const d = hexDistanceBetween(at.hx, at.hy, post.hx, post.hy);
  if (d > DEFEND_SLACK && d >= Math.floor(post.range / 2)) return attackMove(terrain, e, post);
  return stanceOrder(world, e, DEFEND_STANCE);
}

/** An attack-move onto the point, clamped to the map, so the man fights what he meets on the way. */
function attackMove(terrain: TerrainGraph, e: Entity, to: { hx: number; hy: number }): PlayerCommand[] {
  const { x, y } = terrain.coordsOf(terrain.nodeAtClamped(to.hx, to.hy));
  return [{ kind: 'attackMoveUnit', entity: e, x, y }];
}

/** The enemy building standing on the group's target point, or null. */
function enemyHouseAt(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  seat: number,
  group: TaskGroup,
): Entity | null {
  if (!terrain.inBounds(group.hx, group.hy)) return null;
  const target = terrain.nodeAt(group.hx, group.hy);
  let best: Entity | null = null;
  for (const e of world.query(Building, Owner, Position)) {
    if (diplomacyStance(world, seat, world.get(e, Owner).player) !== 'enemy') continue;
    const at = pointOf(world, e);
    const cells = houseFootprintOf(ctx.content, world.get(e, Building))?.blocked ?? [];
    const body = translatedCells(terrain, cells, at.hx, at.hy);
    if (body.includes(target) || (at.hx === group.hx && at.hy === group.hy)) {
      if (best === null || e < best) best = e;
    }
  }
  return best;
}

function fighting(world: World, e: Entity): boolean {
  return world.has(e, Engagement) || world.has(e, AttackOrder);
}

function pointOf(world: World, e: Entity): HalfCellNode {
  const at = world.get(e, Position);
  return nodeOfPosition(at.x, at.y);
}
