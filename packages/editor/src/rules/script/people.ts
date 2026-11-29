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
import { type RuleStep, ruleStep, type ScriptEdit } from './edit.js';
import { ruleEdit, ruleOf, withRule } from './rules.js';
import { addGroup, type ThingRefusal } from './things.js';

/**
 * The lines that give a seat people, one person (`SetHuman`) or a count of them (`SetHumanX`), read as
 * one line with a count, and the equip lines (`EquipHumans`) right after one that give its group goods,
 * read as that line's equipment.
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
export const PEOPLE_COUNT = { min: 1, max: MISSION_SPAWN_HUMANS } as const;
/** One person's line gives exactly one. */
const ONE = 1;
const NO_GROUP = 'untagged';
const EQUIP = 'EquipHumans';
const STEP: RuleStep = 'equipment';

export function isPeopleLine(line: GoalLine | ResultLine): line is PeopleLine {
  return line.op === 'SetHuman' || line.op === 'SetHumanX';
}

/** How many people `line` gives: one, or its count; null while the count is unfilled. */
export function peopleCount(line: PeopleLine): number | null {
  return line.op === 'SetHuman' ? ONE : line.amount;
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
  return amount === ONE ? { op: 'SetHuman', ...fields } : { op: 'SetHumanX', ...fields, amount };
}

/** The group the people of `line` join, or null for none of their own: unfilled, or everyone never
 *  given a group. */
function groupOf(line: PeopleLine): GroupId | null {
  return line.people === null || line.people === NO_GROUP ? null : line.people;
}

/** Whether `line` gives a good to group `group`. */
const equips = (line: ResultLine | undefined, group: GroupId): boolean =>
  line?.op === EQUIP && line.people === group && line.good !== null;

/**
 * How many lines after line `index` of `actions` are the equipment of a line that gives people: the
 * lines right after it that give the group its people join a good. A line of no group of its own has
 * none, and neither has any other line.
 */
export function equipLinesAfter(actions: readonly ResultLine[], index: number): number {
  const first = actions[index];
  if (first === undefined || first.op === 'raw' || !isPeopleLine(first)) return 0;
  const group = groupOf(first);
  if (group === null) return 0;
  let count = 0;
  while (equips(actions[index + 1 + count], group)) count += 1;
  return count;
}

