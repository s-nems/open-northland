/** Bytes of heap a document's objects hold per character of their JSON text: 1.6 measured over the
 *  rules of a script of the largest content script's size, 2.0 over the small test script (V8). */
export const HEAP_BYTES_PER_TEXT_CHAR = 2;

/** The characters of `value`'s JSON text, 0 for a value JSON leaves out. */
export const textChars = (value: unknown): number => JSON.stringify(value)?.length ?? 0;
