/** How many alternatives a refusal offers. An agent design value. */
export const NEAREST_COUNT = 5;
const TRIGRAM = 3;
const ID = /^([a-z]+)(\d+)$/;

function trigrams(text: string): Set<string> {
  const padded = ` ${text.toLowerCase()} `;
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

/** The `count` words of `candidates` nearest to `written` by their letters, nearest first. */
export function nearestWords(written: string, candidates: Iterable<string>, count = NEAREST_COUNT): string[] {
  return [...candidates]
    .map((candidate, order) => ({ candidate, order, near: similarity(written, candidate) }))
    .sort((a, b) => b.near - a.near || a.order - b.order)
    .slice(0, count)
    .map(({ candidate }) => candidate);
}

/** A thing a field may name: its id and the author's label. */
export interface NamedThing {
  readonly id: string;
  readonly label?: string | undefined;
}

/** How far `id` stands from `written`: by number where both are ids of one prefix, else by letters. */
function distance(written: string, thing: NamedThing): number {
  const a = ID.exec(written);
  const b = ID.exec(thing.id);
  if (a !== null && b !== null && a[1] === b[1]) return Math.abs(Number(a[2]) - Number(b[2]));
  const near = Math.max(similarity(written, thing.id), similarity(written, thing.label ?? ''));
  return Number.MAX_SAFE_INTEGER * (1 - near);
}

/** `p1 "Plaża"`: an id with its label. */
export const thingText = ({ id, label }: NamedThing): string =>
  label === undefined ? id : `${id} ${JSON.stringify(label)}`;

/** The `count` things nearest to `written`, as ids with their labels. */
export function nearestThings(
  written: string,
  things: Iterable<NamedThing>,
  count = NEAREST_COUNT,
): string[] {
  return [...things]
    .map((thing, order) => ({ thing, order, far: distance(written, thing) }))
    .sort((a, b) => a.far - b.far || a.order - b.order)
    .slice(0, count)
    .map(({ thing }) => thingText(thing));
}
