import type { GoalLine, MetaDocument, ResultLine, Rule, RuleId } from '@open-northland/data/map-format';
import type { ScopeDocuments } from '@open-northland/editor/model';
import {
  ruleSentence,
  type ScriptIndex,
  type Sentence,
  type SentenceContext,
  sentenceText,
} from '@open-northland/editor/rules';
import { foldText } from '../../../../hud/dom/parts/name-search.js';

/** A rule's whole sentence, as structure and as text, and the words the search finds it by. */
export interface RuleText {
  readonly sentence: Sentence;
  readonly plain: string;
  /** Its name, sentence, goal text and script names, folded as a query is. */
  readonly search: string;
}

/** The script name of a line: its opcode, or the first word of a line no table reads. */
const scriptName = (line: GoalLine | ResultLine): string =>
  line.op === 'raw' ? (line.tokens[0] ?? '') : line.op;

/**
 * The texts of the scope's rules, each made when first asked for and kept while the scope holds the
 * same documents. An edit of one rule can change the words of others (its name or number in their
 * sentences), and the texts, the briefing and the meta document name what the lines name, so any
 * new one of them makes the texts anew. `goalText` is a rule's text in the mission objectives.
 */
export function ruleTexts(
  scope: ScopeDocuments,
  meta: () => MetaDocument,
  index: ScriptIndex,
  context: SentenceContext,
  gap: string,
  goalText: (rule: Rule) => string | undefined,
): (rule: Rule) => RuleText {
  let made: (ScopeDocuments & { readonly meta: MetaDocument }) | null = null;
  const texts = new Map<RuleId, RuleText>();
  return (rule) => {
    const { script, strings, briefing } = scope;
    const now = meta();
    if (
      made === null ||
      made.script !== script ||
      made.strings !== strings ||
      made.briefing !== briefing ||
      made.meta !== now
    ) {
      made = { script, strings, briefing, meta: now };
      texts.clear();
    }
    const known = texts.get(rule.id);
    if (known !== undefined) return known;
    const sentence = ruleSentence(rule, index.situation(rule.id), context);
    const plain = sentenceText(sentence, gap);
    const words = [
      rule.label ?? '',
      plain,
      goalText(rule) ?? '',
      ...rule.conditions.map(scriptName),
      ...rule.actions.map(scriptName),
    ];
    const text = { sentence, plain, search: foldText(words.join('\n')) };
    texts.set(rule.id, text);
    return text;
  };
}
