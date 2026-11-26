import type { RuleId, ScriptDocument, StringsDocument } from '@open-northland/data/map-format';
import type { History, StepInfo } from '@open-northland/editor/history';
import type { ScopeDocuments } from '@open-northland/editor/model';
import type { ScriptEdit, ScriptIndex } from '@open-northland/editor/rules';
import { GOAL_KEY, VISIBLE_KEY } from './opened/about.js';
import type { LineList } from './opened/lines.js';

/** The main map's documents a rule reads, as they stood at one moment. */
export type RuleDocuments = Pick<ScopeDocuments, 'script' | 'strings'>;

/** Where the keyboard goes in a rule an undo or redo changed: a line of it, a control of „Cele misji”
 *  by its focus key, or, with null, its name. */
export type RuleFocus =
  | { readonly list: LineList; readonly at: number }
  | typeof GOAL_KEY
  | typeof VISIBLE_KEY;

/** The rule an undo or redo changed and where in it. */
export interface RuleChange {
  readonly id: RuleId;
  readonly focus: RuleFocus | null;
}

/**
 * The main map's documents as they stood before the last step, which tell what an undo or redo of it
 * changed. A step's changes reach the model before the history records the step, so a change heard
 * once the history moved on begins the next step.
 */
export function createStepWatch(scope: RuleDocuments, history: History) {
  const read = (): RuleDocuments => ({ script: scope.script, strings: scope.strings });
  let before = read();
  let now = before;
  let mark: readonly [StepInfo | null, StepInfo | null] = [history.nextUndo, history.nextRedo];
  return {
    /** Call on every change of the main map's documents. */
    heard(): void {
      if (mark[0] !== history.nextUndo || mark[1] !== history.nextRedo) {
        before = now;
        mark = [history.nextUndo, history.nextRedo];
      }
      now = read();
    },
    before: (): RuleDocuments => before,
  };
}

/** The bulk selections edits of the rule list were made with, which an undo or redo of such an edit
 *  brings back in place of opening a rule. */
export function createBulkSteps() {
  const made = new WeakMap<
    ScriptDocument,
    { readonly base: ScriptDocument; readonly picks: readonly RuleId[] }
  >();
  return {
    /** Edit `edit` was made over the bulk selection `picks`. */
    made(edit: ScriptEdit, picks: readonly RuleId[]): void {
      made.set(edit.script, { base: edit.base, picks });
    },
    /** The selection of the bulk edit the step from `before` to `now` undid or redid, or null. */
    picks(before: ScriptDocument, now: ScriptDocument): readonly RuleId[] | null {
      const undone = made.get(before);
      if (undone?.base === now) return undone.picks;
      const redone = made.get(now);
      return redone?.base === before ? redone.picks : null;
    },
  };
}

/** What a step changed between `before` and the documents in place: the first rule whose object
 *  changed, else the first rule that names a text whose record changed. */
export function changedByStep(
  before: RuleDocuments,
  scope: RuleDocuments,
  index: ScriptIndex,
): RuleChange | null {
  return changedRule(before.script, scope.script) ?? changedText(before.strings, scope.strings, index);
}

/** The first rule of `now` that is not the object it was in `before`, and where: its first line that
 *  is not, a line that went naming the line before it, else the objective's text or switch, else none.
 *  The documents share what an edit left unchanged. */
function changedRule(before: ScriptDocument, now: ScriptDocument): RuleChange | null {
  const was = new Map(before.folders.flatMap((folder) => folder.rules.map((rule) => [rule.id, rule])));
  for (const rule of now.folders.flatMap((folder) => folder.rules)) {
    const held = was.get(rule.id);
    if (held === rule) continue;
    for (const list of ['conditions', 'actions'] as const) {
      const lines: readonly unknown[] = rule[list];
      const earlier: readonly unknown[] = held?.[list] ?? [];
      const at = lines.findIndex((line, n) => line !== earlier[n]);
      const changed = at >= 0 ? at : lines.length < earlier.length ? lines.length - 1 : -1;
      if (changed >= 0) return { id: rule.id, focus: { list, at: changed } };
    }
    if (held !== undefined && held.goalText !== rule.goalText) return { id: rule.id, focus: GOAL_KEY };
    if (held !== undefined && held.visible !== rule.visible) return { id: rule.id, focus: VISIBLE_KEY };
    return { id: rule.id, focus: null };
  }
  return null;
}

/** The first rule that names a text whose record is not the object it was, or went, at the line or
 *  the objective that names it. */
function changedText(before: StringsDocument, now: StringsDocument, index: ScriptIndex): RuleChange | null {
  const was = new Map<string, unknown>(Object.entries(before.texts));
  const is = new Map<string, unknown>(Object.entries(now.texts));
  for (const id of new Set([...was.keys(), ...is.keys()])) {
    if (was.get(id) === is.get(id)) continue;
    for (const use of index.usesOf(id)) {
      if (use.where === 'line') return { id: use.rule, focus: { list: use.list, at: use.index } };
      if (use.where === 'goalText') return { id: use.rule, focus: GOAL_KEY };
    }
  }
  return null;
}
