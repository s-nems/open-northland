import { EQUIP_MISC_PLACES, type EquipCategory, MISSION_SPAWN_HUMANS } from '@open-northland/data';
import {
  type GoalLine,
  type GroupId,
  MAX_LIST_ENTRIES,
  type MetaDocument,
  PERSON_EQUIPMENT_SLOTS,
  type PersonEquipment,
  type ResultLine,
  type Rule,
  type RuleId,
  type ScriptDocument,
  storedIn,
  type TypedResult,
} from '@open-northland/data/map-format';
import type { EquipmentPlace } from '../../objects/equipment.js';
import { ONE_PERSON } from '../catalogue.js';
import { type RuleStep, ruleStep, type ScriptEdit } from './edit.js';
import { ruleEdit, ruleOf, withRule } from './rules.js';
import { addGroup, type ThingRefusal } from './things.js';

/**
 * The lines that give a seat people, one person (`SetHuman`) or a count of them (`SetHumanX`), read as
 * one line with a count, and the equip lines (`EquipHumans`) right after one that give its own group
 * goods, read as that line's equipment.
 */
export type PeopleLine = Extract<TypedResult, { readonly op: 'SetHuman' | 'SetHumanX' }>;

/** The picker's entry of people, and the line it writes: one person, whose count the author changes. */
export const PEOPLE_ENTRY = 'SetHumanX';
export const PEOPLE_WRITTEN = 'SetHuman';
/** The field a line that gives people reads its count in, which one person's line only implies. */
export const COUNT_FIELD = 'amount';
/** The sentence's slot of the goods the equip lines folded into a line that gives people hand out. */
export const EQUIPMENT_FIELD = 'equipment';
/** The fewest and the most people one line gives: the game places no more than its cap. */
export const PEOPLE_COUNT = { min: ONE_PERSON, max: MISSION_SPAWN_HUMANS } as const;
const NO_GROUP = 'untagged';
const EQUIP = 'EquipHumans';
const GROUP_FIELD = 'people';
const STEP: RuleStep = 'equipment';

export function isPeopleLine(line: GoalLine | ResultLine): line is PeopleLine {
  return line.op === 'SetHuman' || line.op === 'SetHumanX';
}

/** How many people `line` gives: one, or its count; null while the count is unfilled. */
export function peopleCount(line: PeopleLine): number | null {
  return line.op === 'SetHuman' ? ONE_PERSON : line.amount;
}

/**
 * `line` giving `amount` people: the very line while it gives that many already, so a map's line keeps
 * its form until the author changes the count; else one person's line for one and the counted line
 * above, every other field kept.
 */
export function countedPeople(line: PeopleLine, amount: number): PeopleLine {
  if (peopleCount(line) === amount) return line;
  const { player, tribe, job, point, people, behaviour } = line;
  const fields = { player, tribe, job, point, people, behaviour };
  return amount === ONE_PERSON ? { op: 'SetHuman', ...fields } : { op: 'SetHumanX', ...fields, amount };
}

/** The group the people of `line` join, or null for none of their own: unfilled, or everyone never
 *  given a group. */
export function peopleGroup(line: PeopleLine): GroupId | null {
  return line.people === null || line.people === NO_GROUP ? null : line.people;
}

/** Whether `line` gives a good to group `group`. */
const equips = (line: ResultLine | undefined, group: GroupId): boolean =>
  line?.op === EQUIP && line.people === group && line.good !== null;

/** The lines that put people into a group, by the field naming it, beside the lines that give people. */
const FILLS: ReadonlySet<string> = new Set([
  'SetHuman',
  'SetHumanX',
  'ChangeHumanObjectIdInArea',
  'ChangeMissionIdOfHumanInRange',
  'ChangeMissionIdOfPlayer',
]);

/** A group a line names in its people field, never everyone without a group. */
function namedGroup(line: ResultLine): GroupId | null {
  const group = storedIn(line, GROUP_FIELD);
  return typeof group === 'string' && group !== NO_GROUP ? (group as GroupId) : null;
}

