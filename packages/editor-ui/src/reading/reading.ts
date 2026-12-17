import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  type AnyCounter,
  countersInReach,
  dividerTitle,
  GAP,
  goalSentence,
  type NamingLine,
  type RuleKinds,
  type RuleSituation,
  resultSentence,
  ruleKinds,
  ruleSentence,
  type ScriptIndex,
  type SentenceContext,
  type ShortForm,
  sentenceText,
  shortForm,
} from '@open-northland/editor/rules';
import { type TextUse, textUses } from '@open-northland/editor/texts';
import { bcp47Tag, currentLocale, formatMessage, mapTextLanguage, pluralForm } from '@open-northland/i18n';
import type { Rule, RuleId, TextId } from '@open-northland/map-format';
import { systems, TICKS_PER_SECOND } from '@open-northland/sim';
import { phraseIn } from '../controls/search-words.js';
import type { EditorMessages } from '../i18n/index.js';
import { shownMapText } from '../shell/map-text.js';
import type { ContentNames } from './content-names.js';
import { type MapNames, mapNames, shownLabel } from './names.js';
import { type RuleFields, type RuleText, ruleTexts } from './texts.js';

/** Seconds between two checks of the rules, which a repeating rule without a time waits. */
export const CHECK_SECONDS = systems.MISSION_EVALUATION_TICKS / TICKS_PER_SECOND;

/** Where the search's phrase stands in a rule: the field, the words before it, the match and the rest. */
export interface RuleHit {
  readonly field: 'label' | 'sentence' | 'goal' | 'script';
  readonly before: string;
  readonly match: string;
  readonly after: string;
}

/** What a rule's row shows. */
export interface RuleRowView {
  readonly number: number;
  readonly label: string | undefined;
  /** What a rule without a name shows in its name's place; null for a named rule. */
  readonly short: ShortForm | null;
  /** The title of a divider an author wrote between rules, which the row draws as a line: empty for
   *  one without a title, null for any other rule. */
  readonly divider: string | null;
  /** The rule's whole sentence. */
  readonly sentence: string;
  readonly kinds: RuleKinds;
  /** Where the search found the rule: marked in its name, or shown beside it as the words around the
   *  phrase; null while the search has no phrase or found the rule by its number. */
  readonly hit: RuleHit | null;
  /** The repeat glyph's tooltip; null for a rule that fires once. */
  readonly repeat: string | null;
  readonly goal: boolean;
  /** Shown in the mission objectives with no text, which the player then does not see. */
  readonly goalEmpty: boolean;
  readonly offAtStart: boolean;
  readonly skipped: boolean;
  readonly warnings: number;
  /** The rule the author opened. */
  readonly selected: boolean;
  /** In the bulk selection. */
  readonly picked: boolean;
}

/** What a row shows of the rule itself, beside the search's hit. */
type RowFacts = Omit<RuleRowView, 'hit' | keyof RowMarks>;

/** What a row shows of the author's work beside the rule itself. */
export interface RowMarks {
  readonly selected: boolean;
  readonly picked: boolean;
  readonly warnings: number;
  /** The search's phrase, as the search folds it, whose place the row shows; empty for none. */
  readonly phrase: string;
}

/** Characters a hit's line keeps before the hit, an editor design value: few, so the hit shows in the
 *  little room a row has beside its name. */
const HIT_LEAD_CHARS = 12;
const HIT_FIELDS = ['label', 'sentence', 'goal', 'script'] as const;

/** Where `phrase` stands in `fields`, the first field that holds it, with the words before it cut to
 *  {@link HIT_LEAD_CHARS} and a whole word outside the name; null where none holds it. */
function hitIn(fields: RuleFields, phrase: string): RuleHit | null {
  for (const field of HIT_FIELDS) {
    const text = fields[field];
    const found = phraseIn(text, phrase);
    if (found === null) continue;
    const lead = field === 'label' ? 0 : Math.max(0, found.start - HIT_LEAD_CHARS);
    // A cut line starts at a word: where the cut falls inside one, it starts after it, or at the hit.
    const before = text.slice(lead, found.start);
    const space = before.indexOf(' ');
    const atWord = lead === 0 || text[lead - 1] === ' ';
    const word = atWord ? 0 : space < 0 ? before.length : space + 1;
    return {
      field,
      before: `${lead > 0 ? GAP : ''}${before.slice(word)}`,
      match: text.slice(found.start, found.end),
      after: text.slice(found.end),
    };
  }
  return null;
}

/** How the stage words the rules of the main map. */
export interface RuleReading {
  readonly names: MapNames;
  /** What a line's sentence is rendered with. */
  readonly context: SentenceContext;
  /** The counters the scope's rules may name, its own before the shared ones. */
  counters(): readonly AnyCounter[];
  /** The whole sentence of `rule`, an unfilled slot read as a gap. */
  sentence(rule: Rule): string;
  /** The pause of a repeating rule as its sentence reads it, or null without one. */
  pause(rule: Rule): string | null;
  /** The words the search finds `rule` by, folded. */
  search(rule: Rule): string;
  /** The text the player reads of `rule` in the mission objectives; empty for none. */
  goal(rule: Rule): string;
  row(id: RuleId, marks: RowMarks): RuleRowView;
  /** What `rule` waits for and its first action, as a row without a name shows it. */
  short(rule: Rule): ShortForm;
  /** „#12 „Fala 2””, or „#12” for a rule without a name. */
  title(id: RuleId): string;
  /** A line of another rule with its rule's title: „#7 „Fala 1”: włącz regułę „Fala 2””. */
  namingLine(line: NamingLine): string;
  /** The sentence of a line of a rule, an unfilled slot read as a gap; null for a line the rule lacks. */
  lineText(line: NamingLine): string | null;
  /** How many places of the main map name text `text`: lines, objectives, players, groups and briefing
   *  pages. */
  places(text: TextId): number;
}

