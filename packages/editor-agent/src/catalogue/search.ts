import type { AgentPorts, ContentPort, WordsPort } from '../ports/index.js';
import { conceptEntries } from './concepts.js';
import { contentEntries, traitEntries } from './content.js';
import { CATALOGUE_SECTIONS, type CatalogueEntry, type CatalogueSection, SECTION_TEXTS } from './entry.js';
import { FIELDS_KEY, FIELDS_LEGEND, lineEntries } from './lines.js';
import { PLAN_LEGEND, planEntries } from './plan.js';
import { RECIPE_LEGEND, recipeEntries } from './recipes.js';
import { templateContext } from './template.js';
import { VALUE_LEGEND } from './values.js';

/** How many hits a search answers with unless the call says otherwise. */
export const DEFAULT_CATALOGUE_LIMIT = 5;
/** How many names a listing of a section answers with unless the call says otherwise: every line
 *  kind of either list fits. */
export const DEFAULT_LISTING_LIMIT = 120;

/** A query word this long or longer also finds the longer words it starts; a term this long or longer
 *  also finds a query word that adds at most a short ending to it (`soldiers`, `spawned`). */
const PREFIX_LETTERS = 3;
const STEM_LETTERS = 4;
const ENDING_LETTERS = 2;
/** What a query word found weighs: in the name, among the terms, in the sentence. */
const NAME_WEIGHT = 3;
const TERM_WEIGHT = 2;
const SENTENCE_WEIGHT = 1;
/** Words that find nearly every entry and so are no query. */
const STOP_WORDS: ReadonlySet<string> = new Set([
  'a',
  'an',
  'and',
  'at',
  'by',
  'for',
  'how',
  'in',
  'is',
  'it',
  'of',
  'on',
  'or',
  'the',
  'to',
  'when',
  'with',
]);
const TRIGRAM = 3;

export interface CatalogueRequest {
  readonly query: string;
  readonly in?: CatalogueSection;
  readonly limit?: number;
}

/** How the hits were found: by the query's words, as the nearest names when no word matched, as the
 *  listing of a section for an empty query, or as the sections for an empty query without one. */
export type CatalogueMatch = 'matched' | 'nearest' | 'listing' | 'sections';

export interface CatalogueAnswer {
  readonly query: string;
  readonly in: CatalogueSection | null;
  readonly match: CatalogueMatch;
  readonly hits: readonly CatalogueEntry[];
  /** How many more the limit cut. */
  readonly more: number;
  /** The legend lines the hits' signatures use, each once. */
  readonly legend: readonly string[];
}

interface Indexed {
  readonly entry: CatalogueEntry;
  readonly order: number;
  readonly name: string;
  readonly names: readonly string[];
  readonly terms: readonly string[];
  readonly words: readonly string[];
}

/** Every entry of the catalogue in section order, made searchable, and the legend lines by key. */
export interface CatalogueIndex {
  readonly entries: readonly Indexed[];
  readonly legend: ReadonlyMap<string, string>;
}

/** Lower case letters and digits, camel case split: `spawnPeople` is `spawn people`. */
function words(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== '');
}

const compact = (text: string): string => words(text).join('');

function indexed(entry: CatalogueEntry, order: number): Indexed {
  return {
    entry,
    order,
    name: compact(entry.name),
    names: words(entry.name),
    terms: [...new Set(entry.terms.flatMap((term) => [compact(term), ...words(term)]))],
    words: [...new Set(words(entry.sentence))],
  };
}

const index = new WeakMap<WordsPort, WeakMap<ContentPort, CatalogueIndex>>();

/** The catalogue in the words port's English, with the content port's names; built once per pair. */
export function catalogueIndex(ports: Pick<AgentPorts, 'words' | 'content'>): CatalogueIndex {
  const byContent = index.get(ports.words) ?? new WeakMap<ContentPort, CatalogueIndex>();
  index.set(ports.words, byContent);
  const known = byContent.get(ports.content);
  if (known !== undefined) return known;
  const { vocabulary } = ports.words;
  const { names, checkSeconds } = ports.content;
  const context = templateContext(vocabulary, checkSeconds);
  const entries = [
    ...lineEntries(context, names),
    ...planEntries(context, names),
    ...recipeEntries(),
    ...contentEntries(names),
    ...traitEntries(vocabulary),
    ...conceptEntries(checkSeconds),
  ];
  const sectionOrder = (entry: CatalogueEntry) => CATALOGUE_SECTIONS.indexOf(entry.section);
  const sorted = entries
    .map((entry, at) => ({ entry, at }))
    .sort((a, b) => sectionOrder(a.entry) - sectionOrder(b.entry) || a.at - b.at)
    .map(({ entry }, order) => indexed(entry, order));
  const legend = new Map([[FIELDS_KEY, FIELDS_LEGEND], ...VALUE_LEGEND, ...PLAN_LEGEND, ...RECIPE_LEGEND]);
  const built = { entries: sorted, legend };
  byContent.set(ports.content, built);
  return built;
}

