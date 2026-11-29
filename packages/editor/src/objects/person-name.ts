import { iconSubject, LANGUAGES } from '@open-northland/data';
import type {
  BriefingDocument,
  Group,
  GroupId,
  ScriptDocument,
  SubMapId,
  TextId,
  UnitId,
} from '@open-northland/data/map-format';
import type { DocumentSwap, RecordChange } from '../history/index.js';
import { type IdRefusal, type MapContent, type ModelPart, scopeOf } from '../model/index.js';
import { addGroup, type ThingRefusal } from '../rules/script/things.js';
import { scriptIndex } from '../rules/script/used-by.js';
import { copiedText, newTextId, recordsSwap, writeRecord } from '../texts/records.js';
import { textUses } from '../texts/uses.js';
import { groupViewsGone } from '../texts/views.js';

type Unit = ScriptDocument['units'][number];
type PeopleGroup = Extract<Group, { readonly kind: 'people' }>;

/** 0 is never a group: it stands for everyone never given one. */
const FIRST_GROUP_NUMBER = 1;
/** A name's edit changes a person's group, which the rules list too. */
const NAME_PARTS: readonly ModelPart[] = ['units', 'rules'];

/**
 * The name the game gives a placed person, as its world build reads the groups' name rows: the first
 * people group of a number that has a name names the first placed person carrying that number, and
 * nobody else. `named`: he has the text `text` of group `group`. `unnamed`: he has none, and a name
 * given him goes to his group `group`, whose number he carries first, or to a new group of his own
 * (null). `second`: person `first` carries the number of his group before him, so he can have none.
 */
export type PersonName =
  | { readonly kind: 'named'; readonly group: GroupId; readonly text: TextId }
  | { readonly kind: 'unnamed'; readonly group: GroupId | null }
  | { readonly kind: 'second'; readonly group: GroupId; readonly first: UnitId };

/** The name of person `id` of `script`; null for a unit that is no person, or one of a group of
 *  another kind, which takes no name. Its cost is a pass over the units and the groups. */
export function personName(script: ScriptDocument, id: UnitId): PersonName | null {
  const unit = script.units.find((each) => each.id === id);
  if (unit?.kind !== 'person') return null;
  if (unit.group === undefined) return { kind: 'unnamed', group: null };
  const own = script.groups.find((group) => group.id === unit.group);
  if (own?.kind !== 'people') return null;
  const numbers = new Map(script.groups.map((group) => [group.id, group.number]));
  const first = script.units.find(
    (each) => each.kind === 'person' && each.group !== undefined && numbers.get(each.group) === own.number,
  );
  if (first !== undefined && first.id !== id) return { kind: 'second', group: own.id, first: first.id };
  const row = script.groups.find(
    (group): group is PeopleGroup =>
      group.kind === 'people' && group.number === own.number && group.name !== undefined,
  );
  return row?.name === undefined
    ? { kind: 'unnamed', group: own.id }
    : { kind: 'named', group: row.id, text: row.name };
}

/** The people of `script` the game names: of each people group number with a name row, the first placed
 *  person carrying it. Its cost is a pass over the groups and the units. */
export function namedPeople(script: ScriptDocument): ReadonlySet<UnitId> {
  const named = new Set<number>();
  for (const group of script.groups)
    if (group.kind === 'people' && group.name !== undefined) named.add(group.number);
  const numbers = new Map(script.groups.map((group) => [group.id, group.number]));
  const people = new Set<UnitId>();
  for (const unit of script.units) {
    const number = unit.kind === 'person' && unit.group !== undefined ? numbers.get(unit.group) : undefined;
    if (number === undefined || !named.has(number)) continue;
    named.delete(number);
    people.add(unit.id);
  }
  return people;
}

/** A name's edit: the documents it swaps, none where nothing changes, and the group it made for the
 *  name, null for none; refused, the documents as they were, when the map has no text or group id left,
 *  or its groups list is full. */
