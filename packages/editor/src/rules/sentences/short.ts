import {
  type ActionLine,
  type ConditionLine,
  GOAL_FIELDS,
  type LineField,
  RESULT_FIELDS,
  type Rule,
  SEAT_VALUES,
  storedIn,
} from '@open-northland/map-format';
import type { RuleSituation } from '../script/used-by.js';
import { goalSentence, negatedGoalSentence, type TimeReading } from './line.js';
import { timeReadings } from './rule.js';
import { compose, type Sentence, type SentencePart } from './sentence.js';
import type { SentenceContext } from './values.js';

/** A piece of a row's short form: words, or a seat the row shows as a chip with its number. */
export type ShortPiece =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'seat'; readonly seat: number };

/**
 * A rule in one line, which stands for the name of a rule without one: what it waits for, then its
 * first action. The lead is the first condition its sentence lists, or, with none, how the sentence
 * opens.
 */
export interface ShortForm {
  readonly lead: readonly ShortPiece[];
  /** The conditions the sentence lists besides the one the lead reads. */
  readonly moreConditions: number;
  /** Null for a rule without an action, whose lead is its whole sentence. */
  readonly action: readonly ShortPiece[] | null;
  /** The actions besides the first. */
  readonly moreActions: number;
}

/** What closes a sentence's opening before its actions: a colon, a full-width colon, spaces. */
const OPENING_END = /[\s:：]+$/u;

type LinePart = Extract<SentencePart, { readonly kind: 'line' }>;
const isLine = (part: SentencePart, list: LinePart['list']): part is LinePart =>
  part.kind === 'line' && part.list === list;

/** The seat field `field` of `line` holds; undefined for a field that holds no seat. */
export function seatIn(
  line: ConditionLine | ActionLine,
  list: LinePart['list'],
  field: string,
): number | undefined {
  const table: Readonly<Record<string, readonly LineField[] | undefined>> =
    list === 'conditions' ? GOAL_FIELDS : RESULT_FIELDS;
  const found = table[line.kind]?.find(({ name }) => name === field);
  const value = found === undefined ? undefined : storedIn(line, field);
  return found !== undefined && SEAT_VALUES.has(found.value) && typeof value === 'number' ? value : undefined;
}

/** The pieces of `parts`, a seat slot of `line` as a chip; an unfilled slot reads `gap`. */
function piecesOf(
  parts: readonly SentencePart[],
  line: ConditionLine | ActionLine | undefined,
  list: LinePart['list'],
  gap: string,
): ShortPiece[] {
  const pieceOf = (part: SentencePart): ShortPiece[] => {
    switch (part.kind) {
      case 'text':
        return [{ kind: 'text', text: part.text }];
      case 'slot': {
        const seat = line === undefined ? undefined : seatIn(line, list, part.field);
        if (seat !== undefined) return [{ kind: 'seat', seat }];
        return [{ kind: 'text', text: part.text ?? gap }];
      }
      case 'optional':
        return part.shown ? piecesOf(part.parts, line, list, gap) : [];
      case 'line':
        return piecesOf(part.parts, line, list, gap);
    }
  };
  return parts.flatMap(pieceOf);
}

/** `pieces` with its first letter in capitals, as a row's lead starts. */
function capitalized(pieces: ShortPiece[], localeTag: string): ShortPiece[] {
  const [first, ...rest] = pieces;
  if (first?.kind !== 'text') return pieces;
  const text = first.text.charAt(0).toLocaleUpperCase(localeTag) + first.text.slice(1);
  return [{ kind: 'text', text }, ...rest];
}

/**
 * The short form of `rule` from `sentence`, its whole sentence as `ruleSentence` rendered it with
 * `situation` and `context`. The first condition reads as in that sentence, its time in the role the
 * sentence gives it; under a rule that requires none of its conditions it reads as failing, or behind
 * the short words that deny it.
 */
export function shortForm(
  rule: Rule,
  situation: RuleSituation,
  sentence: Sentence,
  context: SentenceContext,
  gap: string,
  localeTag: string,
): ShortForm {
  const firstAction = sentence.find((part) => isLine(part, 'actions'));
  if (firstAction === undefined)
    return {
      lead: piecesOf(sentence, undefined, 'conditions', gap),
      moreConditions: 0,
      action: null,
      moreActions: 0,
    };
  const moreActions = sentence.filter((part) => isLine(part, 'actions')).length - 1;
  const opening = sentence.slice(0, sentence.indexOf(firstAction));
  const action = piecesOf(firstAction.parts, rule.actions[firstAction.index], 'actions', gap);
  const listed = opening.filter((part) => isLine(part, 'conditions'));
  const [first] = listed;
  if (first === undefined || !isLine(first, 'conditions')) {
    const text = piecesOf(opening, undefined, 'conditions', gap)
      .map((piece) => (piece.kind === 'text' ? piece.text : ''))
      .join('')
      .replace(OPENING_END, '');
    return { lead: [{ kind: 'text', text }], moreConditions: 0, action, moreActions };
  }
  const line = rule.conditions[first.index];
  if (line === undefined) throw new Error(`rule ${rule.id} has no condition ${first.index}`);
  const reading = timeReadings(rule, situation)[first.index];
  const lead = leadOf(rule, line, listed.length, context, reading);
  return {
    lead: capitalized(piecesOf(lead, line, 'conditions', gap), localeTag),
    moreConditions: listed.length - 1,
    action,
    moreActions,
  };
}

/** The first of `listed` conditions as a short form reads it. */
function leadOf(
  rule: Rule,
  line: ConditionLine,
  listed: number,
  context: SentenceContext,
  reading: TimeReading | undefined,
): Sentence {
  // A pause listed first is all the rule waits for, which its sentence reads as the interval.
  const plain = goalSentence(line, context, reading === 'pause' ? 'every' : reading);
  if (rule.require !== 'none') return plain;
  const { short } = context.vocabulary;
  if (listed > 1) return compose(short.none, { conditions: plain });
  return negatedGoalSentence(line, context, reading) ?? compose(short.notSo, { conditions: plain });
}
