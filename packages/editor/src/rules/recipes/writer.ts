import { type ButtonIcon, LANGUAGES, type Language, type SubMapId } from '@open-northland/data';
import {
  ActionLine,
  type AreaId,
  type BriefingDocument,
  type ButtonId,
  ConditionLine,
  clipText,
  type FolderId,
  type GroupId,
  MAX_LABEL_CHARS,
  MAX_LIST_ENTRIES,
  MAX_LONG_LIST_ENTRIES,
  MAX_SCRIPT_RULES,
  type PageId,
  type Place,
  type PointId,
  type RouteId,
  type Rule,
  type RuleId,
  type ScriptDocument,
  type SquareId,
  scriptRuleCount,
  type TextId,
  type TextsDocument,
  type TributeId,
  type UnitId,
  uniqueLabel,
} from '@open-northland/map-format';
import type { DocumentEdit, RecordChange } from '../../history/index.js';
import { freeId, type MapContent, type MapScopeModel, patchStrings, scopeOf } from '../../model/index.js';
import { addPage, renamePage } from '../../texts/pages.js';
import {
  BRIEFING_PARTS,
  recordsSwap,
  type TextWords,
  writeRecord,
  writtenText,
} from '../../texts/records.js';
import { type CostGood, putButton } from '../script/buttons.js';
import { ruleStep } from '../script/edit.js';
import { joinGroup } from '../script/groups.js';
import { hasEmptyField } from '../script/references.js';
import { pacesRepeats, setRepeat } from '../script/repeat.js';
import { addFolder, inserted, ruleIds, setFolderLabel, setRule } from '../script/rules.js';
import {
  addGroup,
  addPlace,
  addTribute,
  type GroupKind,
  type NewPlace,
  type PlaceKind,
  type ThingRefusal,
} from '../script/things.js';

/** The id of a place of each kind. */
interface PlaceIds {
  readonly point: PointId;
  readonly area: AreaId;
  readonly square: SquareId;
  readonly route: RouteId;
}

/** A place of `Kind` a recipe names: one the script holds, or a new one it makes under `label`. */
export type PlaceChoice<Kind extends PlaceKind = PlaceKind> =
  | { readonly held: PlaceIds[Kind] }
  | { readonly place: Extract<NewPlace, { readonly kind: Kind }>; readonly label: string };

/** Place `place` as a choice of a field of `kind`; null for a place of another kind. */
export function heldPlace<Kind extends PlaceKind>(place: Place, kind: Kind): PlaceChoice<Kind> | null {
  // A place of `kind` holds an id of that kind's prefix.
  return place.kind === kind ? ({ held: place.id } as PlaceChoice<Kind>) : null;
}

/** A new place picked for a field of `kind`, under `label`; null for a place of another kind. */
export function madePlace<Kind extends PlaceKind>(
  place: NewPlace,
  kind: Kind,
  label: string,
): PlaceChoice<Kind> | null {
  // A new place of `kind` is that kind's member of the union.
  return place.kind === kind ? ({ place, label } as PlaceChoice<Kind>) : null;
}

/** A group a recipe names: one the script holds, or a new one under `label` that takes in the placed
 *  units `members`. */
export type GroupChoice =
  | { readonly held: GroupId }
  | { readonly label: string; readonly members: readonly UnitId[] };

/** Words a recipe writes into a new text: in the map's language, or in each language given. */
export type RecipeWords = string | TextWords;

/** A text a recipe's rule names: new words, or a text the map holds. */
export type RecipeText = RecipeWords | { readonly held: TextId };

/** Where a recipe's rules go: a new folder at the end under a name, or the end of a folder the script
 *  holds. */
export type FolderChoice = string | { readonly held: FolderId };

/** Whether `text` writes no words in `language`, as a recipe's form leaves a text it does not want. */
export function blankText(text: RecipeText, language: Language): boolean {
  if (typeof text === 'string') return text.trim() === '';
  return !('held' in text) && (text[language] ?? '').trim() === '';
}

/** A briefing page a recipe shows: one the map holds, or a new one of the editor's layout with its
 *  title and text. */
export type PageChoice =
  | { readonly held: PageId }
  | { readonly title: RecipeWords; readonly body: RecipeWords };

