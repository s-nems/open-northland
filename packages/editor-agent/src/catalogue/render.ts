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
  sound: 'sound',
  chestType: 'chestType',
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
  'sound',
  'chestType',
]);

/** Sections a listing prints whole: few entries, each read for its shape. */
const WHOLE_LISTINGS: ReadonlySet<CatalogueSection> = new Set(['entities']);

const INDENT = '  ';

function hitLines(hit: CatalogueEntry): string[] {
  const label = LABELS[hit.section];
  const notes = hit.notes.length === 0 ? [] : [`${INDENT}note: ${hit.notes.join(' ')}`];
  const example = hit.example === null ? [] : [`${INDENT}example: ${hit.example}`];
  if (hit.section === 'recipes')
    return [
      `${label} ${hit.name}: ${hit.sentence}`,
      `${INDENT}params: ${hit.signature ?? '{}'}`,
      ...example,
      ...notes,
    ];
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
      if (answer.whole !== undefined)
        return `Nothing matches "${answer.query}"${where(answer)}: the game has no such ${answer.in ?? 'name'}. Every ${answer.in ?? 'name'} it has (${answer.whole.length}):`;
      return `Nothing matches "${answer.query}"${where(answer)}. The nearest entries by spelling only, which may be unrelated:`;
    case 'listing':
      return `${answer.in} (${total}):`;
    case 'sections':
      return 'Catalogue sections. Pass one as "in" with a query, or with an empty query to list it:';
  }
}

function moreLine(answer: CatalogueAnswer): string[] {
  const named = answer.exact > 0 && answer.hits.length > answer.exact;
  if (answer.more === 0 || named) return [];
  const narrow =
    answer.match === 'listing'
      ? 'Add a query or raise "limit".'
      : `Add words${answer.in === null ? ', pass "in"' : ''} or raise "limit".`;
  return [`${answer.more} more not shown. ${narrow}`];
}

/** The hits of a search: in full, or beside entries the query names whole, the others by name alone. */
function hitsLines(answer: CatalogueAnswer): string[] {
  if (answer.exact === 0) return answer.hits.flatMap(hitLines);
  const others = answer.hits.slice(answer.exact).map((hit) => `${LABELS[hit.section]} ${hit.name}`);
  const more = answer.more > 0 ? ` and ${answer.more} more` : '';
  const also =
    others.length === 0 ? [] : [`Also with its words: ${others.join(', ')}${more}; ask one by name.`];
  return [...answer.hits.slice(0, answer.exact).flatMap(hitLines), ...also];
}

/** `answer` as the plain English text the agent reads: a header, each hit in a few lines, how many
 *  more there are, and the legend lines of the value types the hits name that `given` (how many legend
 *  lines an earlier answer gave) leaves to print. */
export function renderCatalogueHits(answer: CatalogueAnswer, given = 0): string {
  const body =
    answer.whole !== undefined
      ? [answer.whole.join(', ')]
      : answer.match === 'listing' || answer.match === 'sections'
        ? listingLines(answer)
        : hitsLines(answer);
  const earlier =
    given === 0 ? 'Legend:' : `Legend, besides ${given} lines given before (legend true repeats them):`;
  const legend = answer.legend.length === 0 ? [] : [earlier, ...answer.legend];
  return [header(answer), ...body, ...moreLine(answer), ...legend].join('\n');
}