/** The goods the equipment of the line that gives people at `index` of `actions` hands out, in order. */
export function equipmentOf(actions: readonly ResultLine[], index: number): readonly string[] {
  return actions
    .slice(index + 1, index + 1 + equipLinesAfter(actions, index))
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

/** A line's equipment as a placed person holds goods, and the goods it hands out that no place of a
 *  placed person takes: a weapon, a good no slot takes, a carried good past the places. */
export interface Outfit {
  readonly equipment: PersonEquipment | undefined;
  readonly others: readonly string[];
}

const SLOTS: ReadonlySet<string> = new Set(PERSON_EQUIPMENT_SLOTS);
type Slot = (typeof PERSON_EQUIPMENT_SLOTS)[number];
const isSlot = (category: EquipCategory | undefined): category is Slot =>
  category !== undefined && SLOTS.has(category);

/** `goods` as the places they fill, in the order the game gives them: a later good of a slot takes
 *  the slot from an earlier one, and the carried goods fill the places from the first. */
export function outfitOf(goods: readonly string[], slotOf: GoodSlotOf): Outfit {
  const slots: Partial<Record<Slot, string>> = {};
  const misc: string[] = [];
  const others: string[] = [];
  for (const good of goods) {
    const category = slotOf(good);
    if (isSlot(category)) slots[category] = good;
    else if (category === 'misc' && misc.length < EQUIP_MISC_PLACES) misc.push(good);
    else others.push(good);
  }
  const equipment: PersonEquipment = { ...slots, ...(misc.length === 0 ? {} : { misc }) };
  return { equipment: Object.keys(equipment).length === 0 ? undefined : equipment, others };
}

/** The goods `outfit` hands out, one equip line each: the slots in the order a person's equipment
 *  lists them, the carried goods, then the others as they were. */
export function outfitGoods({ equipment, others }: Outfit): readonly string[] {
  const slots = PERSON_EQUIPMENT_SLOTS.flatMap((slot) => {
    const good = equipment?.[slot];
    return good === undefined ? [] : [good];
  });
  return [...slots, ...(equipment?.misc ?? []), ...others];
}

/** The line that gives people at `index` of rule `rule`, and the equip lines folded into it. */
function peopleRow(rule: Rule, index: number): { readonly line: PeopleLine; readonly equips: number } {
  const line = rule.actions[index];
  if (line === undefined || line.op === 'raw' || !isPeopleLine(line))
    throw new Error(`rules: the action ${index} of ${rule.id} gives no people`);
  return { line, equips: equipLinesAfter(rule.actions, index) };
}

/** An edit of the equipment of a line that gives people, or why it left the script as it was: the
 *  new group it needed was refused, or the rule holds as many lines as it takes. */
export type EquipmentEdit = ScriptEdit & { readonly refused: ThingRefusal | null };

const refusedEdit = (script: ScriptDocument, refused: ThingRefusal): EquipmentEdit => ({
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
  const { line, equips } = peopleRow(rule, index);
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

/** `script` with a new group of people named `label`, or why there is none. */
function newGroup(script: ScriptDocument, label: string) {
  return addGroup(script, 'people', label);
}

/**
 * Rule `id` with the line that gives people at `index` handing out `goods`, one equip line a good
 * right after it, in place of its equipment; none takes the equipment away. A line whose people join
 * no group of their own first joins a new group named `label`, in the same step: an equip line gives
 * a group its goods.
 */
export function equipPeople(
  script: ScriptDocument,
  id: RuleId,
  index: number,
  goods: readonly string[],
  label: string,
): EquipmentEdit {
  const { line } = peopleRow(ruleOf(script, id), index);
  const group = groupOf(line);
  if (group !== null) return withEquipment(script, script, id, index, group, goods);
  if (goods.length === 0) return { ...ruleEdit(script, script, ruleStep(STEP)), refused: null };
  const made = newGroup(script, label);
  if (made.id === null) return refusedEdit(script, made.refused ?? 'noFreeId');
  return withEquipment(made.script, script, id, index, made.id, goods);
}

/**
 * Rule `id` with the people of the line at `index` in a new group of their own named `label`, its
 * equipment going with them, so the goods reach them alone; the lines that named the group before
 * still name it, without these people.
 */
export function ownEquipmentGroup(
  script: ScriptDocument,
  id: RuleId,
  index: number,
  label: string,
): EquipmentEdit {
  const goods = equipmentOf(ruleOf(script, id).actions, index);
  const made = newGroup(script, label);
  if (made.id === null) return refusedEdit(script, made.refused ?? 'noFreeId');
  return withEquipment(made.script, script, id, index, made.id, goods);
}

/** The lines that put people into a group, by the field naming it, beside the lines that give
 *  people. */
const FILLS: ReadonlySet<string> = new Set([
  'SetHuman',
  'SetHumanX',
  'ChangeHumanObjectIdInArea',
  'ChangeMissionIdOfHumanInRange',
  'ChangeMissionIdOfPlayer',
  EQUIP,
]);
const GROUP_FIELD = 'people';

/**
 * Whether the equipment of the line that gives people at `index` of rule `id` reaches others than its
 * people: a person placed in its group, or another line that puts people into the group or equips
 * it, in any rule. False for a line of no group of its own. Its cost is a pass over the units and
 * every rule's actions.
 */
export function equipmentShared(script: ScriptDocument, id: RuleId, index: number): boolean {
  const rule = ruleOf(script, id);
  const { line, equips } = peopleRow(rule, index);
  const group = groupOf(line);
  if (group === null) return false;
  if (script.units.some((unit) => 'group' in unit && unit.group === group)) return true;
  return script.folders.some((folder) =>
    folder.rules.some((other) =>
      other.actions.some((each, at) => {
        const own = other.id === id && at >= index && at <= index + equips;
        return !own && FILLS.has(each.op) && storedIn(each, GROUP_FIELD) === group;
      }),
    ),
  );
}
