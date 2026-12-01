import {
  documentOfSuffix,
  type FormatStep,
  liftedStoredMap,
  type MapFileSuffix,
} from '@open-northland/data/map-format';

/**
 * The files a store serves of a map: those of `stored` its record lists (`listed`), and for a map
 * stored in an older format every document as `steps` lift it, in place of the stored documents.
 * This is where a stored map is read, so no loader meets an older format. A map nothing lifts is
 * served as stored, for the validator to name, and its files stay as they are for an export.
 */
export function servedMapFiles(
  stored: ReadonlyMap<MapFileSuffix, Uint8Array>,
  listed: readonly MapFileSuffix[],
  steps?: readonly FormatStep[],
): ReadonlyMap<MapFileSuffix, Uint8Array> {
  const served = new Map([...stored].filter(([suffix]) => listed.includes(suffix)));
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const texts = new Map<MapFileSuffix, string>();
  for (const [suffix, bytes] of served) {
    if (documentOfSuffix(suffix) === null) continue;
    try {
      texts.set(suffix, decoder.decode(bytes));
    } catch {
      // Bytes that are no text are served as stored.
    }
  }
  const lifted = liftedStoredMap(texts, steps);
  if (lifted === null) return served;
  const encoder = new TextEncoder();
  for (const suffix of texts.keys()) served.delete(suffix);
  for (const [suffix, text] of lifted.texts) served.set(suffix, encoder.encode(text));
  return served;
}