/** How a script reaches a group of people: the lines that put people into it, whether they all give
 *  people, the equip lines that give it goods, and how many of those follow a line that gives people. */
interface Reach {
  fills: number;
  peopleOnly: boolean;
  equipped: number;
  following: number;
}

const owned = new WeakMap<ScriptDocument, ReadonlySet<GroupId>>();
/** No group: where nothing tells which groups are a line's own, no equip line reads as equipment. */
export const NO_OWN_GROUPS: ReadonlySet<GroupId> = new Set();

/**
 * The groups whose equip lines are the equipment of a line that gives people: groups of one line
 * alone, which gives them their people, every equip line of the group following it. A group a person
 * placed on the map, a computer's task or another line also puts people into, or another line equips,
 * is shared, and its equip lines stay lines of their own. Its cost is a pass over the units, the
 * computer seats and every rule's actions, once a script.
 */
export function ownGroups(script: ScriptDocument): ReadonlySet<GroupId> {
  const known = owned.get(script);
  if (known !== undefined) return known;
  const shared = new Set<GroupId>();
  for (const unit of script.units) if ('group' in unit && unit.group !== undefined) shared.add(unit.group);
  for (const seat of script.computer)
    for (const task of seat.tasks)
      if (task.kind === 'createCreatures' && task.group !== undefined) shared.add(task.group);
  const reach = new Map<GroupId, Reach>();
  const of = (group: GroupId): Reach => {
    const held = reach.get(group) ?? { fills: 0, peopleOnly: true, equipped: 0, following: 0 };
    reach.set(group, held);
    return held;
  };
  for (const folder of script.folders) {
    for (const { actions } of folder.rules) {
      for (const [at, line] of actions.entries()) {
        const group = namedGroup(line);
        if (group === null) continue;
        if (line.op === EQUIP) of(group).equipped += 1;
        if (!FILLS.has(line.op)) continue;
        const held = of(group);
        held.fills += 1;
        if (!isPeopleLine(line)) held.peopleOnly = false;
        else for (let next = at + 1; equips(actions[next], group); next++) held.following += 1;
      }
    }
  }
  const own = new Set(
    [...reach]
      .filter(([group, { fills, peopleOnly, equipped, following }]) => {
        return !shared.has(group) && fills === 1 && peopleOnly && equipped === following;
      })
      .map(([group]) => group),
  );
  owned.set(script, own);
  return own;
}

/**
 * How many lines after line `index` of `actions` are the equipment of a line that gives people: the
 * equip lines right after it that give its group goods, where the group is one of `own`
 * ({@link ownGroups}). Any other line has none.
 */
export function equipLinesAfter(
  actions: readonly ResultLine[],
  index: number,
  own: ReadonlySet<GroupId>,
): number {
  const first = actions[index];
  if (first === undefined || first.op === 'raw' || !isPeopleLine(first)) return 0;
  const group = peopleGroup(first);
  if (group === null || !own.has(group)) return 0;
  let count = 0;
  while (equips(actions[index + 1 + count], group)) count += 1;
  return count;
}

/** The goods the equipment of the line that gives people at `index` of `actions` hands out, in order. */
export function equipmentOf(
  actions: readonly ResultLine[],
  index: number,
  own: ReadonlySet<GroupId>,
): readonly string[] {
  return actions
    .slice(index + 1, index + 1 + equipLinesAfter(actions, index, own))
    .flatMap((line) => (line.op === EQUIP && line.good !== null ? [line.good] : []));
}

/** Whether a line that gives people offers its equipment: `offered`; `none` for people of no job yet or
 *  of a job that holds nothing (a woman, a child); `refused` on a map that says it is a converted
 *  original, where the game refuses the equip lines as every result of ours. */
export type EquipmentOffer = 'offered' | 'none' | 'refused';

/** {@link EquipmentOffer} of `line` on the map of `meta`, `holds` telling whether a job holds any good. */
export function equipmentOffer(
  meta: Pick<MetaDocument, 'origin'>,
  line: PeopleLine,
  holds: (job: string) => boolean,
): EquipmentOffer {
  if (line.job === null || !holds(line.job)) return 'none';
  return meta.origin.kind === 'original' ? 'refused' : 'offered';
}

