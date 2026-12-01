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

/** Editor design values: a keyword this long or longer is a stem, which also finds the longer words
 *  that start with it („minut” finds „minutach”); a query word this long or longer also finds the
 *  keywords it starts, as the author types them. */
const STEM_LETTERS = 4;
const PREFIX_LETTERS = 3;

interface Indexed {
  readonly entry: CatalogueEntry;
  /** Its kinds and the names the original's script spells them by, as a query spells them. */
  readonly names: readonly string[];
  /** The script and everyday words its row and each language give it. */
  readonly keywords: readonly string[];
  /** Its names, its keywords, its sentence with every part and its category. */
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

const keyOf = (entry: CatalogueEntry) => `${entry.table} ${entry.kind}`;

/** The common entries first, then the rest in catalogue order. */
function entriesOf(table: Table): readonly CatalogueEntry[] {
  const common = table === 'goals' ? COMMON_GOALS : COMMON_RESULTS;
  const seen = new Set(common.map(keyOf));
  return [...common, ...catalogueEntries(table).filter((entry) => !seen.has(keyOf(entry)))];
}

/**
 * The picker's search over `contexts`, the author's language first (the author's
 * language and English). An entry matches by its keywords, the script and everyday words its row and
 * each language give it, and by any part of its text: its sentence, its category, its original names
 * and its keywords. It renders every
 * entry in every language, so the caller builds it once per set of languages and keeps it.
 */
export function catalogueSearch(contexts: readonly SentenceContext[]): CatalogueSearch {
  const index = (table: Table) =>
    entriesOf(table).map((entry) => {
      const facts = entryFacts(entry);
      const everyday = contexts.flatMap((context) => {
        const words: Readonly<Record<string, string | undefined>> = context.vocabulary.search[facts.table];
        return facts.kinds.map((kind) => words[kind] ?? '');
      });
      const body = contexts.flatMap((context) => [
        sentenceText(everyPart(entrySentence(entry, context)), ' '),
        context.vocabulary.categories[facts.category],
      ]);
      const names = [...facts.kinds, ...facts.originals];
      const keywords = folded([...facts.aliases, ...everyday].join(' '));
      return {
        entry,
        names: names.map(folded),
        keywords: keywords.split(' ').filter((word) => word !== ''),
        text: folded([...names, keywords, ...body].join(' ')),
      };
    });
  const kindWords = contexts.flatMap((context) => folded(context.vocabulary.search.kindWords).split(' '));
  return { entries: { goals: index('goals'), results: index('results') }, kindWords: new Set(kindWords) };
}

const DIGITS = /^\p{N}+$/u;

/** Whether query word `word` finds keyword `keyword`: the same word, a word its stem begins, or the
 *  beginning of it as typed. */
function findsKeyword(word: string, keyword: string): boolean {
  if (word === keyword) return true;
  if (keyword.length >= STEM_LETTERS && word.startsWith(keyword)) return true;
  return word.length >= PREFIX_LETTERS && keyword.startsWith(word);
}

/**
 * The entries of `table` that every word of `query` finds among their keywords or in their text: an
 * entry named exactly as the query first, then the more words found among an entry's keywords the
 * earlier, else in the catalogue's order. Digits and words for the kind of entry are left out of the
 * query; a query left empty finds nothing.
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
  const found = search.entries[table].flatMap((item) => {
    let keywordHits = 0;
    for (const word of words) {
      if (item.keywords.some((keyword) => findsKeyword(word, keyword))) keywordHits += 1;
      else if (!item.text.includes(word)) return [];
    }
    const exact = item.names.includes(whole);
    return [{ item, rank: exact ? Number.POSITIVE_INFINITY : keywordHits }];
  });
  // A stable sort keeps the catalogue's order among entries of one rank.
  return found.sort((a, b) => b.rank - a.rank).map(({ item }) => item.entry);
}
