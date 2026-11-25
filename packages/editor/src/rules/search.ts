import {
  type CatalogueEntry,
  COMMON_GOALS,
  COMMON_RESULTS,
  catalogueEntries,
  entryFacts,
} from './catalogue.js';
import { entrySentence } from './sentences/line.js';
import { type Sentence, sentenceText } from './sentences/sentence.js';
import type { SentenceContext } from './sentences/values.js';

type Table = 'goals' | 'results';

interface Indexed {
  readonly entry: CatalogueEntry;
  /** The original names, as a query spells them. */
  readonly names: readonly string[];
  readonly text: string;
}

/** The picker's entries made searchable in one or more languages. */
export interface CatalogueSearch {
  readonly entries: { readonly [T in Table]: readonly Indexed[] };
  readonly kindWords: ReadonlySet<string>;
}

/** Lower case without diacritics or punctuation, so „Żółty” matches `zolty`. */
function folded(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/ł/g, 'l')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** The sentence with its optional parts shown, so their words find the entry too. */
function everyPart(sentence: Sentence): Sentence {
  return sentence.map((part) => (part.kind === 'optional' ? { ...part, shown: true } : part));
}

const keyOf = (entry: CatalogueEntry) => `${entry.table} ${entry.op}`;

/** The common entries first, then the rest in catalogue order. */
function entriesOf(table: Table): readonly CatalogueEntry[] {
  const common = table === 'goals' ? COMMON_GOALS : COMMON_RESULTS;
  const seen = new Set(common.map(keyOf));
  return [...common, ...catalogueEntries(table).filter((entry) => !seen.has(keyOf(entry)))];
}

/**
 * The picker's search over `contexts`, the author's language first (RULES.md section 2: the author's
 * language and English). An entry matches by its sentence, its category, its original names and the
 * script and everyday words its row and each language give it. It renders every entry in every
 * language, so the caller builds it once per set of languages and keeps it.
 */
export function catalogueSearch(contexts: readonly SentenceContext[]): CatalogueSearch {
  const index = (table: Table) =>
    entriesOf(table).map((entry) => {
      const facts = entryFacts(entry);
      const words = contexts.flatMap((context) => {
        const aliases: Readonly<Record<string, string | undefined>> = context.vocabulary.search[facts.table];
        return [
          sentenceText(everyPart(entrySentence(entry, context)), ' '),
          context.vocabulary.categories[facts.category],
          ...facts.names.map((op) => aliases[op] ?? ''),
        ];
      });
      return {
        entry,
        names: facts.names.map(folded),
        text: folded([...facts.names, ...facts.aliases, ...words].join(' ')),
      };
    });
  const kindWords = contexts.flatMap((context) => folded(context.vocabulary.search.kindWords).split(' '));
  return { entries: { goals: index('goals'), results: index('results') }, kindWords: new Set(kindWords) };
}

const DIGITS = /^\p{N}+$/u;

/**
 * The entries of `table` that every word of `query` finds, an entry named exactly as the query
 * first. Digits and words for the kind of entry are left out of the query; a query left empty finds
 * nothing.
 */
export function searchCatalogue(
  search: CatalogueSearch,
  table: Table,
  query: string,
): readonly CatalogueEntry[] {
  const whole = folded(query);
  const words = whole
    .split(' ')
    .filter((word) => word !== '' && !DIGITS.test(word) && !search.kindWords.has(word));
  if (words.length === 0) return [];
  const found = search.entries[table].filter(({ text }) => words.every((word) => text.includes(word)));
  const exact = found.filter(({ names }) => names.includes(whole));
  return [...exact, ...found.filter((item) => !exact.includes(item))].map(({ entry }) => entry);
}
