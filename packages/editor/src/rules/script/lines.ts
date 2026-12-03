import {
  ActionLine,
  ConditionLine,
  GOAL_FIELDS,
  holdsTime,
  type LineField,
  MAX_LIST_ENTRIES,
  RESULT_FIELDS,
  type Rule,
  type RuleId,
  type ScriptDocument,
} from '@open-northland/map-format';
import type { IdRefusal } from '../../model/index.js';
import {
  type ActionKind,
  type CatalogueEntry,
  type ConditionKind,
  GOAL_ROWS,
  type Neutral,
  RESULT_ROWS,
  type RuleCategory,
  SEAT_TRIBE,
  SHORTCUT_ROWS,
  type Shortcut,
} from '../catalogue.js';
import { type RuleStep, ruleStep, type ScriptEdit } from './edit.js';
import { isPeopleLine, ownGroups } from './people.js';
import {
  editorPause,
  isTime,
  type Paced,
  type PacedEdit,
  pacedEdit,
  pausable,
  repeatTimes,
  takesNoSecondTime,
  withPause,
} from './repeat.js';
import {
  addRule,
  inserted,
  type RulePlace,
  removedAt,
  ruleEdit,
  ruleOf,
  setRule,
  withRule,
} from './rules.js';
import { actionRowAt, entryWrites, shortcutLines } from './shortcuts.js';

/** A catalogue row of any opcode, as far as its neutral and starting values go. */
interface Neutrals {
  readonly category: RuleCategory;
  readonly optional?: Readonly<Record<string, Neutral>>;
  readonly starts?: Readonly<Record<string, unknown>>;
}
const goalRows: Readonly<Record<ConditionKind, Neutrals>> = GOAL_ROWS;
const resultRows: Readonly<Record<ActionKind, Neutrals>> = RESULT_ROWS;

/** A new line of `kind`: required fields unfilled but those its row starts, optional ones at rest (a
 *  seat's tribe waits for the seat). */
function blankFields(kind: string, fields: readonly LineField[], { optional, starts }: Neutrals) {
  const values = fields.map(({ name }) => {
    const neutral = optional?.[name];
    const start = neutral === undefined ? starts?.[name] : neutral;
    return [name, start === undefined || start === SEAT_TRIBE ? null : start] as const;
  });
  return { kind: kind, ...Object.fromEntries(values) };
}

// Every field of the opcode is present, so the record is that opcode's line.
export const blankGoal = (kind: ConditionKind): ConditionLine =>
  blankFields(kind, GOAL_FIELDS[kind], goalRows[kind]) as unknown as ConditionLine;
export const blankResult = (kind: ActionKind): ActionLine =>
  blankFields(kind, RESULT_FIELDS[kind], resultRows[kind]) as unknown as ActionLine;

/** A condition or an action, with the list it goes into. */
export type ListedLine =
  | { readonly list: 'conditions'; readonly line: ConditionLine }
  | { readonly list: 'actions'; readonly line: ActionLine };

const ADDED = { conditions: 'newCondition', actions: 'newAction' } as const;
const CHANGED = { conditions: 'changeCondition', actions: 'changeAction' } as const;
const DELETED = { conditions: 'deleteCondition', actions: 'deleteAction' } as const;

/** Refuses a line the format refuses, such as a value outside its field's range. */
function checked({ list, line }: ListedLine): void {
  const valid = (list === 'conditions' ? ConditionLine : ActionLine).safeParse(line).success;
  if (!valid) throw new RangeError(`rules: the format refuses the line ${JSON.stringify(line)}`);
}

function lineAt<Line>(lines: readonly Line[], index: number): Line {
  const line = lines[index];
  if (line === undefined) throw new RangeError(`rules: no line ${index} in a list of ${lines.length}`);
  return line;
}

/**
 * Why an edit left the script as it was, for the note that tells the author. `oneInterval`: a repeating
 * rule paces on one interval and this one has it, so a second `timePassed` would
 * turn it into a plain condition; the author changes the interval instead.
 */
type LineRefusal = 'oneInterval';

/** An added line, how it changed the rule's pace, or why the edit left the script as it was. */
type AddedLine = PacedEdit & { readonly refused: LineRefusal | null };

/**
 * `added` as the last condition or action of rule `id`. Where the editor minds the pause, in a
 * repeating rule whose every condition must hold, the pause stays last: a new `timePassed` takes the
 * front as the interval and removes the pause, a rule with an interval refuses it, and a new
 * `randomTimePassed` removes the pause too.
 */
export function addLine(script: ScriptDocument, id: RuleId, added: ListedLine): AddedLine {
  checked(added);
  const rule = ruleOf(script, id);
  const step = ADDED[added.list];
  const second = added.list === 'conditions' && added.line.kind === 'timePassed' && takesNoSecondTime(rule);
  if (second) return { ...ruleEdit(script, script, ruleStep(step)), pause: null, refused: 'oneInterval' };
  return { ...pacedEdit(script, id, step, withAdded(rule, added)), refused: null };
}