/** A button a recipe makes: its caption, the longer text its hover shows, its picture, and how it
 *  stands and answers a press (MAP-FORMAT.md "Buttons"); a cooldown of null waits for nothing, and a
 *  cost of no goods is free. */
export interface RecipeButton {
  readonly text: RecipeText;
  readonly hint?: RecipeText;
  readonly icon: ButtonIcon;
  readonly pinned: boolean;
  readonly once: boolean;
  readonly cooldownSeconds: number | null;
  readonly cost: readonly CostGood[];
}

/** A rule a recipe writes: every condition must hold, or none where `require` says so; `goal` gives it
 *  that text in the mission book, which shows it from the start where it is on then and once a rule
 *  shows it otherwise, and `repeat` switches it on again after it fired, as „Powtarzaj” writes it. */
export interface RecipeRule {
  readonly id: RuleId;
  readonly label: string;
  readonly active: boolean;
  readonly conditions: readonly ConditionLine[];
  readonly actions: readonly ActionLine[];
  readonly repeat?: true;
  readonly goal?: TextId;
  readonly require?: 'none';
}

/** What a recipe writes with: the map as the recipe has changed it so far, and the things it makes,
 *  each null once the map ran out of room for it, which refuses the whole recipe. */
export interface RecipeWriter {
  /** The map's language, which words given as a string are written in. */
  readonly language: Language;
  /** The script with what the recipe made so far. */
  script(): ScriptDocument;
  place<Kind extends PlaceKind>(choice: PlaceChoice<Kind>): PlaceIds[Kind] | null;
  /** A group of `kind`; a new one takes a number no group of a kind of `apart` carries either. */
  group(choice: GroupChoice, kind: GroupKind, apart?: readonly GroupKind[]): GroupId | null;
  page(choice: PageChoice, label: string): PageId | null;
  /** A new text reading `typed`, or a text of the map; null for words blank in the map's language too,
   *  which a recipe's form never sends. */
  text(typed: RecipeText): TextId | null;
  tribute(label: string): TributeId | null;
  /** A new button, its texts written as {@link RecipeWriter.text} writes them. */
  button(button: RecipeButton): ButtonId | null;
  /** A tribute of the map the recipe's rules name, while the map holds it. */
  heldTribute(id: TributeId): TributeId | null;
  /** A sub-map of the map the recipe's rules name, while the map holds it. */
  heldSubMap(id: SubMapId): SubMapId | null;
  /** A rule of the map the recipe's rules name, while the map holds it and it `fits` what the recipe
   *  asks of it. */
  rule(id: RuleId, fits?: (rule: Rule) => boolean): RuleId | null;
  /** The ids of the next `count` rules, which the recipe's rules take in their order. */
  ruleIds(count: number): readonly RuleId[] | null;
}

/** Why a recipe wrote nothing: what ran out (`ThingRefusal`), a place, group, person, rule, tribute, page
 *  or sub-map of the map it names that is gone (`gone`), a rule of the map that no longer fits its field
 *  (`unfit`), or no rule to write (`empty`). */
type RecipeRefusal = ThingRefusal | 'gone' | 'unfit' | 'empty';

/** A landscape object a recipe lays on the shown map with its rules, or whose fields it sets where that
 *  object stands: its node, its `[GfxLandscape]` name, its level and a chest's contents (`objectChest`). */
interface LaidObject {
  readonly hx: number;
  readonly hy: number;
  readonly name: string;
  readonly level: number;
  readonly chest?: number;
}

/** One recipe written: the edit of the script, the texts and the briefing it makes as one undo step,
 *  its folder and rules, and the objects it lays or sets on the shown map in the same step; or
 *  refused, naming why, every document as it was. */
export interface RecipeEdit {
  readonly edit: DocumentEdit;
  readonly folder: FolderId | null;
  readonly rules: readonly RuleId[];
  readonly refused: RecipeRefusal | null;
  readonly objects?: readonly LaidObject[];
}

/** A new place or group under `label`, or `label (2)`, `label (3)` where one of its kind has it. */
function freeName(rows: readonly { readonly label?: string | undefined }[], label: string): string {
  return uniqueLabel(label, new Set(rows.flatMap((row) => (row.label === undefined ? [] : [row.label]))));
}

