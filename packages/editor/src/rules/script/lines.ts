import {
  ActionLine,
  ConditionLine,
  holdsPress,
  MAX_RULE_LINES,
  type Rule,
  type RuleId,
  type ScriptDocument,
  type TributeId,
} from '@open-northland/map-format';
import { type CatalogueEntry, familyOf, SHORTCUT_ROWS, type Shortcut } from '../catalogue.js';
import { startedSlot } from '../slots.js';
import { blankGoal, blankResult } from './blank.js';
import { type RuleStep, ruleStep, type ScriptEdit } from './edit.js';
import { ownGroups } from './people.js';
import {
  editorPause,
  isTime,
  type Paced,
  type PacedEdit,
  pacedEdit,
  pacesRepeats,
  pausable,
  repeatTimes,
  takesNoSecondTime,
  withPause,
} from './repeat.js';
import {
  addRule,
  inserted,
  type RulePlace,
  type RuleRefusal,
  removedAt,
  ruleEdit,
  ruleOf,
  setRule,
  withRule,
} from './rules.js';
import { type ActionRow, actionRowAt, entryWrites, shortcutLines, shortcutStartedBy } from './shortcuts.js';

/** A condition or an action, with the list it goes into. */
export type ListedLine =
  | { readonly list: 'conditions'; readonly line: ConditionLine }
  | { readonly list: 'actions'; readonly line: ActionLine };

const ADDED = { conditions: 'newCondition', actions: 'newAction' } as const;
const CHANGED = { conditions: 'changeCondition', actions: 'changeAction' } as const;
const DELETED = { conditions: 'deleteCondition', actions: 'deleteAction' } as const;
const LIST_TABLES = { conditions: 'goals', actions: 'results' } as const;
/** The line that opens a tribute, and the line that sets one of its prices: the game counts a tribute
 *  opened without a price as paid at once. */
const OPENS_TRIBUTE = 'openTribute';
const PRICES_TRIBUTE = 'addTributeGoods';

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
 * `randomTimePassed` removes the pause too. A condition that waits for a press or an answer makes the
 * rule repeat.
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
    const actions = inserted(rule.actions, rule.actions.length, added.line, MAX_RULE_LINES);
    return { rule: { ...rule, actions }, pause: null };
  }
  const { line } = added;
  const { conditions } = rule;
  const pause = pausable(rule) ? repeatTimes(rule).pause : undefined;
  if (!pausable(rule) || !isTime(line)) {
    // A press or an answer comes again and again, and a rule that fired once would hear the first
    // alone: where every condition must hold the rule starts to repeat, paced by those acts, and the
    // author may switch it back. The editor's own pause goes, since it would swallow the acts that
    // come within it.
    if (holdsPress([line]) && rule.require === 'all') {
      const own = pausable(rule) ? editorPause(rule) : undefined;
      const kept = own === undefined ? conditions : removedAt(conditions, own);
      const at = own === undefined ? (pause ?? kept.length) : kept.length;
      return {
        rule: { ...rule, repeat: true, conditions: inserted(kept, at, line, MAX_RULE_LINES) },
        pause: own === undefined ? null : 'removed',
      };
    }
    const at = pause ?? conditions.length;
    return { rule: { ...rule, conditions: inserted(conditions, at, line, MAX_RULE_LINES) }, pause: null };
  }
  const kept = pause === undefined ? conditions : removedAt(conditions, pause);
  const at = line.kind === 'timePassed' ? 0 : kept.length;
  const timed = { ...rule, conditions: inserted(kept, at, line, MAX_RULE_LINES) };
  return { rule: timed, pause: pause === undefined ? null : 'removed' };
}

/** Whether a line of `from` may be replaced by one of `to`: of its own kind, or of another kind of its
 *  family, which the line switches to. */
function replaceable(list: ListedLine['list'], from: string, to: string): boolean {
  return from === to || familyOf(LIST_TABLES[list], from)?.kinds.includes(to) === true;
}

/** The lines that stand for the action row `row` once its first line became `line` of another kind:
 *  the line alone, or both lines of the shortcut it starts where the row held a shortcut's two. */
function switchedRow({ count, shortcut }: ActionRow, line: ActionLine): readonly ActionLine[] {
  const pair = shortcut === null || count !== 2 ? null : shortcutStartedBy(line.kind);
  return pair === null ? [line] : shortcutLines(pair, line);
}

/**
 * The line `index` of rule `id` replaced by `replaced`, a line of the same kind with other values or of
 * another kind of its family. An action is addressed by the first line of its row (`actionRows`): a
 * shortcut's row takes both of its lines from the new first one, a line that gives people keeps its
 * equipment after it, and a line of another kind takes the place of its whole row.
 */
export function setLine(script: ScriptDocument, id: RuleId, index: number, replaced: ListedLine): ScriptEdit {
  checked(replaced);
  const next = withRule(script, id, (rule) => {
    const lines: readonly (ConditionLine | ActionLine)[] = rule[replaced.list];
    const current = lineAt(lines, index);
    if (!replaceable(replaced.list, current.kind, replaced.line.kind)) {
      throw new Error(`rules: a ${current.kind} line cannot become a ${replaced.line.kind} line`);
    }
    if (replaced.list === 'conditions') {
      return {
        ...rule,
        conditions: rule.conditions.map((line, at) => (at === index ? replaced.line : line)),
      };
    }
    const row = actionRowAt(rule.actions, index, ownGroups(script));
    const switched = current.kind !== replaced.line.kind;
    const written = switched
      ? switchedRow(row, replaced.line)
      : row.count === 1 || row.shortcut === null
        ? [replaced.line]
        : shortcutLines(row.shortcut, replaced.line);
    const taken = switched ? row.count : written.length;
    const actions = [...rule.actions.slice(0, index), ...written, ...rule.actions.slice(index + taken)];
    return {
      ...rule,
      actions:
        current.kind === OPENS_TRIBUTE && replaced.line.kind === OPENS_TRIBUTE
          ? withPricesOf(actions, index, current.tribute, replaced.line.tribute)
          : actions,
    };
  });
  return ruleEdit(script, next, ruleStep(CHANGED[replaced.list]));
}