/** `rule` with `added` written where {@link addLine} writes it, and how that changed its pace. */
export function withAdded(rule: Rule, added: ListedLine): Paced {
  if (added.list === 'actions') {
    const actions = inserted(rule.actions, rule.actions.length, added.line, MAX_LIST_ENTRIES);
    return { rule: { ...rule, actions }, pause: null };
  }
  const { line } = added;
  const { conditions } = rule;
  const pause = pausable(rule) ? repeatTimes(rule).pause : undefined;
  if (!pausable(rule) || !isTime(line)) {
    const at = pause ?? conditions.length;
    return { rule: { ...rule, conditions: inserted(conditions, at, line, MAX_LIST_ENTRIES) }, pause: null };
  }
  const kept = pause === undefined ? conditions : removedAt(conditions, pause);
  const at = line.kind === 'timePassed' ? 0 : kept.length;
  const timed = { ...rule, conditions: inserted(kept, at, line, MAX_LIST_ENTRIES) };
  return { rule: timed, pause: pause === undefined ? null : 'removed' };
}

/** Whether a line of `from` may be replaced by one of `to`: of its own opcode, or a line that gives
 *  people by the other one, as its count switches it. */
function replaceable(from: ConditionLine | ActionLine, to: ConditionLine | ActionLine): boolean {
  return from.kind === to.kind || (isPeopleLine(from) && isPeopleLine(to));
}

/**
 * The line `index` of rule `id` replaced by `replaced`, a line of the same opcode with other values,
 * or a line that gives people by the other one of the two. An action is addressed by the first line
 * of its row (`actionRows`): a shortcut's row takes both of its lines from the new first one, and a
 * line that gives people keeps its equipment after it.
 */
export function setLine(script: ScriptDocument, id: RuleId, index: number, replaced: ListedLine): ScriptEdit {
  checked(replaced);
  const next = withRule(script, id, (rule) => {
    const lines: readonly (ConditionLine | ActionLine)[] = rule[replaced.list];
    const current = lineAt(lines, index);
    if (!replaceable(current, replaced.line)) {
      throw new Error(`rules: a ${current.kind} line cannot become a ${replaced.line.kind} line`);
    }
    if (replaced.list === 'conditions') {
      return {
        ...rule,
        conditions: rule.conditions.map((line, at) => (at === index ? replaced.line : line)),
      };
    }
    const { count, shortcut } = actionRowAt(rule.actions, index, ownGroups(script));
    const written =
      count === 1 || shortcut === null ? [replaced.line] : shortcutLines(shortcut, replaced.line);
    return {
      ...rule,
      actions: [...rule.actions.slice(0, index), ...written, ...rule.actions.slice(index + written.length)],
    };
  });
  return ruleEdit(script, next, ruleStep(CHANGED[replaced.list]));
}

/**
 * Rule `id` without line `index` of `list`; an action row a shortcut wrote goes with both its lines,
 * and a line that gives people with its equipment. A
 * repeating rule that loses its last time condition gets the default pause back where every condition
 * must hold; it is unpaced where not, or where the author removed the pause itself, read as the pause
 * or standing alone.
 */
export function deleteLine(
  script: ScriptDocument,
  id: RuleId,
  list: ListedLine['list'],
  index: number,
): PacedEdit {
  return pacedEdit(script, id, DELETED[list], withoutLine(script, ruleOf(script, id), list, index));
}

/** `rule` without line `index` of `list` as {@link deleteLine} leaves it, and how that changed its pace. */
export function withoutLine(
  script: ScriptDocument,
  rule: Rule,
  list: ListedLine['list'],
  index: number,
): Paced {
  if (list === 'actions') {
    const { count } = actionRowAt(rule.actions, index, ownGroups(script));
    const actions = [...rule.actions.slice(0, index), ...rule.actions.slice(index + count)];
    return { rule: { ...rule, actions }, pause: null };
  }
  const removed = lineAt(rule.conditions, index);
  const next = { ...rule, conditions: removedAt(rule.conditions, index) };
  if (rule.repeat !== true || !isTime(removed) || holdsTime(next.conditions))
    return { rule: next, pause: null };
  if (!pausable(rule) || index === repeatTimes(rule).pause || index === editorPause(rule))
    return { rule: next, pause: 'unpaced' };
  return { rule: withPause(next), pause: 'added' };
}

/**
 * The action row starting at line `from` of rule `id` moved to line `to`, counted without it. `to`
 * must start a row of the other actions, read with the script's own groups, or follow the last, so a
 * shortcut's two lines, or a line that gives people and its equipment, stay together. An own group's
 * equip lines already follow its line, so taking a row away joins no line to another's equipment.
 */
