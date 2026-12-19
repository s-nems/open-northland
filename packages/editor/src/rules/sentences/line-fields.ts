import {
  type ActionLine,
  type ConditionLine,
  ignoredFields,
  type LineField,
  storedIn,
} from '@open-northland/map-format';
import { unreadFields } from '../catalogue.js';
import { negatedCondition } from '../script/lines.js';
import { fieldsOf, flippedSlot, flipsInWords, readInWords, type SlotLine } from '../slots.js';
import { type Sentence, slotFields } from './sentence.js';
import type { SentenceContext, SentenceNames } from './values.js';

/** A field of a line a flip switches, a flag or a choice of two, and the sentence the line reads once
 *  it is flipped. */
export interface Flip {
  readonly field: string;
  readonly sentence: Sentence;
}

/** The fields of `fields` that `sentence` shows no slot of and reads in none of its words: the line's
 *  menu adds one, as the group a line that takes people out of their groups leaves out. */
export function unshownFields(fields: readonly LineField[], sentence: Sentence): string[] {
  const shown = new Set(slotFields(sentence));
  return fields.filter((field) => !readInWords(field) && !shown.has(field.name)).map((field) => field.name);
}

/** The fields of `fields` the sentence of `line` reads in its words that choose among more than two
 *  values, as a comparison or a tally: a chooser lists the sentences the line reads with each. A field
 *  the line's opcode does not read chooses nothing. */
export function wordedChoices(line: ConditionLine | ActionLine, fields: readonly LineField[]): string[] {
  const unread = ignoredFields(line);
  return fields
    .filter((field) => readInWords(field) && !flipsInWords(field) && !unread.includes(field.name))
    .map((field) => field.name);
}

/** The fields of `fields` that name a briefing page the map has in `line`. */
export function pageFields(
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

/** The flips of `line` of `list`, each sentence read by `read` off the line the flip makes; a field
 *  that changes nothing on the line, as its groups in `names` stand, flips nothing. */
export function lineFlips<Line extends ConditionLine | ActionLine>(
  line: Line,
  list: SlotLine['list'],
  names: SentenceNames,
  read: (line: Line) => Sentence,
): Flip[] {
  // The list names the table of the line's kind.
  const slot = { list, line } as SlotLine;
  const unread = unreadFields(line, names);
  const flags = fieldsOf(slot).filter((field) => flipsInWords(field) && !unread.includes(field.name));
  if (flags.length === 0) return [];
  // A flip changes only fields of the line's own kind, so it stays a line of its kind.
  return flags.map(({ name }) => ({ field: name, sentence: read(flippedSlot(slot, name).line as Line) }));
}

/** The flip that turns a condition round by its `not`, beside the flips of its fields. */
export const NOT_FLIP = 'not';

/** The flips of condition `line`: those of its fields, then its {@link NOT_FLIP}. */
export function conditionFlips(
  line: ConditionLine,
  names: SentenceNames,
  read: (line: ConditionLine) => Sentence,
): Flip[] {
  return [
    ...lineFlips(line, 'conditions', names, read),
    { field: NOT_FLIP, sentence: read(negatedCondition(line, line.not !== true)) },
  ];
}