/** The words of the shown scope `scope` of `model` in the editor's language; the map's texts in that language, else
 *  in the one its readers fall back to. */
export function ruleReading(
  model: MapModel,
  scope: MapScopeModel,
  index: ScriptIndex,
  content: ContentNames,
  words: EditorMessages,
): RuleReading {
  const list = words.rules.list;
  const tag = bcp47Tag();
  const names = mapNames(scope, model, index, content, mapTextLanguage(currentLocale()), words);
  const context: SentenceContext = {
    vocabulary: words.rules.vocabulary,
    names,
    plural: (count, forms) => pluralForm(count, forms, tag),
    checkSeconds: CHECK_SECONDS,
  };
  // A row's short form reads its lines without their asides.
  const brief: SentenceContext = { ...context, brief: true };
  const texts = ruleTexts(
    scope,
    () => model.meta,
    () => model.main.script.sharedCounters,
    index,
    context,
    GAP,
    (rule) => (rule.objective === undefined ? undefined : names.text(rule.objective)),
  );
  const quoted = (text: string): string => formatMessage(words.rules.vocabulary.values.quoted, { text });
  /** The texts' uses, read again once the script or the briefing changed. */
  let uses: {
    readonly from: readonly unknown[];
    readonly of: ReadonlyMap<TextId, readonly TextUse[]>;
  } | null = null;
  const places = (text: TextId): number => {
    const from = [scope.script, scope.briefing];
    if (uses === null || uses.from.some((document, at) => document !== from[at]))
      uses = { from, of: textUses(scope) };
    return uses.of.get(text)?.length ?? 0;
  };

  /** The pause of a repeating rule as its sentence reads it, or null without one. */
  const pauseOf = (rule: Rule): string | null => {
    const last = rule.conditions.length - 1;
    const line = rule.conditions[last];
    if (last < 1 || line?.kind !== 'timePassed') return null;
    return sentenceText(goalSentence(line, context, 'pause'), GAP);
  };
  const repeatTip = (rule: Rule): string | null => {
    if (rule.repeat !== true) return null;
    const pause = pauseOf(rule);
    return pause === null ? list.tags.repeat : formatMessage(list.tags.repeatPause, { pause });
  };
  const lineText = ({ rule, list: where, index: at }: NamingLine): string | null => {
    const holder = index.rule(rule)?.rule;
    const condition = where === 'conditions' ? holder?.conditions[at] : undefined;
    const action = where === 'actions' ? holder?.actions[at] : undefined;
    const sentence =
      condition !== undefined
        ? goalSentence(condition, context)
        : action !== undefined
          ? resultSentence(action, context)
          : null;
    return sentence === null ? null : sentenceText(sentence, GAP);
  };
  const shortIn = (rule: Rule, situation: RuleSituation): ShortForm =>
    shortForm(rule, situation, ruleSentence(rule, situation, brief), brief, GAP, tag);
  const short = (rule: Rule): ShortForm => shortIn(rule, index.situation(rule.id));
  const title = (id: RuleId): string => {
    const found = index.rule(id);
    if (found === undefined) return id;
    const number = formatMessage(list.number, { number: found.run + 1 });
    return found.rule.label === undefined ? number : `${number} ${quoted(shownMapText(found.rule.label))}`;
  };

  /** What a row shows of a rule beside the author's marks and the search: read once per text of the
   *  rule, which is made anew whenever anything it reads changed, its place in run order included. */
  const rowFacts = (rule: Rule, run: number, text: RuleText): RowFacts => {
    const situation = index.situation(rule.id);
    const divider = dividerTitle(rule, situation);
    return {
      number: run + 1,
      label: shownLabel(rule.label),
      short: rule.label === undefined ? shortIn(rule, situation) : null,
      sentence: text.plain,
      divider: divider === undefined ? null : shownMapText(divider),
      kinds: ruleKinds(rule),
      repeat: repeatTip(rule),
      goal: rule.visible === true,
      goalEmpty: rule.visible === true && text.fields.goal.trim() === '',
      offAtStart: rule.active !== true,
      skipped: rule.skip === true,
    };
  };
  /** Each text's row facts, and its hit for the phrase last asked. */
  const rows = new WeakMap<RuleText, { readonly facts: RowFacts; phrase: string; hit: RuleHit | null }>();

  return {
    names,
    counters: () => countersInReach(scope.script, model.main.script),
    context,
    sentence: (rule) => texts(rule).plain,
    pause: pauseOf,
    search: (rule) => texts(rule).search,
    goal: (rule) => texts(rule).fields.goal,
    row(id, { phrase, ...marks }) {
      const found = index.rule(id);
      if (found === undefined) throw new Error(`rules: the list shows a rule ${id} the script lacks`);
      const { rule, run } = found;
      const text = texts(rule);
      let kept = rows.get(text);
      if (kept === undefined) {
        kept = { facts: rowFacts(rule, run, text), phrase: '', hit: null };
        rows.set(text, kept);
      }
      if (phrase !== kept.phrase) {
        kept.phrase = phrase;
        kept.hit = phrase === '' ? null : hitIn(text.fields, phrase);
      }
      return { ...kept.facts, hit: kept.hit, ...marks };
    },
    short,
    title,
    namingLine(line) {
      const text = lineText(line);
      return text === null
        ? title(line.rule)
        : formatMessage(list.namingLine, { rule: title(line.rule), line: text });
    },
    lineText,
    places,
  };
}
