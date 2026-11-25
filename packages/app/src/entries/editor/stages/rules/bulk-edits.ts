import type { FolderId, RuleId, ScriptDocument } from '@open-northland/data/map-format';
import { moveRule, type ScriptEdit, setRule } from '@open-northland/editor/rules';

/** One edit per rule of `ids`, each on the script the one before left, as one undo step named after
 *  the first. */
function chained(
  script: ScriptDocument,
  ids: readonly RuleId[],
  edit: (script: ScriptDocument, id: RuleId) => ScriptEdit,
): ScriptEdit {
  let first: ScriptEdit | null = null;
  let current = script;
  for (const id of ids) {
    const next = edit(current, id);
    first ??= next;
    current = next.script;
  }
  if (first === null) throw new Error('rules: a bulk edit of no rule');
  return { ...first, script: current };
}

/** The rules of `ids` left out of the game, or played again. */
export function skipRules(script: ScriptDocument, ids: readonly RuleId[], skip: boolean): ScriptEdit {
  return chained(script, ids, (current, id) => setRule(current, id, { setting: 'skip', value: skip }));
}

/** The rules of `ids` switched on or off at the start. */
export function switchRulesAtStart(
  script: ScriptDocument,
  ids: readonly RuleId[],
  active: boolean,
): ScriptEdit {
  return chained(script, ids, (current, id) => setRule(current, id, { setting: 'active', value: active }));
}

/** The rules of `ids` at the end of `folder`, in their run order. */
export function moveRulesToFolder(
  script: ScriptDocument,
  ids: readonly RuleId[],
  folder: FolderId,
): ScriptEdit {
  const order = new Map(
    script.folders.flatMap((each) => each.rules).map((rule, run) => [rule.id, run] as const),
  );
  const inRunOrder = [...ids].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  return chained(script, inRunOrder, (current, id) => {
    const target = current.folders.find((each) => each.id === folder);
    if (target === undefined) throw new Error(`rules: the script has no folder ${folder}`);
    // The position counts the folder's rules without the one that moves.
    const at = target.rules.filter((rule) => rule.id !== id).length;
    return moveRule(current, id, { folder, at });
  });
}
