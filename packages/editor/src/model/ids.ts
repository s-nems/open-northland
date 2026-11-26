/** The largest `n` an id `<prefix><n>` may carry: nine digits (FORMAT.md "Identifiers"). */
const LARGEST_ID_NUMBER = 999_999_999;

/** The id an editor gives a new thing of `prefix`: the largest `n` among `taken`, plus one; `1` when
 *  none is taken; null once `taken` holds the largest `n` an id may carry. */
export function freeId<const Prefix extends string>(
  prefix: Prefix,
  taken: Iterable<string>,
): `${Prefix}${number}` | null {
  let largest = 0;
  for (const id of taken) largest = Math.max(largest, Number(id.slice(prefix.length)));
  return largest >= LARGEST_ID_NUMBER ? null : `${prefix}${largest + 1}`;
}

/** As {@link freeId}, for a caller whose ids cannot run out; throws once they have. */
export function nextId<const Prefix extends string>(
  prefix: Prefix,
  taken: Iterable<string>,
): `${Prefix}${number}` {
  const id = freeId(prefix, taken);
  if (id === null) throw new RangeError(`no ${prefix} id is left`);
  return id;
}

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
