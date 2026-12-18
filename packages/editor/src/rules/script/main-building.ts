import type { Seat } from '@open-northland/data';
import {
  clipText,
  type Folder,
  GroupId,
  MAX_LABEL_CHARS,
  type Rule,
  type RuleId,
  type ScriptDocument,
  type Unit,
  type UnitId,
} from '@open-northland/map-format';
import { freeIds } from '../../model/index.js';
import { headquartersOf } from '../../players/start-units.js';
import type { HeadquartersTest } from '../../players/starts.js';
import { deleteFromScript } from './delete.js';
import { groupMembers, joinGroup, leaveGroup } from './groups.js';
import { sameRule } from './references.js';
import { type RuleRefusal, ruleIds } from './rules.js';
import { addGroup } from './things.js';
import { scriptIndex } from './used-by.js';

// „Główny budynek” writes, for each seat it names, a rule that loses the seat once the group holding its
// building is gone, and on a scenario one more that wins the human seat once every rival's rule fired.

/** A seat and the building whose fall loses it; any seat's building, so seats that share one fall
 *  together. */
export interface MainBuilding {
  readonly seat: Seat;
  readonly unit: UnitId;
}

/** The seats a main building ending names, in seat order, and on a scenario the human seat that wins
 *  once every rival with a building lost; a skirmish names no winner, the game's last-one-standing rule
 *  does. */
export interface MainBuildingSeats {
  readonly seats: readonly Seat[];
  readonly winner: { readonly human: Seat; readonly rivals: readonly Seat[] } | null;
}

/** A building taken out of its group, of other units or of each seat's own, into one the ending watches. */
export interface MovedBuilding {
  readonly unit: UnitId;
  readonly from: GroupId;
}

/** The script with the groups of the ending's buildings, the folder's rules in order, and what moved. */
export interface MainBuildingPlan {
  readonly script: ScriptDocument;
  readonly rules: readonly Rule[];
  readonly moved: readonly MovedBuilding[];
}

/** Why the ending's rules are not written: a rule's (`RuleRefusal`), or a full list of groups. */
export type MainBuildingRefusal = RuleRefusal | 'groupsFull';

/** A rule of the ending that loses `seat` once group `group` has no member. */
interface LossRule {
  readonly rule: RuleId;
  readonly seat: Seat;
  readonly group: GroupId;
}

/** The rule that wins `human` once each rule of `after` last held. */
interface WinRule {
  readonly rule: RuleId;
  readonly human: Seat;
  readonly after: readonly RuleId[];
}

/** The ending's rules as a folder holds them. */
interface MainBuildingRules {
  readonly losses: readonly LossRule[];
  readonly win: WinRule | null;
}

const lossRule = ({ rule, seat, group }: LossRule): Rule => ({
  id: rule,
  active: true,
  require: 'all',
  conditions: [{ kind: 'groupGone', group }],
  actions: [{ kind: 'loseMatch', seat }],
});

const winRule = ({ rule, human, after }: WinRule): Rule => ({
  id: rule,
  active: true,
  require: 'all',
  conditions: after.map((id) => ({ kind: 'ruleLastHeld', rule: id })),
  actions: [{ kind: 'winMatch', seat: human }],
});

/** The rules of `folder` read as the ending's: loss rules, then at most one win rule waiting for some
 *  of them, or none where no seat has a building; null where any rule is not what the ending writes. */
function readRules(folder: Folder): MainBuildingRules | null {
  if (folder.rules.length === 0) return { losses: [], win: null };
  const last = folder.rules.at(-1);
  const winning = last?.actions[0]?.kind === 'winMatch' ? last : undefined;
  const losses: LossRule[] = [];
  for (const rule of winning === undefined ? folder.rules : folder.rules.slice(0, -1)) {
    const [condition] = rule.conditions;
    const [action] = rule.actions;
    if (condition?.kind !== 'groupGone' || action?.kind !== 'loseMatch') return null;
    // An untagged group is no group the ending makes.
    const group = GroupId.safeParse(condition.group);
    if (!group.success || typeof action.seat !== 'number') return null;
    const loss = { rule: rule.id, seat: action.seat, group: group.data };
    if (!sameRule(lossRule(loss), rule)) return null;
    losses.push(loss);
  }
  if (losses.length === 0) return null;
  if (winning === undefined) return { losses, win: null };
  const [action] = winning.actions;
  const after = winning.conditions.flatMap((line) => (line.kind === 'ruleLastHeld' ? [line.rule] : []));
  const human = action?.kind === 'winMatch' ? action.seat : null;
  const known = new Set(losses.map((loss) => loss.rule));
  if (typeof human !== 'number' || after.some((id) => id === null || !known.has(id))) return null;
  const win = { rule: winning.id, human, after: after.filter((id) => id !== null) };
  return sameRule(winRule(win), winning) ? { losses, win } : null;
}

