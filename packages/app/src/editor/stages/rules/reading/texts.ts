import type { ScopeDocuments } from '@open-northland/editor/model';
import {
  originalNames,
  ruleSentence,
  type ScriptIndex,
  type Sentence,
  type SentenceContext,
  sentenceText,
} from '@open-northland/editor/rules';
import type { ActionLine, ConditionLine, MetaDocument, Rule, RuleId } from '@open-northland/map-format';
import { foldPhrase } from '../../../controls/search-words.js';
import { shownLabel } from './names.js';

/** The texts of a rule the search reads, each as the author sees it. */
export interface RuleFields {
  readonly label: string;
  readonly sentence: string;
  readonly goal: string;
  /** The script names of its lines, a space between two. */
  readonly script: string;
}

/** A rule's whole sentence, as structure and as text, and the words the search finds it by. */
export interface RuleText {
  readonly sentence: Sentence;
  readonly plain: string;
  readonly fields: RuleFields;
  /** Its fields as the search folds a query, a line break between two. */
  readonly search: string;
}

/** The names a search finds a line by: its kind, and the names the original's script spells it by. */
const scriptName = ({ kind }: ConditionLine | ActionLine): string =>
  // No kind is both a condition and an action, so one of the two lists names it.
  [kind, ...originalNames('goals', kind), ...originalNames('results', kind)].join(' ');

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
    const { script, texts: document, briefing } = scope;
    const now = meta();
    if (
      made === null ||
      made.script !== script ||
      made.texts !== document ||
      made.briefing !== briefing ||
      made.meta !== now
    ) {
      made = { script, texts: document, briefing, meta: now };
      texts.clear();
    }
    const known = texts.get(rule.id);
    if (known !== undefined) return known;
    const sentence = ruleSentence(rule, index.situation(rule.id), context);
    const plain = sentenceText(sentence, gap);
    const fields: RuleFields = {
      label: shownLabel(rule.label) ?? '',
      sentence: plain,
      goal: goalText(rule) ?? '',
      script: [...rule.conditions.map(scriptName), ...rule.actions.map(scriptName)].join(' '),
    };
    const search = foldPhrase([fields.label, fields.sentence, fields.goal, fields.script].join('\n'));
    const text = { sentence, plain, fields, search };
    texts.set(rule.id, text);
    return text;
  };
}
