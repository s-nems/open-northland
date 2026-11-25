/** The largest `n` an id `<prefix><n>` may carry: nine digits (FORMAT.md "Identifiers"). */
const LARGEST_ID_NUMBER = 999_999_999;

/** The id an editor gives a new thing of `prefix`: the largest `n` among `taken`, plus one; `1` when
 *  none is taken. */
export function nextId<const Prefix extends string>(
  prefix: Prefix,
  taken: Iterable<string>,
): `${Prefix}${number}` {
  let largest = 0;
  for (const id of taken) largest = Math.max(largest, Number(id.slice(prefix.length)));
  if (largest >= LARGEST_ID_NUMBER) throw new RangeError(`no ${prefix} id is left after ${prefix}${largest}`);
  return `${prefix}${largest + 1}`;
}