/** `line` turned round by its `not`, or back; the same line when it already reads so. */
export function negatedCondition<Line extends ConditionLine>(line: Line, not: boolean): Line {
  if ((line.not === true) === not) return line;
  const { not: _, ...held } = line;
  // Only the modifier changes; the fields stay those of the line's own kind.
  return (not ? { ...held, not: true } : held) as Line;
}

/** Condition `index` of rule `id` turned round, or back, by its `not`; the same script when it already
 *  reads so. */
export function setConditionNegated(
  script: ScriptDocument,
  id: RuleId,
  index: number,
  not: boolean,
): ScriptEdit {
  const next = withRule(script, id, (rule) => {
    const line = lineAt(rule.conditions, index);
    const turned = negatedCondition(line, not);
    if (turned === line) return rule;
    return { ...rule, conditions: rule.conditions.map((each, at) => (at === index ? turned : each)) };
  });
  return ruleEdit(script, next, ruleStep('negateCondition'));
}

/** `actions` with the prices right after the opening at `index` that were of tribute `from` now of
 *  `to`: an opening's prices follow it to the tribute the author picks. */
function withPricesOf(
  actions: readonly ActionLine[],
  index: number,
  from: TributeId | null,
  to: TributeId | null,
): ActionLine[] {
  const next = [...actions];
  for (let at = index + 1; from !== to && at < next.length; at++) {
    const line = next[at];
    if (line?.kind !== PRICES_TRIBUTE || line.tribute !== from) break;
    next[at] = { ...line, tribute: to };
  }
  return next;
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
  if (rule.repeat !== true || !pacesRepeats([removed]) || pacesRepeats(next.conditions))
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
    const once = inserted(rule.actions, rule.actions.length, lines[0], MAX_RULE_LINES);
    return { ...rule, actions: inserted(once, once.length, lines[1], MAX_RULE_LINES) };
  });
  return ruleEdit(script, next, ruleStep('newAction'));
}

/** The steps of a new rule that holds one line for the author to finish: a rule that waits for a
 *  tribute's payment, a button's press or a question's answer, one that sends a signal, shows a button or
 *  asks a question, or one for a chest. */
export type LinedRuleStep =
  | 'paidRule'
  | 'sendingRule'
  | 'showingRule'
  | 'pressedRule'
  | 'askingRule'
  | 'answeredRule'
  | 'chestRule';

/** The script with a new rule at `place` named `label`, on at the start, holding `added` alone; one step
 *  named `step`, refused once the rule ids ran out. */
export function addRuleWith(
  script: ScriptDocument,
  place: RulePlace,
  label: string | undefined,
  added: ListedLine,
  step: LinedRuleStep,
): ScriptEdit & { readonly rule: RuleId | null; readonly refused: RuleRefusal | null } {
  const made = addRule(script, place);
  if (made.rule === null)
    return { ...ruleEdit(script, script, ruleStep(step)), rule: null, refused: made.refused };
  const named = setRule(made.script, made.rule, { setting: 'label', value: label }).script;
  const lined = addLine(named, made.rule, added).script;
  return { ...ruleEdit(script, lined, ruleStep(step)), rule: made.rule, refused: null };
}

/**
 * What picker entry `entry` writes ({@link entryWrites}) as the last line of rule `id`: a new condition
 * through {@link addLine}, which minds the pause, a new action, or a shortcut's two lines, each as a
 * new line starts ({@link startedSlot}).
 */
export function addEntry(script: ScriptDocument, id: RuleId, entry: CatalogueEntry): AddedLine {
  const writes = entryWrites(entry);
  switch (writes.writes) {
    case 'condition':
      return addLine(script, id, startedSlot({ list: 'conditions', line: blankGoal(writes.kind) }, script));
    case 'action': {
      const added = addLine(
        script,
        id,
        startedSlot({ list: 'actions', line: blankResult(writes.kind) }, script),
      );
      return writes.kind === OPENS_TRIBUTE ? withFirstPrice(id, added) : added;
    }
    case 'shortcut': {
      const { line: first } = startedSlot(
        { list: 'actions', line: blankResult(SHORTCUT_ROWS[writes.shortcut].first) },
        script,
      );
      // An action changes no rule's pace and is never refused.
      return { ...addShortcut(script, id, writes.shortcut, first), pause: null, refused: null };
    }
  }
}

/** `added`, a new opening of a tribute as the last action of rule `id`, with the tribute's first price
 *  after it, unfilled, in the same step. A rule with room for the opening alone keeps it alone. */
function withFirstPrice(id: RuleId, added: AddedLine): AddedLine {
  if (ruleOf(added.script, id).actions.length >= MAX_RULE_LINES) return added;
  const price = startedSlot({ list: 'actions', line: blankResult(PRICES_TRIBUTE) }, added.script);
  const priced = addLine(added.script, id, price);
  return { ...added, script: priced.script };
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
    ? inserted(rule.actions, index + 1, shortcutLines(shortcut, first)[1], MAX_RULE_LINES)
    : removedAt(rule.actions, index + 1);
  return ruleEdit(
    script,
    withRule(script, id, () => ({ ...rule, actions })),
    step,
  );
}
