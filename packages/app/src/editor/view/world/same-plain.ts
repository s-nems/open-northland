/** Whether `a` and `b`, structured-cloneable data, hold the same values: plain objects key by key, an
 *  absent key apart from one holding undefined, arrays and typed arrays item by item, maps and sets
 *  entry by entry, anything else by `Object.is`. */
export function samePlain(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (Array.isArray(a)) {
    const other = b as readonly unknown[];
    return a.length === other.length && a.every((item, at) => samePlain(item, other[at]));
  }
  if (ArrayBuffer.isView(a)) return sameBytes(a, b as ArrayBufferView);
  if (a instanceof Map) {
    const other = b as Map<unknown, unknown>;
    if (a.size !== other.size) return false;
    for (const [key, value] of a) if (!other.has(key) || !samePlain(value, other.get(key))) return false;
    return true;
  }
  if (a instanceof Set) {
    const other = b as Set<unknown>;
    if (a.size !== other.size) return false;
    for (const item of a) if (!other.has(item)) return false;
    return true;
  }
  const left = Object.keys(a);
  const record = b as Record<string, unknown>;
  if (left.length !== Object.keys(record).length) return false;
  return left.every(
    (key) => Object.hasOwn(record, key) && samePlain((a as Record<string, unknown>)[key], record[key]),
  );
}

/** Bytes compared a word at a time, where both views start on a word. */
const WORD_BYTES = 4;

/** Whether two views hold the same bytes. */
export function sameBytes(a: ArrayBufferView, b: ArrayBufferView): boolean {
  if (a.byteLength !== b.byteLength) return false;
  const words =
    a.byteOffset % WORD_BYTES === 0 && b.byteOffset % WORD_BYTES === 0
      ? Math.floor(a.byteLength / WORD_BYTES)
      : 0;
  if (words > 0) {
    const left = new Uint32Array(a.buffer, a.byteOffset, words);
    const right = new Uint32Array(b.buffer, b.byteOffset, words);
    for (let at = 0; at < words; at++) if (left[at] !== right[at]) return false;
  }
  const left = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  const right = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  for (let at = words * WORD_BYTES; at < left.length; at++) if (left[at] !== right[at]) return false;
  return true;
}
