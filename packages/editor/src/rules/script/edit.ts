import type { ScriptDocument, SubMapId } from '@open-northland/data/map-format';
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
  | 'deleteSignal';

/** A script made from the current one by one edit, the name of its undo step and the parts of the
 *  map model it touched. */
export interface ScriptEdit {
  readonly script: ScriptDocument;
  readonly step: CatalogueText;
  readonly parts: readonly ModelPart[];
}

export function ruleStep(step: RuleStep, params: CatalogueText['params'] = {}): CatalogueText {
  return { key: `rules.steps.${step}`, params };
}

/** A string keeps two bytes per UTF-16 code unit. */
const BYTES_PER_CODE_UNIT = 2;

const textUnits = (value: unknown): number => JSON.stringify(value)?.length ?? 0;

/**
 * Puts the script of `edit` in place of the script of `subMap`, which it was made from, and records
 * the undo step. An edit that changed nothing records none.
 */
export function commitScriptEdit(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  edit: ScriptEdit,
): void {
  const scope = subMap === null ? model.main : model.subMaps.get(subMap);
  if (scope === undefined) throw new Error(`rules: the map has no sub-map ${subMap}`);
  const before = scope.script;
  const { script: after, step, parts } = edit;
  if (after === before) return;
  const put = (script: ScriptDocument) => model.setDocument(subMap, 'script', script, parts);
  put(after);
  history.record({
    stage: 'rules',
    subMap,
    name: step,
    bytes: heldBytes(before, after),
    apply: () => put(after),
    revert: () => put(before),
  });
}

/**
 * What a step that swaps `before` and `after` holds beyond the script in place: the text of every
 * rule and list entry the two do not share, and of every other part that differs.
 */
function heldBytes(before: ScriptDocument, after: ScriptDocument): number {
  let units = 0;
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof ScriptDocument>;
  for (const key of keys) {
    const old: unknown = before[key];
    const next: unknown = after[key];
    if (old === next) continue;
    if (key === 'folders') {
      const rules = (script: ScriptDocument) => script.folders.flatMap((folder) => folder.rules);
      units += unsharedUnits(rules(before), rules(after));
      units += unsharedUnits(before.folders, after.folders, ({ rules: _, ...head }) => textUnits(head));
    } else if (Array.isArray(old) && Array.isArray(next)) units += unsharedUnits(old, next);
    else units += textUnits(old) + textUnits(next);
  }
  return units * BYTES_PER_CODE_UNIT;
}

/** The text units `measure` gives the items of `a` and `b` that the other list does not hold. */
function unsharedUnits<Item>(
  a: readonly Item[],
  b: readonly Item[],
  measure: (item: Item) => number = textUnits,
): number {
  const inA = new Set(a);
  const inB = new Set(b);
  const sum = (items: readonly Item[], other: ReadonlySet<Item>) =>
    items.reduce((units, item) => (other.has(item) ? units : units + measure(item)), 0);
  return sum(a, inB) + sum(b, inA);
}
