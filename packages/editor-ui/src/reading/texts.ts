import type { ScopeDocuments } from '@open-northland/editor/model';
import {
  originalNames,
  type RuleSituation,
  ruleSentence,
  type ScriptIndex,
  type Sentence,
  type SentenceContext,
  sentenceText,
} from '@open-northland/editor/rules';
import type {
  ActionLine,
  ConditionLine,
  GroupId,
  MetaDocument,
  Rule,
  RuleId,
  ScriptDocument,
} from '@open-northland/map-format';
import { foldPhrase } from '../controls/search-words.js';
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

/** The texts of a rule kept with what they were read from, and the documents it was last found to
 *  stand for. */
interface KeptText {
  readonly rule: Rule;
  readonly situation: RuleSituation;
  readonly text: RuleText;
  standsFor: number;
}

/** Whether every part of the script but its folders is the very object it was, so the names a sentence
 *  reads of them stand. */
function sameBesideFolders(before: ScriptDocument, after: ScriptDocument): boolean {
  const was: Readonly<Record<string, unknown>> = before;
  const parts = Object.entries(after);
  return (
    parts.length === Object.keys(was).length &&
    parts.every(([key, part]) => key === 'folders' || was[key] === part)
  );
}

/** Whether the rules stand in the same run order under the same labels, which the sentences name them
 *  by. */
function sameRuleNames(before: ScriptDocument, after: ScriptDocument): boolean {
  if (before.folders === after.folders) return true;
  const names = before.folders.flatMap((folder) => folder.rules);
  let at = 0;
  for (const folder of after.folders)
    for (const rule of folder.rules) {
      const was = names[at++];
      if (was?.id !== rule.id || was.label !== rule.label) return false;
    }
  return at === names.length;
}

const sameGroups = (a: ReadonlySet<GroupId> | undefined, b: ReadonlySet<GroupId> | undefined): boolean =>
  a === b || (a !== undefined && b !== undefined && a.size === b.size && [...a].every((id) => b.has(id)));

/** Whether a rule reads the same in two situations. */
const sameSituation = (a: RuleSituation, b: RuleSituation): boolean =>
  a.switchedOnAgain === b.switchedOnAgain && a.named === b.named && sameGroups(a.ownGroups, b.ownGroups);

/**
 * The texts of the scope's rules, each made when first asked for. A rule's sentence names other rules
 * by their number and label, the script's things and the counters every map shares by theirs, and texts,
 * briefing pages and the meta document's files: a text stays while all of those, its rule and its rule's situation stand, so an edit
 * of one rule's lines makes only its own text anew. `goalText` is a rule's text in the mission objectives.
 */
export function ruleTexts(
  scope: ScopeDocuments,
  meta: () => MetaDocument,
  shared: () => ScriptDocument['sharedCounters'],
  index: ScriptIndex,
  context: SentenceContext,
  gap: string,
  goalText: (rule: Rule) => string | undefined,
): (rule: Rule) => RuleText {
  let made:
    | (ScopeDocuments & { readonly meta: MetaDocument; readonly shared: ScriptDocument['sharedCounters'] })
    | null = null;
  /** Counts the documents read, so a kept text is checked once against each. */
  let documents = 0;
  const texts = new Map<RuleId, KeptText>();
  return (rule) => {
    const { script, texts: document, briefing } = scope;
    const now = meta();
    const counters = shared();
    if (
      made === null ||
      made.script !== script ||
      made.texts !== document ||
      made.briefing !== briefing ||
      made.meta !== now ||
      made.shared !== counters
    ) {
      const kept =
        made !== null &&
        made.texts === document &&
        made.briefing === briefing &&
        made.meta === now &&
        made.shared === counters &&
        sameBesideFolders(made.script, script) &&
        sameRuleNames(made.script, script);
      if (!kept) texts.clear();
      made = { script, texts: document, briefing, meta: now, shared: counters };
      documents += 1;
    }
    const known = texts.get(rule.id);
    if (known?.rule === rule && known.standsFor === documents) return known.text;
    const situation = index.situation(rule.id);
    if (known?.rule === rule && sameSituation(known.situation, situation)) {
      known.standsFor = documents;
      return known.text;
    }
    const sentence = ruleSentence(rule, situation, context);
    const plain = sentenceText(sentence, gap);
    const fields: RuleFields = {
      label: shownLabel(rule.label) ?? '',
      sentence: plain,
      goal: goalText(rule) ?? '',
      script: [...rule.conditions.map(scriptName), ...rule.actions.map(scriptName)].join(' '),
    };
    const search = foldPhrase([fields.label, fields.sentence, fields.goal, fields.script].join('\n'));
    const text = { sentence, plain, fields, search };
    texts.set(rule.id, { rule, situation, text, standsFor: documents });
    return text;
  };
}
