import type { SubMapId } from '@open-northland/data';
import type { ScopeDocuments } from '@open-northland/editor/model';
import { GOAL_FIELDS, RESULT_FIELDS, type Rule, type TextId } from '@open-northland/map-format';
import { refusalLine } from '../call/index.js';
import { type RuleReading, ruleSentenceText } from '../script/index.js';
import { bareId } from '../session/index.js';
import { findsAny, isKeyword, splitWords, wordsOf } from '../words/index.js';
import type { ThingKind } from './ids.js';

/** How a query word was read: a line kind, an id of the scope, or a word of labels, texts and
 *  sentences. */
type Term =
  | { readonly kind: 'line'; readonly written: string; readonly lineKind: string }
  | { readonly kind: 'id'; readonly written: string; readonly rules: ReadonlySet<string> }
  | { readonly kind: 'word'; readonly word: string };

/** A query as read, with what it searches. */
export interface QueryReading {
  readonly terms: readonly Term[];
  readonly reading: RuleReading;
  readonly texts: ScopeDocuments['texts']['texts'];
}

export type QueryAnswer =
  | { readonly ok: true; readonly reading: QueryReading }
  | { readonly ok: false; readonly refusal: string };

/** What a term weighs where it is found: a kind or an id, a label or a text the rule names, its
 *  sentence. Agent design values: the more exact place ranks first. */
const EXACT_WEIGHT = 3;
const NAMED_WEIGHT = 2;
const SENTENCE_WEIGHT = 1;
const TOKENS = /[\s,;"'()[\]]+/;

const KINDS: ReadonlyMap<string, string> = new Map(
  [...Object.keys(GOAL_FIELDS), ...Object.keys(RESULT_FIELDS)].map((kind) => [kind.toLowerCase(), kind]),
);

/**
 * `query` read term by term: a word equal to a line kind finds the rules holding a line of it, one
 * equal to an id of the scope the rules naming it, and any other word its letters in labels and texts
 * first, in sentences last.
 */
export function readQuery(
  query: string,
  scope: SubMapId | null,
  known: ReadonlyMap<string, ThingKind>,
  documents: ScopeDocuments,
  reading: RuleReading,
): QueryAnswer {
  const terms: Term[] = [];
  const words = new Set<string>();
  for (const token of query.split(TOKENS)) {
    if (token === '') continue;
    const lineKind = KINDS.get(token.toLowerCase());
    if (lineKind !== undefined) {
      terms.push({ kind: 'line', written: token, lineKind });
      continue;
    }
    const bare = bareId(scope, token);
    if (bare.ok && known.has(bare.id)) {
      const rules = reading.index
        .usesOf(bare.id)
        .flatMap((use) => (use.where === 'computer' ? [] : [use.rule]));
      terms.push({ kind: 'id', written: token, rules: new Set(rules) });
      continue;
    }
    for (const word of wordsOf(token).filter(isKeyword)) words.add(word);
  }
  for (const word of words) terms.push({ kind: 'word', word });
  if (terms.length === 0) {
    const message = `query "${query}" holds no line kind, id or word to find.`;
    return { ok: false, refusal: refusalLine('badArgument', message) };
  }
  return { ok: true, reading: { terms, reading, texts: documents.texts.texts } };
}

interface Haystack {
  /** Words of the rule's label and of every language of the texts it names. */
  readonly named: ReadonlySet<string>;
  readonly sentence: ReadonlySet<string>;
}

/** The words of `text` as written and with camel case split, so `setWeather` holds `weather`. */
const tokensOf = (text: string): ReadonlySet<string> => new Set([...wordsOf(text), ...splitWords(text)]);

function haystackOf(rule: Rule, { reading, texts }: QueryReading): Haystack {
  const named = reading.index
    .namedBy(rule.id)
    .flatMap((referent) => (typeof referent === 'string' ? [referent] : []));
  const textIds = new Set([...named, ...(rule.objective === undefined ? [] : [rule.objective])]);
  const words = [...textIds].flatMap((id) => Object.values(texts[id as TextId] ?? {}));
  return {
    named: tokensOf([rule.label ?? '', ...words].join(' ')),
    sentence: tokensOf(ruleSentenceText(rule, reading)),
  };
}

/** What `term` weighs in `rule`, 0 where it is not found. */
function weightOf(term: Term, rule: Rule, haystack: () => Haystack): number {
  switch (term.kind) {
    case 'line':
      return [...rule.conditions, ...rule.actions].some((line) => line.kind === term.lineKind)
        ? EXACT_WEIGHT
        : 0;
    case 'id':
      return term.rules.has(rule.id) ? EXACT_WEIGHT : 0;
    case 'word': {
      const { named, sentence } = haystack();
      if (findsAny(term.word, named)) return NAMED_WEIGHT;
      return findsAny(term.word, sentence) ? SENTENCE_WEIGHT : 0;
    }
  }
}

function termText(term: Term): string {
  switch (term.kind) {
    case 'line':
      return `"${term.written}" the line kind ${term.lineKind}`;
    case 'id':
      return `"${term.written}" an id, the rules naming it`;
    case 'word':
      return `"${term.word}" a word, in labels and texts first, then in sentences`;
  }
}

/**
 * The rules of `held` holding every term, those found in more exact places first, then in run order;
 * where none holds every term, those holding the most, said to be the nearest.
 */
export function selectByQuery<Entry extends { readonly rule: Rule; readonly run: number }>(
  held: readonly Entry[],
  query: QueryReading,
): { readonly held: readonly Entry[]; readonly notes: readonly string[] } {
  const { terms } = query;
  const scored = held.map((entry) => {
    let haystack: Haystack | undefined;
    const lazily = () => {
      haystack ??= haystackOf(entry.rule, query);
      return haystack;
    };
    const weights = terms.map((term) => weightOf(term, entry.rule, lazily));
    const found = weights.filter((weight) => weight > 0).length;
    return { entry, found, total: weights.reduce((sum, weight) => sum + weight, 0) };
  });
  const notes = [`Query read as: ${terms.map(termText).join('; ')}. A rule must hold every one.`];
  let kept = scored.filter(({ found }) => found === terms.length);
  if (kept.length === 0) {
    kept = scored.filter(({ found }) => found > 0);
    if (kept.length > 0)
      notes.push(`No rule holds all ${terms.length}: the nearest follow, those holding the most first.`);
  }
  kept.sort((a, b) => b.found - a.found || b.total - a.total || a.entry.run - b.entry.run);
  return { held: kept.map(({ entry }) => entry), notes };
}