/** The slot of a person's equipment a good fills, by the content; undefined for a good no slot takes. */
export type GoodSlotOf = (good: string) => EquipCategory | undefined;

const SLOTS: ReadonlySet<string> = new Set(PERSON_EQUIPMENT_SLOTS);
type Slot = (typeof PERSON_EQUIPMENT_SLOTS)[number];
const isSlot = (category: EquipCategory | undefined): category is Slot =>
  category !== undefined && SLOTS.has(category);

/** Where each of `goods` lands on a person, in the order the game gives them: its slot, a carried
 *  place counted from 0, or none for a good no place takes (a weapon, a good of no slot, a carried
 *  good past the places). */
function placesOf(goods: readonly string[], slotOf: GoodSlotOf): readonly (EquipmentPlace | null)[] {
  let carried = 0;
  return goods.map((good) => {
    const category = slotOf(good);
    if (isSlot(category)) return category;
    if (category !== 'misc' || carried >= EQUIP_MISC_PLACES) return null;
    carried += 1;
    return carried - 1;
  });
}

/** A line's equipment as a placed person holds goods, and the goods it hands out that no place of a
 *  placed person takes. */
export interface Outfit {
  readonly equipment: PersonEquipment | undefined;
  readonly others: readonly string[];
}

/** `goods` as the places they fill: a later good of a slot takes the slot from an earlier one, and the
 *  carried goods fill the places from the first. */
export function outfitOf(goods: readonly string[], slotOf: GoodSlotOf): Outfit {
  const slots: Partial<Record<Slot, string>> = {};
  const misc: string[] = [];
  const others: string[] = [];
  for (const [at, place] of placesOf(goods, slotOf).entries()) {
    const good = goods[at];
    if (good === undefined) continue;
    if (place === null) others.push(good);
    else if (typeof place === 'number') misc.push(good);
    else slots[place] = good;
  }
  const equipment: PersonEquipment = { ...slots, ...(misc.length === 0 ? {} : { misc }) };
  return { equipment: Object.keys(equipment).length === 0 ? undefined : equipment, others };
}

/**
 * `goods` with `good` at `place`, or nothing there for null, every other good kept in its order: the
 * good that fills the place now gives way to it where it stands, a slot's earlier goods kept; a slot
 * emptied loses every good of it; a carried good taken out lets the later ones close up; a good of a
 * place none fills follows the others.
 */
export function equippedWith(
  goods: readonly string[],
  place: EquipmentPlace,
  good: string | null,
  slotOf: GoodSlotOf,
): readonly string[] {
  const places = placesOf(goods, slotOf);
  const at = places.lastIndexOf(place);
  if (good === null)
    return goods.filter((_, each) => (typeof place === 'number' ? each !== at : places[each] !== place));
  if (at < 0) return [...goods, good];
  return goods.map((held, each) => (each === at ? good : held));
}

/** `goods` without those no place of a placed person takes. */
export function placedGoods(goods: readonly string[], slotOf: GoodSlotOf): readonly string[] {
  const places = placesOf(goods, slotOf);
  return goods.filter((_, at) => places[at] !== null);
}

/** The line that gives people at `index` of rule `rule`, and the equip lines folded into it. */
function peopleRow(
  rule: Rule,
  index: number,
  own: ReadonlySet<GroupId>,
): { readonly line: PeopleLine; readonly equips: number } {
  const line = rule.actions[index];
  if (line === undefined || line.op === 'raw' || !isPeopleLine(line))
    throw new Error(`rules: the action ${index} of ${rule.id} gives no people`);
  return { line, equips: equipLinesAfter(rule.actions, index, own) };
}

/** The line that gives people at `index` of rule `rule` and its equipment, its people and its goods
 *  going to group `group` instead. */
