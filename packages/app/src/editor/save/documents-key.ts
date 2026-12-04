import { type StoredMap, storedTexts } from '@open-northland/editor/io';

/** The SHA-256 of every document `stored` holds, the editor's included, by the suffix each is stored
 *  under: two maps of one key hold the same documents. */
export async function documentsKey(stored: StoredMap): Promise<string> {
  const texts = [...storedTexts(stored)].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(texts)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
