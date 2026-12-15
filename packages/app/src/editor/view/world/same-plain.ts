/** Whether `a` and `b`, structured-cloneable data, hold the same values: plain objects key by key, an
 *  absent key apart from one holding undefined, arrays and typed arrays item by item, maps and sets
 *  entry by entry, anything else by `Object.is`. */
export function samePlain(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (Array.isArray(a)) {
    const other = b as readonly unknown[];
    if (a.length !== other.length) return false;
    for (let at = 0; at < a.length; at++) if (!samePlain(a[at], other[at])) return false;
    return true;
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
  return sameRecords(a as Record<string, unknown>, b as Record<string, unknown>);
}

/** Two plain objects key by key, walked without listing their keys: an editor world compares thousands
 *  of records per request. */
function sameRecords(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  let keys = 0;
  for (const key in a) {
    if (!Object.hasOwn(a, key)) continue;
    if (!Object.hasOwn(b, key) || !samePlain(a[key], b[key])) return false;
    keys++;
  }
  for (const key in b) if (Object.hasOwn(b, key)) keys--;
  return keys === 0;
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