export interface PersonNameEdit {
  readonly swaps: readonly DocumentSwap[];
  readonly made: GroupId | null;
  readonly refused: IdRefusal | ThingRefusal | null;
}

const NO_EDIT: PersonNameEdit = { swaps: [], made: null, refused: null };
const refusedEdit = (refused: IdRefusal | ThingRefusal): PersonNameEdit => ({
  swaps: [],
  made: null,
  refused,
});

/** `script` with group `id` made by `edit`. */
function withGroup(script: ScriptDocument, id: GroupId, edit: (group: PeopleGroup) => Group): ScriptDocument {
  return {
    ...script,
    groups: script.groups.map((group) => (group.id === id && group.kind === 'people' ? edit(group) : group)),
  };
}

const scriptSwap = (subMap: SubMapId | null, base: ScriptDocument, next: ScriptDocument): DocumentSwap => ({
  document: 'script',
  subMap,
  base,
  next,
  parts: NAME_PARTS,
});

/**
 * Person `id` of scope `subMap` named `typed` in the map's required language, trimmed: the text of his
 * name written, or a new text in the group whose number he carries first, or in a new group of his own
 * when he has none. An emptied name removes it ({@link removePersonName}). A person who carries no name
 * of his group (`second`) stays as he is.
 */
export function setPersonName(
  map: MapContent,
  subMap: SubMapId | null,
  id: UnitId,
  typed: string,
  made: ReadonlySet<GroupId> = new Set(),
): PersonNameEdit {
  const text = typed.trim();
  if (text === '') return removePersonName(map, subMap, id, made);
  const { script, strings } = scopeOf(map, subMap);
  const language = map.meta.language;
  const name = personName(script, id);
  if (name === null || name.kind === 'second') return NO_EDIT;
  if (name.kind === 'named')
    return {
      swaps: [recordsSwap(subMap, strings, writeRecord(strings, name.text, language, text))],
      made: null,
      refused: null,
    };
  const textId = newTextId(strings);
  if (textId === null) return refusedEdit('noFreeId');
  let next: ScriptDocument;
  let group: GroupId | null = null;
  if (name.group !== null) next = withGroup(script, name.group, (row) => ({ ...row, name: textId }));
  else {
    const added = addGroup(script, 'people', undefined);
    if (added.id === null) return refusedEdit(added.refused ?? 'noFreeId');
    const ownGroup = added.id;
    group = ownGroup;
    const number = freeNumber(script, scopeOf(map, subMap).briefing);
    next = withGroup(added.script, ownGroup, (row) => ({ ...row, number, name: textId }));
    // A group holds only people, and a person always may join one.
    next = {
      ...next,
      units: next.units.map((unit) => (unit.id === id ? ({ ...unit, group: ownGroup } as Unit) : unit)),
    };
  }
  return {
    swaps: [
      scriptSwap(subMap, script, next),
      recordsSwap(subMap, strings, writeRecord(strings, textId, language, text)),
    ],
    made: group,
    refused: null,
  };
}

/** The lowest people group number from 1 that no people group of `script` carries and no person's
 *  picture of a converted briefing page shows, so a new name names nobody another place points at. */
function freeNumber(script: ScriptDocument, briefing: BriefingDocument): number {
  const taken = new Set(script.groups.flatMap((group) => (group.kind === 'people' ? [group.number] : [])));
  for (const page of briefing.pages) {
    if ('layout' in page) continue;
    for (const language of LANGUAGES)
      for (const block of page.converted[language] ?? []) {
        if (block.kind !== 'icons') continue;
        for (const icon of block.icons) {
          const subject = iconSubject(icon);
          if (subject !== null && subject.kind !== 'node') taken.add(subject.id);
        }
      }
  }
  let number = FIRST_GROUP_NUMBER;
  while (taken.has(number)) number += 1;
  return number;
}

