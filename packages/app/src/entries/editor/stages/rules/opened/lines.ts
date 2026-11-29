import {
  GOAL_FIELDS,
  type GoalLine,
  type LineField,
  RESULT_FIELDS,
  type ResultLine,
  type Rule,
  storedIn,
  type TypedGoal,
  type TypedResult,
} from '@open-northland/data/map-format';
import {
  actionRowSentence,
  actionRows,
  goalSentence,
  type RuleSituation,
  repeatTimes,
  resultSentence,
  runsInGame,
  type Sentence,
  type SentenceContext,
  type SentencePart,
  type Shortcut,
  sentenceText,
  timeReadings,
} from '@open-northland/editor/rules';
import { GAP } from '../reading.js';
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
  /** Each flag of the line, which its words read rather than a slot, with the sentence the line reads
   *  once it is flipped. */
  readonly flips: readonly Flip[];
  /** The fields the sentence reads in its words, not as a slot, as a whole-map reveal its area. */
  readonly unshown: readonly string[];
  /** Its options that are on or off, each an icon at the line's end. */
  readonly toggles: readonly LineToggle[];
  /** What the line says beyond its words, each a few characters at its end. */
  readonly marks: readonly LineMark[];
  /** The fields of its filled slots that lead somewhere, as to a briefing page the map has: a button
   *  beside the slot goes there. */
  readonly leads: readonly string[];
  /** The seat a slot of the line names, by its field; undefined for any other slot. */
  seat(field: string): number | undefined;
  /** What the line stores in field `field`: the id of the place or group a slot names, among others. */
  stored(field: string): unknown;
}

/** An option of a line: an icon, joined by its short name while the option is on; the tip says what
 *  it does. */
export interface LineToggle {
  readonly field: string;
  readonly glyph: string;
  readonly label: string;
  readonly tip: string;
  readonly on: boolean;
}

/** A fact about a line in a glyph or a few characters, its whole meaning in the tip; one with `go` is
 *  a button, which `go` follows. */
export interface LineMark {
  /** Its name among the line's marks, which its button is found by. */
  readonly key: string;
  readonly text: string;
  readonly glyph?: string;
  readonly tip: string;
  readonly tone: 'plain' | 'quiet' | 'warning';
  readonly go?: (from: HTMLButtonElement) => void;
}

/** A flag of a line, the sentence the line reads once the flag is flipped, and the words the flip
 *  changes: those of the line now and those it takes. */
export interface Flip {
  readonly field: string;
  readonly sentence: Sentence;
  readonly from: string;
  readonly to: string;
}

/** What a word of the changed words loses at its ends: punctuation and quotes. */
const WORD_EDGES = /^[\p{P}\s]+|[\p{P}\s]+$/gu;

/**
 * The words `after` changes of `before`, two readings of one line: what stands between the words both
 * start with and the words both end with, in each, without the punctuation at its ends.
 */
export function changedWords(before: string, after: string): { readonly from: string; readonly to: string } {
  const was = before.split(/\s+/);
  const is = after.split(/\s+/);
  let lead = 0;
  while (lead < was.length && lead < is.length && was[lead] === is[lead]) lead++;
  let tail = 0;
  while (
    tail < was.length - lead &&
    tail < is.length - lead &&
    was[was.length - 1 - tail] === is[is.length - 1 - tail]
  )
    tail++;
  const middle = (words: readonly string[]): string =>
    words
      .slice(lead, words.length - tail)
      .join(' ')
      .replace(WORD_EDGES, '');
  return { from: middle(was), to: middle(is) };
}

/** The fields of the slots `parts` holds, in order, the slots of an optional part left out among them. */
export function slotFields(parts: readonly SentencePart[]): string[] {
  const fieldsOf = (part: SentencePart): string[] => {
    switch (part.kind) {
      case 'text':
        return [];
      case 'slot':
        return [part.field];
      case 'optional':
      case 'line':
        return slotFields(part.parts);
    }
  };
  return parts.flatMap(fieldsOf);
}