/** `words` in each language they are written in, a string in `language`. */
function wordsOf(words: RecipeWords, language: Language): readonly (readonly [Language, string])[] {
  if (typeof words === 'string') return [[language, words]];
  return LANGUAGES.flatMap((each) => {
    const typed = words[each];
    return typed === undefined ? [] : [[each, typed] as const];
  });
}

/**
 * The rules `write` makes in the main map or sub-map `subMap`, in a new folder at the end named `folder`
 * or at the end of a folder the script holds, with the places, groups, pages, texts, tributes and buttons it made
 * on the way, as one undo step of the Reguły stage named after the folder. A recipe writes only rules whose every field is filled; one that would leave a
 * field empty is a defect and throws, as does a line the format refuses. Refused, the documents as they were,
 * once the map ran out of ids, slots or room for what the recipe makes, where a thing of the map it names
 * went meanwhile, so no rule names what the map lacks, and where it has no rule to write.
 */
export function writeRecipe(
  map: MapContent,
  subMap: SubMapId | null,
  folder: FolderChoice,
  write: (writer: RecipeWriter) => readonly RecipeRule[],
): RecipeEdit {
  const main = scopeOf(map, subMap);
  const language = map.meta.language;
  const name = folderName(main.script, folder);
  let script = main.script;
  let texts: TextsDocument = main.texts;
  let briefing: BriefingDocument = main.briefing;
  const records = new Map<TextId, RecordChange>();
  let refused: RecipeRefusal | null = null;
  const refuse = (why: RecipeRefusal): null => {
    refused ??= why;
    return null;
  };
  /** Records `changes` and the texts document they leave, so the next new text takes a free id. */
  const record = (changes: ReadonlyMap<TextId, RecordChange>): void => {
    for (const [id, change] of changes) {
      const held = records.get(id);
      records.set(id, { before: held === undefined ? change.before : held.before, after: change.after });
    }
    const writes = new Map([...changes].map(([id, change]) => [id, change.after] as const));
    texts = patchStrings(texts, writes);
  };
  const writer: RecipeWriter = {
    language,
    script: () => script,
    place(choice) {
      if (refused !== null) return null;
      if ('held' in choice)
        return script.places.some((each) => each.id === choice.held) ? choice.held : refuse('gone');
      const same = script.places.filter((each) => each.kind === choice.place.kind);
      const made = addPlace(script, choice.place, freeName(same, choice.label));
      if (made.id === null) return refuse(made.refused ?? 'noFreeId');
      script = made.script;
      // The id takes the prefix of the place's own kind.
      return made.id as PlaceIds[typeof choice.place.kind];
    },
    group(choice, kind, apart = []) {
      if (refused !== null) return null;
      if ('held' in choice) {
        const held = script.groups.some((each) => each.id === choice.held && each.kind === kind);
        return held ? choice.held : refuse('gone');
      }
      const placed = (unit: UnitId): boolean => script.units.some((each) => each.id === unit);
      if (!choice.members.every(placed)) return refuse('gone');
      const same = script.groups.filter((each) => each.kind === kind);
      const made = addGroup(script, kind, freeName(same, choice.label), apart);
      if (made.id === null) return refuse(made.refused ?? 'noFreeId');
      script = made.script;
      for (const unit of choice.members) script = joinGroup(script, unit, made.id).script;
      return made.id;
    },
    page(choice, label) {
      if (refused !== null) return null;
      if ('held' in choice)
        return briefing.pages.some((each) => each.id === choice.held) ? choice.held : refuse('gone');
      const scope = withScope(map, { ...main, script, texts, briefing });
      // The page takes `label` once it is made, told apart from a page that has it already.
      const made = addPage(scope, subMap, String);
      if (made === null) return refuse('noFreeId');
      for (const swap of made.edit.swaps) {
        if (swap.document === 'briefing') briefing = swap.next;
        if (swap.document === 'textRecords') record(swap.records);
      }
      const renamed = renamePage(
        withScope(map, { ...main, script, texts, briefing }),
        subMap,
        made.page,
        label,
      );
      for (const swap of renamed.swaps) if (swap.document === 'briefing') briefing = swap.next;
      const page = briefing.pages.find((each) => each.id === made.page);
      const layout = page !== undefined && 'layout' in page ? page.layout : [];
      const words = { title: wordsOf(choice.title, language), body: wordsOf(choice.body, language) };
      for (const block of layout) {
        if (block.kind !== 'title' && block.kind !== 'body') continue;
        for (const [each, typed] of words[block.kind]) record(writeRecord(texts, block.text, each, typed));
      }
      return made.page;
    },
    text(typed) {
      if (refused !== null) return null;
      if (typeof typed !== 'string' && 'held' in typed)
        return texts.texts[typed.held] === undefined ? refuse('gone') : typed.held;
      const words = wordsOf(typed, language);
      const main = words.find(([each]) => each === language)?.[1] ?? '';
      const written = writtenText(texts, undefined, language, main);
      if (written.refused !== null) return refuse(written.refused);
      record(written.records);
      const id = written.id;
      if (id === undefined) return null;
      for (const [each, other] of words) if (each !== language) record(writeRecord(texts, id, each, other));
      return id;
    },
    tribute(label) {
      if (refused !== null) return null;
      const made = addTribute(script, label);
      if (made.id === null) return refuse(made.refused ?? 'noFreeSlot');
      script = made.script;
      return made.id;
    },
    button({ text: caption, hint: hover, icon, pinned, once, cooldownSeconds, cost }) {
      if (refused !== null) return null;
      const text = writer.text(caption);
      const hint = hover === undefined ? undefined : writer.text(hover);
      if (text === null || hint === null) return null;
      const made = putButton(script, {
        text,
        ...(hint === undefined ? {} : { hint }),
        icon,
        ...(pinned ? { pinned } : {}),
        ...(once ? { once } : {}),
        ...(cooldownSeconds === null ? {} : { cooldownSeconds }),
        ...(cost.length === 0 ? {} : { cost: cost.map(({ good, amount }) => ({ good, amount })) }),
      });
      if (made.id === null) return refuse(made.refused ?? 'noFreeId');
      script = made.script;
      return made.id;
    },
    heldTribute(id) {
      if (refused !== null) return null;
      return script.tributes.some((each) => each.id === id) ? id : refuse('gone');
    },
    heldSubMap(id) {
      if (refused !== null) return null;
      return map.subMaps.has(id) ? id : refuse('gone');
    },
    rule(id, fits) {
      if (refused !== null) return null;
      const rule = script.folders.flatMap((folder) => folder.rules).find((each) => each.id === id);
      if (rule === undefined) return refuse('gone');
      return fits === undefined || fits(rule) ? id : refuse('unfit');
    },
    ruleIds(count) {
      if (refused !== null) return null;
      const taken = ruleIds(script);
      const ids: RuleId[] = [];
      for (let made = 0; made < count; made++) {
        const id = freeId('r', [...taken, ...ids]);
        if (id === null) return refuse('noFreeId');
        ids.push(id);
      }
      return ids;
    },
  };
  const rules = write(writer);
  if (refused === null && rules.length === 0) refuse('empty');
  const placed = refused === null ? folderFor(script, folder, rules) : null;
  if (placed === null || 'refused' in placed) {
    return unchanged(main, name, placed === null ? (refused ?? 'noFreeId') : placed.refused);
  }
  if (scriptRuleCount(placed.script) > MAX_SCRIPT_RULES) return unchanged(main, name, 'listFull');
  return {
    edit: {
      stage: 'rules',
      subMap,
      step: ruleStep('recipe', { name }),
      swaps: [
        { document: 'script', subMap, base: main.script, next: placed.script, parts: RECIPE_PARTS },
        recordsSwap(subMap, main.texts, records),
        { document: 'briefing', subMap, base: main.briefing, next: briefing, parts: BRIEFING_PARTS },
      ],
    },
    folder: placed.id,
    rules: rules.map((rule) => rule.id),
    refused: null,
  };
}