export function moveAction(script: ScriptDocument, id: RuleId, from: number, to: number): ScriptEdit {
  const own = ownGroups(script);
  const next = withRule(script, id, (rule) => {
    const { count } = actionRowAt(rule.actions, from, own);
    if (from === to) return rule;
    const moved = rule.actions.slice(from, from + count);
    const rest = [...rule.actions.slice(0, from), ...rule.actions.slice(from + count)];
    if (to !== rest.length) actionRowAt(rest, to, own);
    return { ...rule, actions: [...rest.slice(0, to), ...moved, ...rest.slice(to)] };
  });
  return ruleEdit(script, next, ruleStep('moveAction'));
}

/** `first` and the line its shortcut writes after it, as the last actions of rule `id`. */
export function addShortcut(
  script: ScriptDocument,
  id: RuleId,
  shortcut: Shortcut,
  first: ActionLine,
): ScriptEdit {
  const lines = shortcutLines(shortcut, first);
  for (const line of lines) checked({ list: 'actions', line });
  const next = withRule(script, id, (rule) => {
    const once = inserted(rule.actions, rule.actions.length, lines[0], MAX_LIST_ENTRIES);
    return { ...rule, actions: inserted(once, once.length, lines[1], MAX_LIST_ENTRIES) };
  });
  return ruleEdit(script, next, ruleStep('newAction'));
}

/** The steps of a new rule that holds one line for the author to finish: a rule that waits for a
 *  tribute's payment, or one that sends a signal. */
export type LinedRuleStep = 'paidRule' | 'sendingRule' | 'chestRule';

/** The script with a new rule at `place` named `label`, on at the start, holding `added` alone; one step
 *  named `step`, refused once the rule ids ran out. */
export function addRuleWith(
  script: ScriptDocument,
  place: RulePlace,
  label: string | undefined,
  added: ListedLine,
  step: LinedRuleStep,
): ScriptEdit & { readonly rule: RuleId | null; readonly refused: IdRefusal | null } {
  const made = addRule(script, place);
  if (made.rule === null)
    return { ...ruleEdit(script, script, ruleStep(step)), rule: null, refused: made.refused };
  const named = setRule(made.script, made.rule, { setting: 'label', value: label }).script;
  const lined = addLine(named, made.rule, added).script;
  return { ...ruleEdit(script, lined, ruleStep(step)), rule: made.rule, refused: null };
}

/**
 * What picker entry `entry` writes ({@link entryWrites}) as the last line of rule `id`: a blank
 * condition through {@link addLine}, which minds the pause, a blank action, or a shortcut's two lines.
 */
export function addEntry(script: ScriptDocument, id: RuleId, entry: CatalogueEntry): AddedLine {
  const writes = entryWrites(entry);
  switch (writes.writes) {
    case 'condition':
      return addLine(script, id, { list: 'conditions', line: blankGoal(writes.kind) });
    case 'action':
      return addLine(script, id, { list: 'actions', line: blankResult(writes.kind) });
    case 'shortcut': {
      const first = blankResult(SHORTCUT_ROWS[writes.shortcut].first);
      // An action changes no rule's pace and is never refused.
      return { ...addShortcut(script, id, writes.shortcut, first), pause: null, refused: null };
    }
  }
}

/** The steps of turning a shortcut on and off, by the shortcut. */
const SHORTCUT_STEPS = {
  bothWays: 'bothWays',
  unlockHouse: 'unlock',
  unlockJob: 'unlock',
  unlockGood: 'unlock',
} as const satisfies Readonly<Record<Shortcut, RuleStep>>;

/**
 * The action at line `index` of rule `id` with its shortcut on or off: on writes the shortcut's second
 * line after a line that starts one, off takes the second line out and leaves the first alone. A row
 * already as asked stays as it is.
 */
export function setShortcut(script: ScriptDocument, id: RuleId, index: number, on: boolean): ScriptEdit {
  const rule = ruleOf(script, id);
  const { count, shortcut } = actionRowAt(rule.actions, index, ownGroups(script));
  const first = rule.actions[index];
  if (shortcut === null || first === undefined) {
    throw new Error(`rules: the action ${index} of ${id} starts no shortcut`);
  }
  const step = ruleStep(SHORTCUT_STEPS[shortcut]);
  if ((count === 2) === on) return ruleEdit(script, script, step);
  const actions = on
    ? inserted(rule.actions, index + 1, shortcutLines(shortcut, first)[1], MAX_LIST_ENTRIES)
    : removedAt(rule.actions, index + 1);
  return ruleEdit(
    script,
    withRule(script, id, () => ({ ...rule, actions })),
    step,
  );
}
