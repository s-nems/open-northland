import type { MetaDocument, ScriptDocument, SubMapId } from '@open-northland/data/map-format';
import type { History } from '../../history/index.js';
import type { CatalogueText, MapModel, ModelPart } from '../../model/index.js';

/** The undo steps of the rules, each a key under `rules.steps` of the editor catalogue. */
export type RuleStep =
  | 'newRule'
  | 'deleteRules'
  | 'moveRule'
  | 'label'
  | 'active'
  | 'visible'
  | 'goalText'
  | 'require'
  | 'skip'
  | 'repeat'
  | 'newCondition'
  | 'newAction'
  | 'changeCondition'
  | 'changeAction'
  | 'deleteCondition'
  | 'deleteAction'
  | 'moveAction'
  | 'newFolder'
  | 'folderLabel'
  | 'deletePlace'
  | 'deleteGroup'
  | 'deleteTribute'
  | 'deleteSignal'
  | 'duplicateRule'
  | 'duplicateFolder'
  | 'moveRules'
  | 'activeRules'
  | 'inactiveRules'
  | 'skipRules'
  | 'restoreRules'
  | 'replaceSeat'
  | 'replacePlace'
  | 'shiftTimes'
  | 'bothWays'
  | 'unlock'
  | 'ending';

/** A script made from `base` by one edit, the name of its undo step and the parts of the map model it
 *  touched. `script` is `base` itself when the edit changed nothing. */
export interface ScriptEdit {
  readonly base: ScriptDocument;
  readonly script: ScriptDocument;
  readonly step: CatalogueText;
  readonly parts: readonly ModelPart[];
}

/** A script edit of the main map that changes the meta document too, from `baseMeta` to `meta`. */
export type MetaScriptEdit = ScriptEdit & {
  readonly baseMeta: MetaDocument;
  readonly meta: MetaDocument;
};

export function ruleStep(step: RuleStep, params: CatalogueText['params'] = {}): CatalogueText {
  return { key: `rules.steps.${step}`, params };
}

/** Bytes of heap a script's objects hold per character of their JSON text: 1.6 measured over the
 *  rules of a script of the largest content script's size, 2.0 over the small test script (V8). */
const HEAP_BYTES_PER_TEXT_CHAR = 2;

const textChars = (value: unknown): number => JSON.stringify(value)?.length ?? 0;

/**
 * Puts the script of `edit` in place of the script of `subMap` and records the undo step. Refuses an
 * edit made from another script than the one in place, which would undo the edits in between. An
 * edit that changed nothing records none.
 */
export function commitScriptEdit(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  edit: ScriptEdit,
): void {
  commitEdit(model, history, subMap, edit, null);
}

/** As {@link commitScriptEdit} for the main map, with the meta document of `edit` put in place and
 *  undone in the same step; refuses an edit made from another meta document than the one in place. */
export function commitEndingEdit(model: MapModel, history: History, edit: MetaScriptEdit): void {
  commitEdit(model, history, null, edit, { base: edit.baseMeta, next: edit.meta });
}

/** The parts of the model a change of the meta document's ending touches. */
const META_PARTS = ['rules'] as const;

function commitEdit(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  edit: ScriptEdit,
  meta: { readonly base: MetaDocument; readonly next: MetaDocument } | null,
): void {
  const scope = subMap === null ? model.main : model.subMaps.get(subMap);
  if (scope === undefined) throw new Error(`rules: the map has no sub-map ${subMap}`);
  const { base, script: after, step, parts } = edit;
  if (base !== scope.script)
    throw new Error('rules: the edit was made from another script than the one in place');
  if (meta !== null && meta.base !== model.meta) {
    throw new Error('rules: the edit was made from another meta document than the one in place');
  }
  if (after === base && (meta === null || meta.next === meta.base)) return;
  const put = (script: ScriptDocument, metaDocument: MetaDocument | undefined) => {
    if (metaDocument !== undefined && metaDocument !== model.meta) model.setMeta(metaDocument, META_PARTS);
    if (script !== scope.script) model.setDocument(subMap, 'script', script, parts);
  };
  put(after, meta?.next);
  const metaChars = meta === null ? 0 : changedChars(meta.base, meta.next);
  history.record({
    stage: 'rules',
    subMap,
    name: step,
    bytes: heldBytes(base, after) + metaChars * HEAP_BYTES_PER_TEXT_CHAR,
    apply: () => put(after, meta?.next),
    revert: () => put(base, meta?.base),
  });
}

/**
 * The heap a step that swaps `before` and `after` holds beyond the script in place: the objects of the
 * side the model does not hold, the larger side taken. They are the rules and list entries the two
 * do not share, and every other part that differs, estimated from their text.
 */
function heldBytes(before: ScriptDocument, after: ScriptDocument): number {
  const sides = { before: 0, after: 0 };
  const add = ([a, b]: readonly [number, number]) => {
    sides.before += a;
    sides.after += b;
  };
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof ScriptDocument>;
  for (const key of keys) {
    const old: unknown = before[key];
    const next: unknown = after[key];
    if (old === next) continue;
    if (key === 'folders') {
      const rules = (script: ScriptDocument) => script.folders.flatMap((folder) => folder.rules);
      add(unsharedChars(rules(before), rules(after)));
      add(unsharedChars(before.folders, after.folders, ({ rules: _, ...head }) => textChars(head)));
    } else if (Array.isArray(old) && Array.isArray(next)) add(unsharedChars(old, next));
    else add([textChars(old), textChars(next)]);
  }
  return Math.max(sides.before, sides.after) * HEAP_BYTES_PER_TEXT_CHAR;
}

/** The text characters of the fields `next` changes in `base`, the larger side of each taken. */
function changedChars(base: MetaDocument, next: MetaDocument): number {
  const keys = new Set([...Object.keys(base), ...Object.keys(next)]) as Set<keyof MetaDocument>;
  let chars = 0;
  for (const key of keys) {
    if (base[key] !== next[key]) chars += Math.max(textChars(base[key]), textChars(next[key]));
  }
  return chars;
}

/** The text characters `measure` gives the items of `a` that `b` does not hold, and of `b` that `a`
 *  does not hold. */
function unsharedChars<Item>(
  a: readonly Item[],
  b: readonly Item[],
  measure: (item: Item) => number = textChars,
): readonly [number, number] {
  const inA = new Set(a);
  const inB = new Set(b);
  const sum = (items: readonly Item[], other: ReadonlySet<Item>) =>
    items.reduce((chars, item) => (other.has(item) ? chars : chars + measure(item)), 0);
  return [sum(a, inB), sum(b, inA)];
}
