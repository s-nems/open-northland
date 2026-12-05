import { type ActionLine, type ConditionLine, type LineField, storedIn } from '@open-northland/map-format';
import { negatedCondition } from '../script/lines.js';
import { fieldsOf, flippedSlot, flipsInWords, readInWords, type SlotLine } from '../slots.js';
import { type Sentence, sentenceText, slotFields } from './sentence.js';
import type { SentenceContext } from './values.js';

/** A field of a line a flip switches, a flag or a choice of two, the sentence the line reads once it
 *  is flipped, and the words the flip changes: those of the line now and those it takes. */
export interface Flip {
  readonly field: string;
  readonly sentence: Sentence;
  readonly from: string;
  readonly to: string;
}

/** What a word of the changed words loses at its ends: punctuation and quotes. */
const WORD_EDGES = /^[\p{P}\s]+|[\p{P}\s]+$/gu;
/** Each closing bracket by its opening one: the changed words keep a closing bracket whose opening one
 *  they hold, as in "only the land (no water)". */
const BRACKETS: Readonly<Record<string, string>> = { ')': '(', '）': '（', ']': '[' };

/** `words` without the punctuation at its ends, but a closing bracket it opens inside. */
function trimmedWords(words: string): string {
  const inner = words.replace(WORD_EDGES, '');
  const last = words.trimEnd().at(-1) ?? '';
  const opening = BRACKETS[last];
  return opening !== undefined && inner.includes(opening) ? `${inner}${last}` : inner;
}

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
    trimmedWords(words.slice(lead, words.length - tail).join(' '));
  return { from: middle(was), to: middle(is) };
}

/** The fields of `fields` that `sentence` shows no slot of and reads in none of its words: a chip adds
 *  one, as the group a line that takes people out of their groups leaves out. */
export function unshownFields(fields: readonly LineField[], sentence: Sentence): string[] {
  const shown = new Set(slotFields(sentence));
  return fields.filter((field) => !readInWords(field) && !shown.has(field.name)).map((field) => field.name);
}

/** The fields of `fields` the sentence reads in its words that choose among more than two values, as
 *  a comparison or a tally: a chooser lists the sentences the line reads with each. */
export function wordedChoices(fields: readonly LineField[]): string[] {
  return fields.filter((field) => readInWords(field) && !flipsInWords(field)).map((field) => field.name);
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

/** The flips of `line` of `list`, each sentence read by `read` off the line the flip makes. */
export function lineFlips<Line extends ConditionLine | ActionLine>(
  line: Line,
  list: SlotLine['list'],
  read: (line: Line) => Sentence,
): Flip[] {
  // The list names the table of the line's kind.
  const slot = { list, line } as SlotLine;
  const flags = fieldsOf(slot).filter(flipsInWords);
  if (flags.length === 0) return [];
  const now = sentenceText(read(line));
  return flags.map(({ name }) => {
    // A flip changes only fields of the line's own kind, so it stays a line of its kind.
    const sentence = read(flippedSlot(slot, name).line as Line);
    return { field: name, sentence, ...changedWords(now, sentenceText(sentence)) };
  });
}

/** The flip that turns a condition round by its `not`, beside the flips of its fields. */
export const NOT_FLIP = 'not';

/** The flips of condition `line`: those of its fields, then its {@link NOT_FLIP}. */
export function conditionFlips(line: ConditionLine, read: (line: ConditionLine) => Sentence): Flip[] {
  const now = sentenceText(read(line));
  const sentence = read(negatedCondition(line, line.not !== true));
  return [
    ...lineFlips(line, 'conditions', read),
    { field: NOT_FLIP, sentence, ...changedWords(now, sentenceText(sentence)) },
  ];
}
