import type { AgentPorts, ContentPort, WordsPort } from '../ports/index.js';
import { compactWords, findsWord, isKeyword, similarity, splitWords, wordsOf } from '../words/index.js';
import { conceptEntries } from './concepts.js';
import { contentEntries, namedValueEntries, traitEntries } from './content.js';
import { entityEntries } from './entities.js';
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

/** The sections of names the game holds a short, fixed list of: a query none of them matches lists them
 *  all, so the agent learns the game has no such thing. */
export const CLOSED_SECTIONS: ReadonlySet<CatalogueSection> = new Set([
  'good',
  'tribe',
  'job',
  'vehicleType',
]);
/** The most characters a closed section's names take in an answer that found none of them. An agent
 *  design value: every good, tribe, job or vehicle type of the data pack fits. */
export const CLOSED_LISTING_CHARS = 4000;

/** What a query word found weighs: in the name, among the terms, in the sentence. */
const NAME_WEIGHT = 3;
const TERM_WEIGHT = 2;
const SENTENCE_WEIGHT = 1;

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
  /** How many hits are entries the query names whole, which come first. */
  readonly exact: number;
  /** The legend lines the hits' signatures use, each once. */
  readonly legend: readonly string[];
  /** Every name of a closed section none of whose names the query matched, where they fit; then no hit
   *  is listed. */
  readonly whole?: readonly string[];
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

function indexed(entry: CatalogueEntry, order: number): Indexed {
  return {
    entry,
    order,
    name: compactWords(entry.name),
    names: splitWords(entry.name),
    terms: [...new Set(entry.terms.flatMap((term) => [compactWords(term), ...splitWords(term)]))],
    words: [...new Set(splitWords(entry.sentence))],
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
  const { names, checkSeconds, people } = ports.content;
  const context = templateContext(vocabulary, checkSeconds, people);
  const entries = [
    ...lineEntries(context, names),
    ...planEntries(context, names),
    ...recipeEntries(),
    ...contentEntries(names, ports.content),
    ...namedValueEntries(),
    ...traitEntries(vocabulary),
    ...conceptEntries(checkSeconds),
    ...entityEntries(),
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

/** What `word` weighs in `item`: by the best place it is found in, 0 where it is not. */
function weightOf(word: string, item: Indexed): number {
  if (item.name === word || item.names.some((token) => findsWord(word, token))) return NAME_WEIGHT;
  if (item.terms.some((token) => findsWord(word, token))) return TERM_WEIGHT;
  return item.words.some((token) => findsWord(word, token)) ? SENTENCE_WEIGHT : 0;
}

/** How near `item`'s name and terms come to the query, written whole or word by word. */
function nearness(query: readonly string[], item: Indexed): number {
  const tokens = [item.name, ...item.names, ...item.terms];
  const written = [query.join(''), ...query];
  return Math.max(...written.flatMap((word) => tokens.map((token) => similarity(word, token))));
}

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

/** Where each name a query spells whole stands in it: the whole query, or one word of it as written
 *  (`showInfoText timePassed` names both kinds). */
function spelledNames(query: string): ReadonlyMap<string, number> {
  const spelled = new Map<string, number>([[compactWords(query), 0]]);
  for (const [at, word] of wordsOf(query).entries()) if (!spelled.has(word)) spelled.set(word, at + 1);
  return spelled;
}

/**
 * The entries `request` asks for: every entry whose name the query spells whole first, in the query's
 * order and past the limit, then those its words find, the more words found the earlier; never none:
 * the nearest names by their letters when no word finds one. An empty query lists the section `in`
 * names, or the sections without one.
 */
export function searchCatalogue(
  ports: Pick<AgentPorts, 'words' | 'content'>,
  request: CatalogueRequest,
): CatalogueAnswer {
  const catalogue = catalogueIndex(ports);
  const within = request.in ?? null;
  const pool = catalogue.entries.filter((item) => within === null || item.entry.section === within);
  const query = splitWords(request.query).filter(isKeyword);
  const answer = (
    match: CatalogueMatch,
    found: readonly CatalogueEntry[],
    limit: number,
    exact = 0,
  ): CatalogueAnswer => {
    const hits = found.slice(0, Math.max(1, Math.floor(limit)));
    // Beside an exact match the other hits print by name alone, so only the exact ones need a legend.
    const printed = exact > 0 ? hits.slice(0, exact) : hits;
    return {
      query: request.query,
      in: within,
      match,
      hits,
      more: found.length - hits.length,
      exact,
      legend: match === 'listing' || match === 'sections' ? [] : legendOf(printed, catalogue),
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
  const spelled = spelledNames(request.query);
  const scored = pool.flatMap((item) => {
    const weights = query.map((word) => weightOf(word, item));
    const found = weights.filter((weight) => weight > 0).length;
    const exact = spelled.get(item.name) ?? null;
    if (found === 0 && exact === null) return [];
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    return [{ item, exact, found, total }];
  });
  if (scored.length > 0) {
    const place = (exact: number | null) => exact ?? Number.POSITIVE_INFINITY;
    scored.sort(
      (a, b) =>
        place(a.exact) - place(b.exact) ||
        b.found - a.found ||
        b.total - a.total ||
        a.item.order - b.item.order,
    );
    const exact = scored.filter((each) => each.exact !== null).length;
    return answer(
      'matched',
      scored.map(({ item }) => item.entry),
      Math.max(request.limit ?? DEFAULT_CATALOGUE_LIMIT, exact),
      exact,
    );
  }
  const names = pool.map((item) => item.entry.name);
  if (within !== null && CLOSED_SECTIONS.has(within) && names.join(', ').length <= CLOSED_LISTING_CHARS)
    return {
      query: request.query,
      in: within,
      match: 'nearest',
      hits: [],
      more: 0,
      exact: 0,
      legend: [],
      whole: names,
    };
  const limit = request.limit ?? DEFAULT_CATALOGUE_LIMIT;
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
    exact: 0,
    legend: legendOf(hits, catalogue),
  };
}
