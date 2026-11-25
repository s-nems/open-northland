import {
  GOAL_FIELDS,
  type GoalLine,
  type LineField,
  RESULT_FIELDS,
  type ResultLine,
  type Rule,
  SEAT_VALUES,
  storedIn,
} from '@open-northland/data/map-format';
import {
  goalSentence,
  type RuleSituation,
  type Sentence,
  type SentenceContext,
  type SentencePart,
  timeReadings,
} from '@open-northland/editor/rules';

/** A piece of a row's short form: words, or a seat the row shows as a chip with its number. */
export type ShortPiece =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'seat'; readonly seat: number };

/**
 * A rule in one line (UI.md "Rule list"): what it waits for, then its first action. The lead is the
 * first condition its sentence lists, or, with none, how the sentence opens.
 */
export interface ShortForm {
  readonly lead: readonly ShortPiece[];
  /** The conditions the sentence lists after the first. */
  readonly moreConditions: number;
  /** Null for a rule without an action, whose lead is its whole sentence. */
  readonly action: readonly ShortPiece[] | null;
  readonly moreActions: number;
}

/** What closes a sentence's opening before its actions: a colon, a full-width colon, spaces. */
const OPENING_END = /[\s:：]+$/u;

type LinePart = Extract<SentencePart, { readonly kind: 'line' }>;
const isLine = (part: SentencePart, list: LinePart['list']): part is LinePart =>
  part.kind === 'line' && part.list === list;

function fieldsOf(line: GoalLine | ResultLine, list: LinePart['list']): readonly LineField[] {
  const table: Readonly<Record<string, readonly LineField[] | undefined>> =
    list === 'conditions' ? GOAL_FIELDS : RESULT_FIELDS;
  return table[line.op] ?? [];
}

/** The pieces of `parts`, a seat slot of `line` as a chip; an unfilled slot reads `gap`. */
function piecesOf(
  parts: readonly SentencePart[],
  line: GoalLine | ResultLine | undefined,
  list: LinePart['list'],
  gap: string,
): ShortPiece[] {
  const fields = line === undefined ? [] : fieldsOf(line, list);
  const pieceOf = (part: SentencePart): ShortPiece[] => {
    switch (part.kind) {
      case 'text':
        return [{ kind: 'text', text: part.text }];
      case 'slot': {
        const field = fields.find((candidate) => candidate.name === part.field);
        const value = line === undefined || field === undefined ? undefined : storedIn(line, field.name);
        if (field !== undefined && SEAT_VALUES.has(field.value) && typeof value === 'number')
          return [{ kind: 'seat', seat: value }];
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
 * sentence gives it.
 */
export function shortForm(
  rule: Rule,
  situation: RuleSituation,
  sentence: Sentence,
  context: SentenceContext,
  gap: string,
  localeTag: string,
): ShortForm {
  const actions = sentence.filter((part) => isLine(part, 'actions'));
  const [firstAction] = actions;
  if (firstAction === undefined)
    return {
      lead: piecesOf(sentence, undefined, 'conditions', gap),
      moreConditions: 0,
      action: null,
      moreActions: 0,
    };
  const opening = sentence.slice(0, sentence.indexOf(firstAction));
  const conditions = opening.filter((part) => isLine(part, 'conditions'));
  const action = piecesOf(firstAction.parts, rule.actions[firstAction.index], 'actions', gap);
  const moreActions = actions.length - 1;
  const [first] = conditions;
  if (first === undefined) {
    const text = piecesOf(opening, undefined, 'conditions', gap)
      .map((piece) => (piece.kind === 'text' ? piece.text : ''))
      .join('')
      .replace(OPENING_END, '');
    return { lead: [{ kind: 'text', text }], moreConditions: 0, action, moreActions };
  }
  const line = rule.conditions[first.index];
  if (line === undefined) throw new Error(`rule ${rule.id} has no condition ${first.index}`);
  const reading = timeReadings(rule, situation)[first.index];
  // A pause listed first is all the rule waits for, which its sentence reads as the interval.
  const lead = goalSentence(line, context, reading === 'pause' ? 'every' : reading);
  return {
    lead: capitalized(piecesOf(lead, line, 'conditions', gap), localeTag),
    moreConditions: conditions.length - 1,
    action,
    moreActions,
  };
}