/** The parts of the map model a recipe's script touches: its rules, places, groups, tributes and buttons,
 *  and the placed units a new group takes in. */
const RECIPE_PARTS = ['rules', 'units'] as const;

/** The name a recipe's step takes: its new folder's, or the label of the folder it writes into. */
function folderName(script: ScriptDocument, folder: FolderChoice): string {
  if (typeof folder === 'string') return folder;
  return script.folders.find((each) => each.id === folder.held)?.label ?? folder.held;
}

/** `script` with `rules` at the end of the folder `folder` chooses, a new one at the end or one it holds,
 *  each as the editor writes a rule; or why there is none. */
function folderFor(
  script: ScriptDocument,
  folder: FolderChoice,
  rules: readonly RecipeRule[],
): { readonly script: ScriptDocument; readonly id: FolderId } | { readonly refused: RecipeRefusal } {
  const target = typeof folder === 'string' ? newFolder(script, folder) : heldFolder(script, folder.held);
  if ('refused' in target) return target;
  const { id, at } = target;
  let next = target.script;
  const folders = next.folders.map((folder, index) =>
    index === at ? { ...folder, rules: rules.reduce(addTo, folder.rules) } : folder,
  );
  next = { ...next, folders };
  for (const rule of rules) {
    // A repeating rule paced by a time or a press of its own keeps its conditions in their order, so a
    // time written last stays its pause; one without takes the editor's pause, as „Powtarzaj” gives it.
    if (rule.repeat === true && !pacesRepeats(rule.conditions)) next = setRepeat(next, rule.id, true).script;
    if (rule.goal !== undefined) {
      if (rule.active) next = setRule(next, rule.id, { setting: 'visible', value: true }).script;
      next = setRule(next, rule.id, { setting: 'objective', value: rule.goal }).script;
    }
  }
  return { script: next, id };
}