/** Whether nothing but its name and person `id` gives group `group` of scope `subMap` a meaning: no
 *  label or palette of its own, no other member, and no rule, computer plan or briefing page names it. */
function onlyNames(map: MapContent, subMap: SubMapId | null, group: PeopleGroup, id: UnitId): boolean {
  const { script } = scopeOf(map, subMap);
  if (group.label !== undefined || group.palettes !== undefined) return false;
  if (script.units.some((unit) => unit.id !== id && unit.kind !== 'signpost' && unit.group === group.id))
    return false;
  return scriptIndex({ script }).usesOf(group.id).length === 0 && groupViewsGone(map, subMap, group) === null;
}

/**
 * Person `id` of scope `subMap` without his name: his group's name row goes, and with it a group of
 * `made`, those a name of the editor's made, where nothing else gives it a meaning ({@link onlyNames}), so
 * a name given and taken away leaves the map as it was; a group the map had stays. The text goes with the
 * last place that names it; one another group or page shares stays. A person without a name stays as he
 * is.
 */
export function removePersonName(
  map: MapContent,
  subMap: SubMapId | null,
  id: UnitId,
  made: ReadonlySet<GroupId> = new Set(),
): PersonNameEdit {
  const scope = scopeOf(map, subMap);
  const { script, strings, briefing } = scope;
  const name = personName(script, id);
  if (name?.kind !== 'named') return NO_EDIT;
  const row = script.groups.find(
    (group): group is PeopleGroup => group.id === name.group && group.kind === 'people',
  );
  if (row === undefined) return NO_EDIT;
  const unit = script.units.find((each) => each.id === id);
  const own = unit !== undefined && unit.kind === 'person' && unit.group === row.id;
  let next: ScriptDocument;
  if (own && made.has(row.id) && onlyNames(map, subMap, row, id)) {
    next = {
      ...script,
      groups: script.groups.filter((group) => group.id !== row.id),
      units: script.units.map((each) => {
        if (each.id !== id || each.kind !== 'person') return each;
        const { group: _, ...rest } = each;
        return rest;
      }),
    };
  } else {
    next = withGroup(script, row.id, (group) => {
      const { name: _, ...rest } = group;
      return rest;
    });
  }
  const records = new Map<TextId, RecordChange>();
  const before = strings.texts[name.text];
  if (before !== undefined && !textUses({ script: next, strings, briefing }).has(name.text))
    records.set(name.text, { before, after: undefined });
  return {
    swaps: [scriptSwap(subMap, script, next), recordsSwap(subMap, strings, records)],
    made: null,
    refused: null,
  };
}

/** How many places of scope `subMap` name the text of person `id`'s name, his own among them; 0 for a
 *  person without a name. */
export function nameShares(map: MapContent, subMap: SubMapId | null, id: UnitId): number {
  const scope = scopeOf(map, subMap);
  const name = personName(scope.script, id);
  return name?.kind === 'named' ? (textUses(scope).get(name.text)?.length ?? 0) : 0;
}

/** Person `id` of scope `subMap` given a copy of the text of his name, in every language it holds, so
 *  writing it leaves the other places that share the text as they are. Refused once the text ids ran
 *  out; a person without a name stays as he is. */
export function ownName(map: MapContent, subMap: SubMapId | null, id: UnitId): PersonNameEdit {
  const { script, strings } = scopeOf(map, subMap);
  const name = personName(script, id);
  if (name?.kind !== 'named') return NO_EDIT;
  const copy = copiedText(strings, name.text);
  if (copy.refused !== null) return refusedEdit(copy.refused);
  const copied = copy.id;
  if (copied === undefined || copied === name.text) return NO_EDIT;
  const next = withGroup(script, name.group, (group) => ({ ...group, name: copied }));
  return {
    swaps: [scriptSwap(subMap, script, next), recordsSwap(subMap, strings, copy.records)],
    made: null,
    refused: null,
  };
}