export function regroupedPeopleRow(
  rule: Rule,
  index: number,
  own: ReadonlySet<GroupId>,
  group: GroupId,
): ResultLine[] {
  const { line, equips } = peopleRow(rule, index, own);
  const equipment = rule.actions
    .slice(index + 1, index + 1 + equips)
    .map((each): ResultLine => (each.op === EQUIP ? { ...each, people: group } : each));
  return [{ ...line, people: group }, ...equipment];
}

/** An edit of the equipment of a line that gives people, or why it left the script as it was: the
 *  new group it needed was refused, the rule holds as many lines as it takes, or the line's group is
 *  shared, so equip lines would reach other people too. */
export type EquipmentEdit = ScriptEdit & { readonly refused: ThingRefusal | 'shared' | null };

const refusedEdit = (script: ScriptDocument, refused: ThingRefusal | 'shared'): EquipmentEdit => ({
  ...ruleEdit(script, script, ruleStep(STEP)),
  refused,
});

/** `script` with the line that gives people at `index` of rule `id` joining group `group`, followed by
 *  one equip line of that group per good of `goods` in place of its equipment. */
function withEquipment(
  script: ScriptDocument,
  base: ScriptDocument,
  id: RuleId,
  index: number,
  group: GroupId,
  goods: readonly string[],
): EquipmentEdit {
  const rule = ruleOf(script, id);
  const { line, equips } = peopleRow(rule, index, ownGroups(script));
  const given = goods.map((good): ResultLine => ({ op: EQUIP, people: group, good }));
  const actions = [
    ...rule.actions.slice(0, index),
    { ...line, people: group },
    ...given,
    ...rule.actions.slice(index + 1 + equips),
  ];
  if (actions.length > MAX_LIST_ENTRIES) return refusedEdit(base, 'listFull');
  const next = withRule(script, id, () => ({ ...rule, actions }));
  return { ...ruleEdit(base, next, ruleStep(STEP)), refused: null };
}

/**
 * Rule `id` with the line that gives people at `index` handing out `goods`, one equip line a good
 * right after it, in place of its equipment; none takes the equipment away. A line whose people join
 * no group of their own first joins a new group named `label`, in the same step: an equip line gives
 * a group its goods. A line of a shared group is refused (`ownGroups`).
 */
export function equipPeople(
  script: ScriptDocument,
  id: RuleId,
  index: number,
  goods: readonly string[],
  label: string,
): EquipmentEdit {
  const { line } = peopleRow(ruleOf(script, id), index, ownGroups(script));
  const group = peopleGroup(line);
  if (group !== null && !ownGroups(script).has(group)) return refusedEdit(script, 'shared');
  if (group !== null) return withEquipment(script, script, id, index, group, goods);
  if (goods.length === 0) return { ...ruleEdit(script, script, ruleStep(STEP)), refused: null };
  const made = addGroup(script, 'people', label);
  if (made.id === null) return refusedEdit(script, made.refused ?? 'noFreeId');
  return withEquipment(made.script, script, id, index, made.id, goods);
}

/**
 * Rule `id` with the people of the line at `index` in a new group of their own named `label`, its
 * equipment going with them; the lines that named the group before, equip lines among them, still
 * name it, without these people.
 */
export function ownEquipmentGroup(
  script: ScriptDocument,
  id: RuleId,
  index: number,
  label: string,
): EquipmentEdit {
  const goods = equipmentOf(ruleOf(script, id).actions, index, ownGroups(script));
  const made = addGroup(script, 'people', label);
  if (made.id === null) return refusedEdit(script, made.refused ?? 'noFreeId');
  return withEquipment(made.script, script, id, index, made.id, goods);
}

/** Whether the people of the line that gives people at `index` of rule `id` share their group with
 *  others ({@link ownGroups}); false for a line of no group of its own. */
export function equipmentShared(script: ScriptDocument, id: RuleId, index: number): boolean {
  const { line } = peopleRow(ruleOf(script, id), index, ownGroups(script));
  const group = peopleGroup(line);
  return group !== null && !ownGroups(script).has(group);
}
