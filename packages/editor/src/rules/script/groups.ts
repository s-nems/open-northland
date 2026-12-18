import type { Group, GroupId, ScriptDocument, Unit, UnitId } from '@open-northland/map-format';
import type { ModelPart } from '../../model/index.js';
import { type RuleStep, ruleStep, type ScriptEdit } from './edit.js';
import { rewritten, ruleEdit } from './rules.js';
import type { GroupKind } from './things.js';

/** The unit kinds each group kind holds; a monster joins the people. */
const MEMBER_KINDS: Readonly<Record<GroupKind, readonly Unit['kind'][]>> = {
  people: ['person', 'monster'],
  vehicles: ['vehicle'],
  buildings: ['building'],
  animals: ['animal'],
};
const MEMBERS: readonly ModelPart[] = ['units', 'rules'];

const memberEdit = (base: ScriptDocument, script: ScriptDocument, step: RuleStep): ScriptEdit => ({
  ...ruleEdit(base, script, ruleStep(step)),
  parts: MEMBERS,
});

/** Whether placed unit `unit` is of the kind group `group` holds. */
export function holds(group: Group, unit: Unit): boolean {
  return MEMBER_KINDS[group.kind].includes(unit.kind);
}

/** The script with placed unit `unit` in group `group`, which must hold units of its kind. */
export function joinGroup(script: ScriptDocument, unit: UnitId, group: GroupId): ScriptEdit {
  const target = script.groups.find((each) => each.id === group);
  if (target === undefined) throw new Error(`rules: the script has no group ${group}`);
  const at = script.units.findIndex((each) => each.id === unit);
  const placed = script.units[at];
  if (placed === undefined) throw new Error(`rules: the script has no unit ${unit}`);
  if (!holds(target, placed)) throw new RangeError(`rules: group ${group} holds no ${placed.kind}`);
  if ('group' in placed && placed.group === group) return memberEdit(script, script, 'joinGroup');
  // A unit of a group's kind is never a signpost, the one kind without a group.
  const joined = { ...placed, group } as Unit;
  const units = script.units.map((each, index) => (index === at ? joined : each));
  return memberEdit(script, { ...script, units }, 'joinGroup');
}

/** The script with placed unit `unit` in no group. */
export function leaveGroup(script: ScriptDocument, unit: UnitId): ScriptEdit {
  const at = script.units.findIndex((each) => each.id === unit);
  const placed = script.units[at];
  if (placed === undefined) throw new Error(`rules: the script has no unit ${unit}`);
  if (!('group' in placed) || placed.group === undefined) return memberEdit(script, script, 'leaveGroup');
  const { group: _, ...left } = placed;
  // The unit keeps its kind; only its group goes.
  const units = script.units.map((each, index) => (index === at ? (left as Unit) : each));
  return memberEdit(script, { ...script, units }, 'leaveGroup');
}

/** The script with every placed unit of group `id` in no group; a rule that puts people into the group
 *  still does. */
export function emptyGroup(script: ScriptDocument, id: GroupId): ScriptEdit {
  if (!script.groups.some((group) => group.id === id))
    throw new Error(`rules: the script has no group ${id}`);
  const units = rewritten(script.units, (unit) => {
    if (!('group' in unit) || unit.group !== id) return unit;
    const { group: _, ...left } = unit;
    // The unit keeps its kind; only its group goes.
    return left as Unit;
  });
  return memberEdit(script, units === script.units ? script : { ...script, units }, 'emptyGroup');
}

/**
 * The script with people group `id` dressing every member the map places or spawns in it in the recipes
 * `palettes`, laid in order over the look the game gives each; none leaves the game's own look. A group
 * of another kind, or one that already wears exactly these, is left as it is.
 */
export function setGroupPalettes(
  script: ScriptDocument,
  id: GroupId,
  palettes: readonly string[],
): ScriptEdit {
  const groups = rewritten(script.groups, (group) => {
    if (group.id !== id || group.kind !== 'people') return group;
    const held = group.palettes ?? [];
    if (held.length === palettes.length && held.every((recipe, at) => recipe === palettes[at])) return group;
    const { palettes: _, ...rest } = group;
    return palettes.length === 0 ? rest : { ...rest, palettes: [...palettes] };
  });
  return ruleEdit(
    script,
    groups === script.groups ? script : { ...script, groups },
    ruleStep('groupClothing'),
  );
}

/** The placed units of each group, in placement order. */
export function groupMembers(units: readonly Unit[]): ReadonlyMap<GroupId, readonly Unit[]> {
  const members = new Map<GroupId, Unit[]>();
  for (const unit of units) {
    if (!('group' in unit) || unit.group === undefined) continue;
    const held = members.get(unit.group);
    if (held === undefined) members.set(unit.group, [unit]);
    else held.push(unit);
  }
  return members;
}

/** The group a member change from `before` to `now` moved a placed unit into or out of, `prefer` among
 *  them where it is one; undefined when no unit's group changed. */
export function memberChange(
  before: ScriptDocument,
  now: ScriptDocument,
  prefer: string | undefined,
): Group | undefined {
  const groupOf = (unit: Unit | undefined) =>
    unit !== undefined && 'group' in unit ? unit.group : undefined;
  const length = Math.min(before.units.length, now.units.length);
  let first: string | undefined;
  for (let at = 0; at < length; at++) {
    const was = before.units[at];
    const is = now.units[at];
    if (was === is || groupOf(was) === groupOf(is)) continue;
    if (prefer !== undefined && (groupOf(is) === prefer || groupOf(was) === prefer)) {
      first = prefer;
      break;
    }
    first ??= groupOf(is) ?? groupOf(was);
  }
  return first === undefined ? undefined : now.groups.find((each) => each.id === first);
}
