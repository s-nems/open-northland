/** How many near names a refusal offers. An agent design value. */
export const NEAREST_COUNT = 3;
const TRIGRAM = 3;
const ID_PARTS = /^([a-z]+)(\d+)$/;

function trigrams(text: string): Set<string> {
  const padded = ` ${text.toLowerCase()} `;
  const grams = new Set<string>();
  for (let at = 0; at + TRIGRAM <= padded.length; at++) grams.add(padded.slice(at, at + TRIGRAM));
  return grams;
}

/** The Dice similarity of two words by their trigrams, case ignored, 0 to 1. */
export function similarity(a: string, b: string): number {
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

/** The `count` ids of `known` nearest `written`: of its prefix by the closest number, else by letters. */
export function nearestIds(
  written: string,
  known: Iterable<string>,
  count = NEAREST_COUNT,
): readonly string[] {
  const parts = ID_PARTS.exec(written);
  const scored = [...known].map((id, order) => {
    const other = ID_PARTS.exec(id);
    if (parts?.[1] !== undefined && other?.[1] === parts[1])
      return { id, order, sameKind: true, score: Math.abs(Number(other[2]) - Number(parts[2])) };
    return { id, order, sameKind: false, score: -similarity(written, id) };
  });
  scored.sort((a, b) => Number(b.sameKind) - Number(a.sameKind) || a.score - b.score || a.order - b.order);
  return scored.slice(0, count).map(({ id }) => id);
}
