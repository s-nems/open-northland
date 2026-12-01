import {
  type ActionLine,
  type ConditionLine,
  GOAL_FIELDS,
  type LineField,
  RESULT_FIELDS,
  type Rule,
  storedIn,
} from '@open-northland/data/map-format';
import {
  actionRowSentence,
  actionRows,
  EQUIPMENT_FIELD,
  type EquipmentOffer,
  flippedValue,
  goalSentence,
  isPeopleLine,
  NO_OWN_GROUPS,
  originalNames,
  type PeopleLine,
  type RuleSituation,
  readInWords,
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
  /** Why the game does not play it as the sentence reads: an action the game skips; a condition the
   *  game cannot check, which keeps its rule from firing or leaves the firing to the other conditions. */
  readonly note: 'skipped' | 'blocks' | 'undecided' | null;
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

/** A field of a line its words read, a flag or a kind of weather, the sentence the line reads once it
 *  is flipped, and the words the flip changes: those of the line now and those it takes. */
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

/** The fields of `fields` but those read in words that `sentence` shows no slot of. */
function unshownOf(fields: readonly LineField[], sentence: Sentence): string[] {
  const shown = new Set(slotFields(sentence));
  return fields.filter((field) => !readInWords(field) && !shown.has(field.name)).map((field) => field.name);
}

/** The fields of `fields` that name a briefing page the map has in `line`. */
function pagesOf(
  line: ConditionLine | ActionLine,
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

/** The flips of `line`, whose fields `fields` are, each sentence read by `read`. */
function flipsOf<Line extends ConditionLine | ActionLine>(
  line: Line,
  fields: readonly LineField[],
  read: (line: Line) => Sentence,
): Flip[] {
  const flags = fields.filter(readInWords);
  if (flags.length === 0) return [];
  const now = sentenceText(read(line), GAP);
  return flags.map((field) => {
    const { name } = field;
    // A field of the line's own, flipped, keeps it a line of its kind.
    const flipped = { ...line, [name]: flippedValue(field, storedIn(line, field)) } as Line;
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

const NAME_JOINER = ' / ';
/** The names the original's script spells a line's kind by; a kind of our own keeps its name. */
const spelled = (table: 'goals' | 'results', kind: string): string =>
  originalNames(table, kind).join(NAME_JOINER) || kind;
const goalName = (line: ConditionLine): string => spelled('goals', line.kind);
const resultName = (line: ActionLine): string => spelled('results', line.kind);

/** The rules a condition the game cannot check keeps from firing: one of them holds only while every
 *  condition is known. The game counts such a condition as unknown and fires a rule only when its other
 *  conditions decide it either way. */
const BLOCKED_BY_UNKNOWN: ReadonlySet<Rule['require']> = new Set(['all', 'none']);

function noteOf(
  line: ConditionLine | ActionLine,
  list: LineList,
  require: Rule['require'],
): LineView['note'] {
  if (runsInGame(list === 'conditions' ? 'goals' : 'results', line.kind)) return null;
  if (list === 'actions') return 'skipped';
  return BLOCKED_BY_UNKNOWN.has(require) ? 'blocks' : 'undecided';
}

/** The conditions of `rule`, each `timePassed` read in the role the rule gives it. */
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
      names: [goalName(line)],
      note: noteOf(line, 'conditions', rule.require),
      pause: index === pause && reading === 'pause',
      shortcut: null,
      flips: flipsOf(line, GOAL_FIELDS[line.kind], (flipped) => goalSentence(flipped, context, reading)),
      unshown: unshownOf(GOAL_FIELDS[line.kind], sentence),
      toggles: [],
      marks: [],
      leads: pagesOf(line, GOAL_FIELDS[line.kind], context),
      seat: (field) => seatIn(line, 'conditions', field),
      stored: (field) => storedIn(line, field),
    };
  });
}

/** Whether the equipment of a line that gives people is offered, and the mark that says why not on a
 *  map whose equip lines the game refuses: its few words and its whole reason. */
export interface EquipmentLines {
  offer(line: PeopleLine): EquipmentOffer;
  readonly refused: { readonly text: string; readonly tip: string };
}

/** The key of the mark of a line whose equipment the map refuses. */
const EQUIPMENT_MARK = 'equipment';

/** `sentence` without the part of field `field` it leaves out. */
const withoutHidden = (sentence: Sentence, field: string): Sentence =>
  sentence.filter((part) => part.kind !== 'optional' || part.shown || part.field !== field);

/**
 * The actions of `rule` as rows: a shortcut's two lines are one row, read from its first line, and a
 * line that gives people reads its equipment along. The equipment's chip shows where `equipment`
 * offers it, and a map that refuses it says so in a mark.
 */
export function actionLines(
  rule: Rule,
  situation: RuleSituation,
  context: SentenceContext,
  equipment: EquipmentLines,
): LineView[] {
  return actionRows(rule.actions, situation.ownGroups ?? NO_OWN_GROUPS).map((row) => {
    const { index, count, shortcut } = row;
    const line = rule.actions[index];
    if (line === undefined) throw new RangeError(`rules: no action ${index} in ${rule.id}`);
    const lines = rule.actions.slice(index, index + count);
    // The shortcut's switch stands beside the row, so its words are not read twice.
    const read = actionRowSentence(rule.actions, row, context, true);
    const offer = isPeopleLine(line) ? equipment.offer(line) : 'none';
    const sentence = offer === 'offered' ? read : withoutHidden(read, EQUIPMENT_FIELD);
    const marks: LineMark[] =
      offer === 'refused' ? [{ key: EQUIPMENT_MARK, ...equipment.refused, tone: 'quiet' }] : [];
    return {
      list: 'actions',
      index,
      sentence,
      names: lines.map(resultName),
      note: noteOf(line, 'actions', rule.require),
      pause: false,
      shortcut: shortcut === null ? null : { shortcut, on: count === 2 },
      flips: flipsOf(line, RESULT_FIELDS[line.kind], (flipped) => resultSentence(flipped, context)),
      unshown: unshownOf(RESULT_FIELDS[line.kind], sentence),
      toggles: [],
      marks,
      leads: pagesOf(line, RESULT_FIELDS[line.kind], context),
      seat: (field) => seatIn(line, 'actions', field),
      stored: (field) => storedIn(line, field),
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