/** The buildings the rules of `folder` watch, per loss rule its seat's where its group holds one, or
 *  null where the folder is not the ending's: a rule changed, or a group of other units or another kind. */
export function readMainBuildings(folder: Folder, script: ScriptDocument): MainBuilding[] | null {
  const rules = readRules(folder);
  if (rules === null) return null;
  const members = groupMembers(script.units);
  const buildings: MainBuilding[] = [];
  for (const { seat, group } of rules.losses) {
    const held = members.get(group) ?? [];
    const kind = script.groups.find((each) => each.id === group)?.kind;
    if (kind !== 'buildings' || held.length > 1) return null;
    const [unit] = held;
    // A group without a member: the building is gone, and the seat has none.
    if (unit !== undefined) buildings.push({ seat, unit: unit.id });
  }
  return buildings;
}

/** Per seat `players` names, in seat order, the first building of `buildings` for it that stands on the
 *  map. */
export function mainBuildingsFor(
  script: ScriptDocument,
  players: MainBuildingSeats,
  buildings: readonly MainBuilding[],
): MainBuilding[] {
  const standing = new Set(script.units.filter((unit) => unit.kind === 'building').map((unit) => unit.id));
  return players.seats.flatMap((seat) => {
    const chosen = buildings.find((each) => each.seat === seat && standing.has(each.unit));
    return chosen === undefined ? [] : [{ seat, unit: chosen.unit }];
  });
}

/** `chosen` for the seats of `players` it gives a standing building, and each other seat's first
 *  headquarters, where it has one, but for a seat of `decided`, which the author left without one: the
 *  buildings a main building ending starts from. */
export function defaultMainBuildings(
  script: ScriptDocument,
  players: MainBuildingSeats,
  isHeadquarters: HeadquartersTest,
  chosen: readonly MainBuilding[] = [],
  decided: readonly Seat[] = [],
): MainBuilding[] {
  const kept = mainBuildingsFor(script, players, chosen);
  return players.seats.flatMap((seat) => {
    const headquarters = decided.includes(seat)
      ? undefined
      : headquartersOf(script.units, seat, isHeadquarters);
    const unit = kept.find((each) => each.seat === seat)?.unit ?? headquarters?.id;
    return unit === undefined ? [] : [{ seat, unit }];
  });
}

/**
 * The ending of `buildings` written: each building's group, the rules in seat order, the win rule last.
 * A building alone in a group of buildings for the whole map is watched through it, as is the last
 * chosen one of a group the others left. Any other goes into the group the seat's rule in `own`
 * watched, where nothing outside `own` names that group, it carries no trades and it is empty or holds
 * only the seat's last building under the name `groupLabel` gives; or else into a new group of that
 * name for its first seat. A building that leaves a group of other units, or one of each seat's own,
 * is `moved`. `own`, the ending's folder as it stands, gives its rules' ids to the rules of the same
 * seats, and a group named so for a seat it no longer watches goes, its building leaving it, where it
 * could be reused. Without `groupLabel` a new group is unnamed and no group goes.
 */