/** Whether query word `word` finds `token`: the same word, a word it begins, or one its stem begins. */
function finds(word: string, token: string): boolean {
  if (word === token) return true;
  if (word.length >= PREFIX_LETTERS && token.startsWith(word)) return true;
  return (
    token.length >= STEM_LETTERS && word.length - token.length <= ENDING_LETTERS && word.startsWith(token)
  );
}

/** What `word` weighs in `item`: by the best place it is found in, 0 where it is not. */
function weightOf(word: string, item: Indexed): number {
  if (item.name === word || item.names.some((token) => finds(word, token))) return NAME_WEIGHT;
  if (item.terms.some((token) => finds(word, token))) return TERM_WEIGHT;
  return item.words.some((token) => finds(word, token)) ? SENTENCE_WEIGHT : 0;
}

function trigrams(text: string): Set<string> {
  const padded = ` ${text} `;
  const grams = new Set<string>();
  for (let at = 0; at + TRIGRAM <= padded.length; at++) grams.add(padded.slice(at, at + TRIGRAM));
  return grams;
}

/** The Dice similarity of two words by their trigrams, 0 to 1. */
function similarity(a: string, b: string): number {
  const left = trigrams(a);
  const right = trigrams(b);
  let shared = 0;
  for (const gram of left) if (right.has(gram)) shared++;
  return (2 * shared) / (left.size + right.size);
}

/** How near `item`'s name and terms come to the query, written whole or word by word. */
function nearness(query: readonly string[], item: Indexed): number {
  const tokens = [item.name, ...item.names, ...item.terms];
  const written = [query.join(''), ...query];
  return Math.max(...written.flatMap((word) => tokens.map((token) => similarity(word, token))));
}

const keyword = (word: string) => !STOP_WORDS.has(word);

function legendOf(hits: readonly CatalogueEntry[], catalogue: CatalogueIndex): string[] {
  const keys = [...new Set(hits.flatMap((hit) => hit.legend))];
  return keys.flatMap((key) => {
    const line = catalogue.legend.get(key);
    return line === undefined ? [] : [line];
  });
}

/** The sections overview: each section with what it holds and how many entries. */
function sectionsOverview(catalogue: CatalogueIndex): CatalogueEntry[] {
  return CATALOGUE_SECTIONS.map((section) => {
    const count = catalogue.entries.filter((item) => item.entry.section === section).length;
    return {
      section,
      name: section,
      signature: null,
      sentence: `${SECTION_TEXTS[section]} (${count})`,
      example: null,
      notes: [],
      terms: [],
      legend: [],
    };
  });
}

/**
 * The entries `request` asks for: those its words find, the more words found the earlier, a name the
 * query spells whole first; never none: the nearest names by their letters when no word finds one.
 * An empty query lists the section `in` names, or the sections without one.
 */
export function searchCatalogue(
  ports: Pick<AgentPorts, 'words' | 'content'>,
  request: CatalogueRequest,
): CatalogueAnswer {
  const catalogue = catalogueIndex(ports);
  const within = request.in ?? null;
  const pool = catalogue.entries.filter((item) => within === null || item.entry.section === within);
  const query = words(request.query).filter(keyword);
  const answer = (
    match: CatalogueMatch,
    found: readonly CatalogueEntry[],
    limit: number,
  ): CatalogueAnswer => {
    const hits = found.slice(0, Math.max(1, Math.floor(limit)));
    return {
      query: request.query,
      in: within,
      match,
      hits,
      more: found.length - hits.length,
      legend: match === 'listing' || match === 'sections' ? [] : legendOf(hits, catalogue),
    };
  };
  if (query.length === 0) {
    const limit = request.limit ?? DEFAULT_LISTING_LIMIT;
    if (within === null) return answer('sections', sectionsOverview(catalogue), CATALOGUE_SECTIONS.length);
    return answer(
      'listing',
      pool.map((item) => item.entry),
      limit,
    );
  }
  const limit = request.limit ?? DEFAULT_CATALOGUE_LIMIT;
  const whole = compact(request.query);
  const scored = pool.flatMap((item) => {
    const weights = query.map((word) => weightOf(word, item));
    const found = weights.filter((weight) => weight > 0).length;
    if (found === 0) return [];
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    return [{ item, exact: item.name === whole ? 1 : 0, found, total }];
  });
  if (scored.length > 0) {
    scored.sort(
      (a, b) => b.exact - a.exact || b.found - a.found || b.total - a.total || a.item.order - b.item.order,
    );
    return answer(
      'matched',
      scored.map(({ item }) => item.entry),
      limit,
    );
  }
  const nearest = pool
    .map((item) => ({ item, near: nearness(query, item) }))
    .sort((a, b) => b.near - a.near || a.item.order - b.item.order);
  const found = nearest.map(({ item }) => item.entry);
  const hits = found.slice(0, Math.max(1, Math.floor(limit)));
  return {
    query: request.query,
    in: within,
    match: 'nearest',
    hits,
    more: 0,
    legend: legendOf(hits, catalogue),
  };
}
