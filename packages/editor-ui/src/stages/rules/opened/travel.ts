import type { ScopeDocuments } from '@open-northland/editor/model';
import type { ScriptEdit, ScriptIndex } from '@open-northland/editor/rules';
import {
  type ActionLine,
  type ConditionLine,
  type FolderId,
  GOAL_FIELDS,
  type LineField,
  RESULT_FIELDS,
  type RuleId,
  type ScriptDocument,
  storedIn,
  type TextsDocument,
} from '@open-northland/map-format';
import type { LineList } from '../../../rule-lines/lines.js';
import { COUNTDOWN_KEY, COUNTER_KEY, GOAL_KEY, SEAT_KEY, VISIBLE_KEY } from './about.js';
import { STATE_KEYS, type StateKey } from './head.js';

/** The main map's documents a rule reads, as they stood at one moment. */
export type RuleDocuments = Pick<ScopeDocuments, 'script' | 'texts'>;

/** Where the keyboard goes in a rule an undo or redo changed, the control that changed: a line of it,
 *  on the field of it that changed where one did, a control of the state row or of „Cele misji” by its
 *  focus key, or, with null, its name. */
export type RuleFocus =
  | { readonly list: LineList; readonly at: number; readonly field: string | null }
  | typeof GOAL_KEY
  | typeof VISIBLE_KEY
  | typeof SEAT_KEY
  | typeof COUNTER_KEY
  | typeof COUNTDOWN_KEY
  | StateKey;