/** `script` with a new folder `name` at the end, and its id and index; or why there is none. */
function newFolder(
  script: ScriptDocument,
  name: string,
):
  | { readonly script: ScriptDocument; readonly id: FolderId; readonly at: number }
  | { readonly refused: ThingRefusal } {
  if (script.folders.length >= MAX_LIST_ENTRIES) return { refused: 'listFull' };
  const added = addFolder(script, script.folders.length);
  if (added.folder === null) return { refused: added.refused ?? 'noFreeId' };
  const id = added.folder;
  const next = setFolderLabel(added.script, id, clipText(name, MAX_LABEL_CHARS)).script;
  return { script: next, id, at: next.folders.length - 1 };
}

/** Folder `id` of `script` and its index; gone where the script no longer holds it. */
function heldFolder(
  script: ScriptDocument,
  id: FolderId,
):
  | { readonly script: ScriptDocument; readonly id: FolderId; readonly at: number }
  | { readonly refused: 'gone' } {
  const at = script.folders.findIndex((each) => each.id === id);
  return at < 0 ? { refused: 'gone' } : { script, id, at };
}

/** `rules` with `rule` at the end, checked: every line the format takes, no field left empty. */
function addTo(rules: readonly Rule[], spec: RecipeRule): Rule[] {
  for (const line of spec.conditions) ConditionLine.parse(line);
  for (const line of spec.actions) ActionLine.parse(line);
  const rule: Rule = {
    id: spec.id,
    label: clipText(spec.label, MAX_LABEL_CHARS),
    ...(spec.active ? { active: true } : {}),
    require: spec.require ?? 'all',
    conditions: [...spec.conditions],
    actions: [...spec.actions],
    ...(spec.repeat === true && pacesRepeats(spec.conditions) ? { repeat: true } : {}),
  };
  if (hasEmptyField(rule)) throw new Error(`rules: a recipe left a field of ${spec.label} empty`);
  return inserted(rules, rules.length, rule, MAX_LONG_LIST_ENTRIES);
}

/** A recipe of `name` in the main map or sub-map `subMap` refused for `why`, every document as it was. */
export const refusedRecipe = (
  map: MapContent,
  subMap: SubMapId | null,
  name: string,
  why: RecipeRefusal,
): RecipeEdit => unchanged(scopeOf(map, subMap), name, why);

/** The recipe's edit of `scope` that changes nothing, refused for `why`. */
function unchanged(scope: MapScopeModel, name: string, why: RecipeRefusal): RecipeEdit {
  const { subMap, script } = scope;
  return {
    edit: {
      stage: 'rules',
      subMap,
      step: ruleStep('recipe', { name }),
      swaps: [{ document: 'script', subMap, base: script, next: script, parts: RECIPE_PARTS }],
    },
    folder: null,
    rules: [],
    refused: why,
  };
}

/** `map` with `scope` in place of its own main map or sub-map. */
function withScope(map: MapContent, scope: MapScopeModel): MapContent {
  if (scope.subMap === null) return { ...map, main: scope };
  return { ...map, subMaps: new Map(map.subMaps).set(scope.subMap, scope) };
}