/** The fields of `fields` but the flags that `sentence` shows no slot of. */
function unshownOf(fields: readonly LineField[], sentence: Sentence): string[] {
  const shown = new Set(slotFields(sentence));
  return fields
    .filter((field) => field.value !== 'flag' && !shown.has(field.name))
    .map((field) => field.name);
}

/** The fields of `fields` that name a briefing page the map has in `line`. */
function pagesOf(
  line: GoalLine | ResultLine,
  fields: readonly LineField[],
  context: SentenceContext,
): string[] {
  return fields
    .filter((field) => field.value === 'page')
    .map((field) => field.name)
    .filter((name) => {
      const page = storedIn(line, name);
      return typeof page === 'string' && context.names.page(page) !== undefined;
    });
}

/** A flag reads on while it holds anything but false (`byFlag`). */
export const flagOn = (line: GoalLine | ResultLine, field: string): boolean =>
  storedIn(line, field) !== false;

/** The flips of `line`, whose fields `fields` are, each sentence read by `read`. */
function flipsOf<Line extends TypedGoal | TypedResult>(
  line: Line,
  fields: readonly LineField[],
  read: (line: Line) => Sentence,
): Flip[] {
  const flags = fields.filter((field) => field.value === 'flag');
  if (flags.length === 0) return [];
  const now = sentenceText(read(line), GAP);
  return flags.map(({ name }) => {
    // A flag of the line's own, flipped, keeps it a line of its opcode.
    const flipped = { ...line, [name]: !flagOn(line, name) } as Line;
    const sentence = read(flipped);
    return { field: name, sentence, ...changedWords(now, sentenceText(sentence, GAP)) };
  });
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
    const sentence = goalSentence(line, context, reading);
    return {
      list: 'conditions',
      index,
      sentence,
      names: [scriptName(line)],
      note: noteOf(line, 'conditions'),
      pause: index === pause && reading === 'pause',
      shortcut: null,
      flips:
        line.op === 'raw'
          ? []
          : flipsOf(line, GOAL_FIELDS[line.op], (flipped) => goalSentence(flipped, context, reading)),
      unshown: line.op === 'raw' ? [] : unshownOf(GOAL_FIELDS[line.op], sentence),
      toggles: [],
      marks: [],
      leads: line.op === 'raw' ? [] : pagesOf(line, GOAL_FIELDS[line.op], context),
      seat: (field) => seatIn(line, 'conditions', field),
      stored: (field) => (line.op === 'raw' ? undefined : storedIn(line, field)),
    };
  });
}

/** The actions of `rule` as rows: a shortcut's two lines are one row, read from its first line. */
export function actionLines(rule: Rule, context: SentenceContext): LineView[] {
  return actionRows(rule.actions).map(({ index, count, shortcut }) => {
    const line = rule.actions[index];
    if (line === undefined) throw new RangeError(`rules: no action ${index} in ${rule.id}`);
    const lines = rule.actions.slice(index, index + count);
    // The shortcut's switch stands beside the row, so its words are not read twice.
    const sentence = actionRowSentence(rule.actions, { index, count, shortcut }, context, true);
    return {
      list: 'actions',
      index,
      sentence,
      names: lines.map(scriptName),
      note: noteOf(line, 'actions'),
      pause: false,
      shortcut: shortcut === null ? null : { shortcut, on: count === 2 },
      flips:
        line.op === 'raw'
          ? []
          : flipsOf(line, RESULT_FIELDS[line.op], (flipped) => resultSentence(flipped, context)),
      unshown: line.op === 'raw' ? [] : unshownOf(RESULT_FIELDS[line.op], sentence),
      toggles: [],
      marks: [],
      leads: line.op === 'raw' ? [] : pagesOf(line, RESULT_FIELDS[line.op], context),
      seat: (field) => seatIn(line, 'actions', field),
      stored: (field) => (line.op === 'raw' ? undefined : storedIn(line, field)),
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
