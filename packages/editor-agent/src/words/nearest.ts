/** How many near names a refusal offers. An agent design value. */
export const NEAREST_COUNT = 3;
const TRIGRAM = 3;
const ID_PARTS = /^([a-z]+)(\d+)$/;
/** The most characters of a word that similarity compares; a longer one is compared by its start. An
 *  agent design value: names, ids, labels and search queries are shorter. */
const MAX_COMPARED_CHARS = 256;
/** The most words whose trigrams are kept between searches, the same names being compared again and
 *  again; past it the kept ones are dropped. An agent design value. */
const MAX_KEPT_TRIGRAMS = 10_000;

const kept = new Map<string, ReadonlySet<string>>();

/** The trigrams of `text`'s first {@link MAX_COMPARED_CHARS} characters, case ignored. */
function trigrams(text: string): ReadonlySet<string> {
  const compared = text.slice(0, MAX_COMPARED_CHARS);
  const known = kept.get(compared);
  if (known !== undefined) return known;
  const padded = ` ${compared.toLowerCase()} `;
  const grams = new Set<string>();
  for (let at = 0; at + TRIGRAM <= padded.length; at++) grams.add(padded.slice(at, at + TRIGRAM));
  if (kept.size >= MAX_KEPT_TRIGRAMS) kept.clear();
  kept.set(compared, grams);
  return grams;
}

/** The Dice similarity of two trigram sets, 0 to 1. */
function dice(left: ReadonlySet<string>, right: ReadonlySet<string>): number {
  let shared = 0;
  for (const gram of left) if (right.has(gram)) shared++;
  return (2 * shared) / (left.size + right.size);
}

/** The Dice similarity of two words by their trigrams, case ignored, 0 to 1. */
export function similarity(a: string, b: string): number {
  return dice(trigrams(a), trigrams(b));
}

/** The `count` words of `candidates` nearest to `written` by their letters, nearest first. */
export function nearestWords(written: string, candidates: Iterable<string>, count = NEAREST_COUNT): string[] {
  const query = trigrams(written);
  return [...candidates]
    .map((candidate, order) => ({ candidate, order, near: dice(query, trigrams(candidate)) }))
    .sort((a, b) => b.near - a.near || a.order - b.order)
    .slice(0, count)
    .map(({ candidate }) => candidate);
}

/** The `count` ids of `known` nearest `written`: of its prefix by the closest number, else by letters. */
export function nearestIds(
  written: string,
  known: Iterable<string>,
  count = NEAREST_COUNT,
): readonly string[] {
  const parts = ID_PARTS.exec(written);
  const query = trigrams(written);
  const scored = [...known].map((id, order) => {
    const other = ID_PARTS.exec(id);
    if (parts?.[1] !== undefined && other?.[1] === parts[1])
      return { id, order, sameKind: true, score: Math.abs(Number(other[2]) - Number(parts[2])) };
    return { id, order, sameKind: false, score: -dice(query, trigrams(id)) };
  });
  scored.sort((a, b) => Number(b.sameKind) - Number(a.sameKind) || a.score - b.score || a.order - b.order);
  return scored.slice(0, count).map(({ id }) => id);
}

/** A thing a field may name: its id and the author's label. */
export interface NamedThing {
  readonly id: string;
  readonly label?: string | undefined;
}

/** `p1 "Plaża"`: an id with its label. */
const thingText = ({ id, label }: NamedThing): string =>
  label === undefined ? id : `${id} ${JSON.stringify(label)}`;

/** The `count` things nearest to `written`, as ids with their labels: by number where both are ids of
 *  one prefix, else by the letters of a thing's id or label. */
export function nearestThings(
  written: string,
  things: Iterable<NamedThing>,
  count = NEAREST_COUNT,
): string[] {
  const parts = ID_PARTS.exec(written);
  const query = trigrams(written);
  const distance = (thing: NamedThing): number => {
    const own = ID_PARTS.exec(thing.id);
    if (parts !== null && own !== null && parts[1] === own[1])
      return Math.abs(Number(parts[2]) - Number(own[2]));
    const near = Math.max(dice(query, trigrams(thing.id)), dice(query, trigrams(thing.label ?? '')));
    return Number.MAX_SAFE_INTEGER * (1 - near);
  };
  return [...things]
    .map((thing, order) => ({ thing, order, far: distance(thing) }))
    .sort((a, b) => a.far - b.far || a.order - b.order)
    .slice(0, count)
    .map(({ thing }) => thingText(thing));
}
