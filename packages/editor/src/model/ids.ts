/** The largest `n` an id `<prefix><n>` may carry: nine digits (MAP-FORMAT.md "Identifiers"). */
const LARGEST_ID_NUMBER = 999_999_999;

/** The id an editor gives a new thing of `prefix`: the largest `n` among `taken`, plus one; `1` when
 *  none is taken; null once `taken` holds the largest `n` an id may carry. */
export function freeId<const Prefix extends string>(
  prefix: Prefix,
  taken: Iterable<string>,
): `${Prefix}${number}` | null {
  return freeIds(prefix, taken, 1)?.[0] ?? null;
}

/** The ids an editor gives `count` new things of `prefix` at once, as {@link freeId} gives each in turn;
 *  null where they would pass the largest `n` an id may carry. Its cost is a pass over `taken`. */
export function freeIds<const Prefix extends string>(
  prefix: Prefix,
  taken: Iterable<string>,
  count: number,
): `${Prefix}${number}`[] | null {
  let largest = 0;
  for (const id of taken) largest = Math.max(largest, Number(id.slice(prefix.length)));
  if (largest + count > LARGEST_ID_NUMBER) return null;
  return Array.from({ length: count }, (_, at): `${Prefix}${number}` => `${prefix}${largest + at + 1}`);
}

/** Why the editor made nothing new: the ids of its kind ran out, as a hostile map can make them. */
export type IdRefusal = 'noFreeId';

/** The name an editor proposes for a new thing beside `rows`: `label(n)` for the first `n` from the count
 *  of `rows` plus one that no row is named, so a proposal is never a taken name. */
export function freeLabel(
  rows: readonly { readonly label?: string | undefined }[],
  label: (n: number) => string,
): string {
  const taken = new Set(rows.map((row) => row.label));
  let n = rows.length + 1;
  while (taken.has(label(n))) n += 1;
  return label(n);
}