/** The rule an undo or redo changed and where in it. */
export interface RuleChange {
  readonly id: RuleId;
  readonly focus: RuleFocus | null;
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
 *  changed, the opened rule `open` first, as a line moved to another rule changes two, else the first
 *  rule that names a text whose record changed. */
export function changedByStep(
  before: RuleDocuments,
  scope: RuleDocuments,
  index: ScriptIndex,
  writtenFrom: (text: string) => RuleId | undefined,
  open: RuleId | null = null,
): RuleChange | null {
  return (
    changedRule(before.script, scope.script, open) ??
    changedText(before.texts, scope.texts, index, writtenFrom)
  );
}

/** The first rule of `now` that is not the object it was in `before`, and where: its first line that
 *  is not, a line that went naming the line before it, else the objective's text, switch, counter or
 *  countdown, else none. The documents share what an edit left unchanged. */
function changedRule(before: ScriptDocument, now: ScriptDocument, open: RuleId | null): RuleChange | null {
  const was = new Map(before.folders.flatMap((folder) => folder.rules.map((rule) => [rule.id, rule])));
  const rules = now.folders.flatMap((folder) => folder.rules);
  const opened = rules.filter((rule) => rule.id === open);
  for (const rule of [...opened, ...rules]) {
    const held = was.get(rule.id);
    if (held === rule) continue;
    const tables: readonly LineTable[] = [
      { list: 'conditions', was: held?.conditions ?? [], now: rule.conditions },
      { list: 'actions', was: held?.actions ?? [], now: rule.actions },
    ];
    for (const table of tables) {
      const { list, was: earlier, now: lines } = table;
      const at = lines.findIndex((line, n) => line !== earlier[n]);
      const changed = at >= 0 ? at : lines.length < earlier.length ? lines.length - 1 : -1;
      if (changed >= 0) {
        const field = at >= 0 ? changedField(table, at) : null;
        return { id: rule.id, focus: { list, at: changed, field } };
      }
    }
    if (held === undefined) return { id: rule.id, focus: null };
    if (held.objective !== rule.objective) return { id: rule.id, focus: GOAL_KEY };
    if (held.visible !== rule.visible) return { id: rule.id, focus: VISIBLE_KEY };
    if (held.objectiveSeat !== rule.objectiveSeat) return { id: rule.id, focus: SEAT_KEY };
    if (held.objectiveCounter !== rule.objectiveCounter) return { id: rule.id, focus: COUNTER_KEY };
    if (held.objectiveCountdown !== rule.objectiveCountdown) return { id: rule.id, focus: COUNTDOWN_KEY };
    if (held.active !== rule.active) return { id: rule.id, focus: STATE_KEYS.active };
    if (held.skip !== rule.skip) return { id: rule.id, focus: STATE_KEYS.skip };
    if (held.repeat !== rule.repeat)
      return { id: rule.id, focus: rule.repeat === true ? STATE_KEYS.repeat : STATE_KEYS.once };
    if (held.require !== rule.require) return { id: rule.id, focus: STATE_KEYS.require };
    return { id: rule.id, focus: null };
  }
  return null;
}

/**
 * The folder heading a step that changed no rule leads to: the first folder of `now` it named anew or
 * brought back, else, for a folder it removed, the folder that now holds that folder's first rule or
 * the one before its place. Null when no folder's name changed and the folders stayed.
 */
export function changedFolder(before: ScriptDocument, now: ScriptDocument): FolderId | null {
  const was = new Map(before.folders.map((folder) => [folder.id, folder]));
  const named = now.folders.find((folder) => {
    const held = was.get(folder.id);
    return held === undefined || held.label !== folder.label;
  });
  if (named !== undefined) return named.id;
  const kept = new Set(now.folders.map((folder) => folder.id));
  const at = before.folders.findIndex((folder) => !kept.has(folder.id));
  const gone = before.folders[at];
  if (gone === undefined) return null;
  const first = gone.rules[0]?.id;
  const joined = now.folders.find((folder) => folder.rules.some((rule) => rule.id === first));
  return (joined ?? now.folders[Math.max(at - 1, 0)])?.id ?? null;
}

/** One list of a rule as an edit found it and as it left it. */
type LineTable =
  | {
      readonly list: 'conditions';
      readonly was: readonly ConditionLine[];
      readonly now: readonly ConditionLine[];
    }
  | { readonly list: 'actions'; readonly was: readonly ActionLine[]; readonly now: readonly ActionLine[] };

/** The stored fields of line `at` as the edit left it, none for a line it removed. */
function fieldsAt(table: LineTable, at: number): readonly LineField[] {
  if (table.list === 'conditions') {
    const line = table.now[at];
    return line === undefined ? [] : GOAL_FIELDS[line.kind];
  }
  const line = table.now[at];
  return line === undefined ? [] : RESULT_FIELDS[line.kind];
}

/** The first field line `at` of `table` holds otherwise than it did, both lines of one opcode; null for
 *  a line the edit made or for lines of two opcodes. */
function changedField(table: LineTable, at: number): string | null {
  const was = table.was[at];
  const now = table.now[at];
  if (was === undefined || now === undefined || was.kind !== now.kind) return null;
  const field = fieldsAt(table, at).find(
    ({ name }) => JSON.stringify(storedIn(was, name)) !== JSON.stringify(storedIn(now, name)),
  );
  return field?.name ?? null;
}

/** The first rule that names a text whose record is not the object it was, or went, at the line or
 *  the objective that names it: the rule the text was last written from while that rule still names it,
 *  else the first in run order. */
function changedText(
  before: TextsDocument,
  now: TextsDocument,
  index: ScriptIndex,
  writtenFrom: (text: string) => RuleId | undefined,
): RuleChange | null {
  const was = new Map<string, unknown>(Object.entries(before.texts));
  const is = new Map<string, unknown>(Object.entries(now.texts));
  for (const id of new Set([...was.keys(), ...is.keys()])) {
    if (was.get(id) === is.get(id)) continue;
    const from = writtenFrom(id);
    const uses = index.usesOf(id);
    for (const use of [...uses.filter((each) => 'rule' in each && each.rule === from), ...uses]) {
      if (use.where === 'line')
        return { id: use.rule, focus: { list: use.list, at: use.index, field: null } };
      if (use.where === 'objective') return { id: use.rule, focus: GOAL_KEY };
    }
  }
  return null;
}
