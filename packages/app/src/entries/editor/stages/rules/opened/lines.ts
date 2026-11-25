import type { GoalLine, ResultLine, Rule } from '@open-northland/data/map-format';
import {
  actionRowSentence,
  actionRows,
  goalSentence,
  type RuleSituation,
  repeatTimes,
  runsInGame,
  type Sentence,
  type SentenceContext,
  type SentencePart,
  type Shortcut,
  timeReadings,
} from '@open-northland/editor/rules';
import type { OptionalPart } from '../sentence-view.js';
import { seatIn } from '../short.js';

export type LineList = 'conditions' | 'actions';

/** A line of the opened rule as „Warunki” or „Skutki” show it: an action row a shortcut wrote reads as
 *  one line. */
export interface LineView {
  readonly list: LineList;
  /** Its first line in the list. */
  readonly index: number;
  readonly sentence: Sentence;
  /** The script names it writes, for „Oryginalne nazwy”. */
  readonly names: readonly string[];
  /** Why the game does not play it as the sentence reads: a line no table reads, or one of an opcode
   *  the game does not run. */
  readonly note: 'raw' | 'notRun' | null;
  /** The pause the editor writes as the last condition of a repeating rule. */
  readonly pause: boolean;
  /** The shortcut the action starts, on while it writes both lines. */
  readonly shortcut: { readonly shortcut: Shortcut; readonly on: boolean } | null;
  /** The seat a slot of the line names, by its field; undefined for any other slot. */
  seat(field: string): number | undefined;
}

/** A slot of the opened rule the author has not filled, and the optional part it stands in. */
export interface EmptySlot {
  readonly list: LineList;
  readonly index: number;
  readonly field: string;
  readonly within: OptionalPart | null;
}

const scriptName = (line: GoalLine | ResultLine): string =>
  line.op === 'raw' ? (line.tokens[0] ?? '') : line.op;

function noteOf(line: GoalLine | ResultLine, list: LineList): LineView['note'] {
  if (line.op === 'raw') return 'raw';
  return runsInGame(list === 'conditions' ? 'goals' : 'results', line.op) ? null : 'notRun';
}

/** The conditions of `rule`, each `TimeGone` read in the role the rule gives it. */
export function conditionLines(rule: Rule, situation: RuleSituation, context: SentenceContext): LineView[] {
  const readings = timeReadings(rule, situation);
  const { pause } = repeatTimes(rule);
  return rule.conditions.map((line, index) => {
    const reading = readings[index];
    return {
      list: 'conditions',
      index,
      sentence: goalSentence(line, context, reading),
      names: [scriptName(line)],
      note: noteOf(line, 'conditions'),
      pause: index === pause && reading === 'pause',
      shortcut: null,
      seat: (field) => seatIn(line, 'conditions', field),
    };
  });
}

/** The actions of `rule` as rows: a shortcut's two lines are one row, read from its first line. */
export function actionLines(rule: Rule, context: SentenceContext): LineView[] {
  return actionRows(rule.actions).map(({ index, count, shortcut }) => {
    const line = rule.actions[index];
    if (line === undefined) throw new RangeError(`rules: no action ${index} in ${rule.id}`);
    const lines = rule.actions.slice(index, index + count);
    return {
      list: 'actions',
      index,
      // The shortcut's switch stands beside the row, so its words are not read twice.
      sentence: actionRowSentence(rule.actions, { index, count, shortcut }, context, true),
      names: lines.map(scriptName),
      note: noteOf(line, 'actions'),
      pause: false,
      shortcut: shortcut === null ? null : { shortcut, on: count === 2 },
      seat: (field) => seatIn(line, 'actions', field),
    };
  });
}

type Unfilled = Pick<EmptySlot, 'field' | 'within'>;

function emptyFields(parts: readonly SentencePart[], within: OptionalPart | null): Unfilled[] {
  const fieldsOf = (part: SentencePart): Unfilled[] => {
    switch (part.kind) {
      case 'text':
        return [];
      case 'slot':
        return part.text === null ? [{ field: part.field, within }] : [];
      case 'optional':
        return part.shown ? emptyFields(part.parts, part) : [];
      case 'line':
        return emptyFields(part.parts, within);
    }
  };
  return parts.flatMap(fieldsOf);
}

/** The slots `lines` show unfilled, in order: what „Uzupełnij” names. */
export function emptySlots(lines: readonly LineView[]): EmptySlot[] {
  return lines.flatMap(({ list, index, sentence }) =>
    emptyFields(sentence, null).map((slot) => ({ list, index, ...slot })),
  );
}