export function planMainBuildings(
  script: ScriptDocument,
  players: MainBuildingSeats,
  buildings: readonly MainBuilding[],
  own: Folder | undefined,
  groupLabel?: (seat: Seat) => string,
): MainBuildingPlan | { readonly refused: MainBuildingRefusal } {
  const old = own === undefined ? null : readRules(own);
  const members = groupMembers(script.units);
  const count = new Map([...members].map(([group, held]) => [group, held.length]));
  const unitOf = new Map(script.units.map((unit) => [unit.id, unit]));
  const groupOf = new Map(script.groups.map((group) => [group.id, group]));
  const ownRules = new Set(own?.rules.map((rule) => rule.id));
  const index = scriptIndex({ script });
  const labelOf = (seat: Seat): string | undefined =>
    groupLabel === undefined ? undefined : clipText(groupLabel(seat), MAX_LABEL_CHARS);
  const namedElsewhere = (group: GroupId): boolean =>
    index
      .usesOf(group)
      .some((use) => (use.where === 'line' || use.where === 'objective' ? !ownRules.has(use.rule) : true));
  // A group of each seat's own is many groups in play, and a rule of no seat cannot watch them.
  const watchable = (id: GroupId): boolean => {
    const group = groupOf.get(id);
    return group?.kind === 'buildings' && group.perSeat !== true;
  };
  const groupOfUnit = (unit: Unit): GroupId | undefined => ('group' in unit ? unit.group : undefined);
  const alone = (unit: Unit): GroupId | undefined => {
    const group = groupOfUnit(unit);
    return group !== undefined && count.get(group) === 1 && watchable(group) ? group : undefined;
  };
  const reusable = (seat: Seat, id: GroupId): boolean => {
    const group = groupOf.get(id);
    if (group?.kind !== 'buildings' || group.perSeat === true || group.trades !== undefined) return false;
    const held = count.get(id) ?? 0;
    const ownName = held === 1 && group.label !== undefined && group.label === labelOf(seat);
    return !namedElsewhere(id) && (held === 0 || ownName);
  };

  const units = [...new Set(buildings.map((each) => each.unit))];
  const watched = new Map<UnitId, GroupId>();
  for (const id of units) {
    const unit = unitOf.get(id);
    const group = unit === undefined ? undefined : alone(unit);
    if (group !== undefined) watched.set(id, group);
  }
  const taken = new Set(watched.values());
  let next = script;
  const moved: MovedBuilding[] = [];
  const watch = (id: UnitId, group: GroupId): void => {
    watched.set(id, group);
    taken.add(group);
  };
  /** `unit` into `group`, out of the group it was in. */
  const join = (unit: Unit, group: GroupId): void => {
    const from = groupOfUnit(unit);
    if (from !== undefined) {
      moved.push({ unit: unit.id, from });
      count.set(from, (count.get(from) ?? 1) - 1);
    }
    next = joinGroup(next, unit.id, group).script;
    count.set(group, (count.get(group) ?? 0) + 1);
    watch(unit.id, group);
  };
  for (const id of units) {
    const unit = unitOf.get(id);
    if (unit === undefined || watched.has(id)) continue;
    // The others of its group left for groups of their own: the last stays where it is.
    const left = alone(unit);
    if (left !== undefined && !taken.has(left)) {
      watch(id, left);
      continue;
    }
    const seats = buildings.filter((each) => each.unit === id).map((each) => each.seat);
    const reused = old?.losses.find(
      ({ seat, group }) => seats.includes(seat) && !taken.has(group) && reusable(seat, group),
    )?.group;
    if (reused !== undefined) {
      const [last] = members.get(reused) ?? [];
      if (last !== undefined) {
        next = leaveGroup(next, last.id).script;
        count.set(reused, 0);
      }
      join(unit, reused);
      continue;
    }
    const [first] = seats;
    const made = addGroup(next, 'buildings', first === undefined ? undefined : labelOf(first));
    if (made.id === null) return { refused: made.refused === 'noFreeId' ? 'noFreeId' : 'groupsFull' };
    next = made.script;
    join(unit, made.id);
  }
  const dropped = new Set<GroupId>();
  for (const { seat, group } of old?.losses ?? []) {
    const label = labelOf(seat);
    const own = label !== undefined && groupOf.get(group)?.label === label;
    if (!own || taken.has(group) || dropped.has(group) || !reusable(seat, group)) continue;
    next = deleteFromScript(next, group).script;
    dropped.add(group);
  }

  const kept = (seat: Seat): RuleId | undefined => old?.losses.find((loss) => loss.seat === seat)?.rule;
  const rivals = players.winner?.rivals ?? [];
  const wins = players.winner !== null && buildings.some((each) => rivals.includes(each.seat));
  const needed = buildings.filter((each) => kept(each.seat) === undefined).length;
  const winId = wins ? old?.win?.rule : undefined;
  const fresh = freeIds('r', ruleIds(script), needed + (wins && winId === undefined ? 1 : 0));
  if (fresh === null) return { refused: 'noFreeId' };
  const losses = buildings.flatMap(({ seat, unit }) => {
    const group = watched.get(unit);
    const rule = kept(seat) ?? fresh.shift();
    return group === undefined || rule === undefined ? [] : [{ rule, seat, group }];
  });
  const rules = losses.map(lossRule);
  const human = players.winner?.human;
  const win = winId ?? fresh.shift();
  if (wins && human !== undefined && win !== undefined) {
    const after = losses.filter((loss) => rivals.includes(loss.seat)).map((loss) => loss.rule);
    rules.push(winRule({ rule: win, human, after }));
  }
  return { script: next, rules, moved };
}
