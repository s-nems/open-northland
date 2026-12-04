import type { CatalogueEntry, CatalogueSection } from './entry.js';
import type { CatalogueAnswer } from './search.js';

/** The word a hit of each section is introduced by. */
const LABELS: { readonly [S in CatalogueSection]: string } = {
  conditions: 'condition',
  actions: 'action',
  plan: 'plan',
  recipes: 'recipe',
  tribe: 'tribe',
  job: 'job',
  vehicleType: 'vehicleType',
  good: 'good',
  houseType: 'houseType',
  house: 'house',
  traits: 'trait',
  concepts: 'concept',
  entities: 'entity',
};
/** Sections whose entries are names alone, listed on one line. */
const NAME_LISTS: ReadonlySet<CatalogueSection> = new Set([
  'tribe',
  'job',
  'vehicleType',
  'good',
  'houseType',
  'house',
]);

/** Sections a listing prints whole: few entries, each read for its shape. */
const WHOLE_LISTINGS: ReadonlySet<CatalogueSection> = new Set(['entities']);

/** Sections no tool of this server writes: the recipes. */
const REFERENCE_ONLY: ReadonlySet<CatalogueSection> = new Set(['recipes']);

const INDENT = '  ';

function hitLines(hit: CatalogueEntry): string[] {
  const label = LABELS[hit.section];
  const notes = hit.notes.length === 0 ? [] : [`${INDENT}note: ${hit.notes.join(' ')}`];
  const example = hit.example === null ? [] : [`${INDENT}example: ${hit.example}`];
  if (hit.section === 'recipes')
    return [`${label} ${hit.name}: ${hit.sentence}`, `${INDENT}params: ${hit.signature ?? '{}'}`, ...notes];
  if (hit.section === 'entities')
    return [
      `${label} ${hit.name}: ${hit.sentence}`,
      `${INDENT}value: ${hit.signature ?? '{}'}`,
      ...example,
      ...notes,
    ];
  if (hit.signature === null) {
    const head = hit.sentence === '' ? `${label} ${hit.name}` : `${label} ${hit.name}: ${hit.sentence}`;
    return [head, ...(hit.notes.length === 0 ? [] : [`${INDENT}${hit.notes.join(' ')}`])];
  }
  return [`${label} ${hit.name} ${hit.signature}`, `${INDENT}reads: ${hit.sentence}`, ...example, ...notes];
}

const named = (hit: CatalogueEntry) => (hit.sentence === '' ? hit.name : `${hit.name} (${hit.sentence})`);

function listingLines(answer: CatalogueAnswer): string[] {
  const section = answer.in;
  if (section !== null && NAME_LISTS.has(section)) return [answer.hits.map(named).join('; ')];
  if (section !== null && WHOLE_LISTINGS.has(section)) return answer.hits.flatMap(hitLines);
  return answer.hits.map((hit) => `${hit.name}: ${hit.sentence}`);
}

const where = (answer: CatalogueAnswer) => (answer.in === null ? '' : ` in ${answer.in}`);

function header(answer: CatalogueAnswer): string {
  const total = answer.hits.length + answer.more;
  switch (answer.match) {
    case 'matched': {
      if (answer.exact === 0)
        return `${total} ${total === 1 ? 'entry matches' : 'entries match'} "${answer.query}"${where(answer)}.`;
      const exact = answer.exact === 1 ? 'Exact match' : `${answer.exact} exact matches`;
      const others = total - answer.exact;
      const mention = others === 1 ? '1 other entry mentions' : `${others} other entries mention`;
      return `${exact} for "${answer.query}"${where(answer)}; ${mention} its words.`;
    }
    case 'nearest':
      return `Nothing matches "${answer.query}"${where(answer)}. The nearest entries by spelling only, which may be unrelated:`;
    case 'listing':
      return `${answer.in} (${total}):`;
    case 'sections':
      return 'Catalogue sections. Pass one as "in" with a query, or with an empty query to list it:';
  }
}

function moreLine(answer: CatalogueAnswer): string[] {
  if (answer.more === 0) return [];
  const narrow =
    answer.match === 'listing'
      ? 'Add a query or raise "limit".'
      : `Add words${answer.in === null ? ', pass "in"' : ''} or raise "limit".`;
  return [`${answer.more} more not shown. ${narrow}`];
}

/** `answer` as the plain English text the agent reads: a header, each hit in a few lines, how many
 *  more there are, and the legend of the value types the hits name, once. */
export function renderCatalogueHits(answer: CatalogueAnswer): string {
  const body =
    answer.match === 'listing' || answer.match === 'sections'
      ? listingLines(answer)
      : answer.hits.flatMap(hitLines);
  const legend = answer.legend.length === 0 ? [] : ['Legend:', ...answer.legend];
  const reference = [...new Set(answer.hits.map((hit) => hit.section))].filter((section) =>
    REFERENCE_ONLY.has(section),
  );
  const only =
    answer.match === 'sections' || reference.length === 0
      ? []
      : [
          `The ${reference.join(' and ')} hits are reference only, not writable yet: no tool here writes them.`,
        ];
  return [header(answer), ...only, ...body, ...moreLine(answer), ...legend].join('\n');
}
