import { jsonFingerprint } from '@open-northland/data';

/** Hex digits of an etag. An agent design value: short to read, long enough that two versions of one
 *  thing never share one in practice. */
export const ETAG_LENGTH = 12;

const etags = new WeakMap<object, string>();

/** The etag of a stored document object, such as a rule or a place: equal content gives an equal etag,
 *  and an edit replaces the object, so one fingerprint per object suffices. */
export function etagOf(stored: object): string {
  const known = etags.get(stored);
  if (known !== undefined) return known;
  const etag = jsonFingerprint(stored).slice(0, ETAG_LENGTH);
  etags.set(stored, etag);
  return etag;
}
