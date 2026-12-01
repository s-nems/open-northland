import {
  documentOfSuffix,
  MAP_DOCUMENT_SUFFIXES,
  type MapFileSuffix,
  SUB_MAP_DOCUMENTS,
  subMapDocumentSuffix,
} from '../files.js';
import { MAP_DOCUMENTS } from '../header.js';
import { SubMapId } from '../ids.js';
import { MAP_FORMAT_VERSION, versionEnvelope } from '../version.js';
import { FORMAT_STEPS, type FormatStep, liftedMap } from './steps.js';

/** A stored map's documents lifted from the older format `from`: the text of every document the map
 *  holds in the current format, by the suffix it is served under. */
export interface LiftedTexts {
  readonly from: number;
  readonly texts: ReadonlyMap<MapFileSuffix, string>;
}

/** The format a stored map's meta document names, by its version envelope; null when it names none. */
export function storedMapFormat(metaText: string | undefined): number | null {
  return metaText === undefined ? null : (versionEnvelope(metaText)?.format ?? null);
}

/**
 * The documents a store serves of a map it holds in an older format: `texts`, its stored documents
 * by suffix, lifted by `steps`. Null for a map to serve as stored: one in the current format, and one
 * the validator refuses by its version (newer, of mixed formats, or one no step lifts), which it then
 * names. A stored text that is no JSON is served as it is, for the validator to name.
 */
export function liftedStoredMap(
  texts: ReadonlyMap<MapFileSuffix, string>,
  steps: readonly FormatStep[] = FORMAT_STEPS,
): LiftedTexts | null {
  const format = storedMapFormat(texts.get(MAP_DOCUMENT_SUFFIXES.meta));
  if (format === null || format >= MAP_FORMAT_VERSION) return null;
  const main: Record<string, unknown> = {};
  const subMaps = new Map<string, Record<string, unknown>>();
  const unparsed = new Map<MapFileSuffix, string>();
  for (const [suffix, text] of texts) {
    const place = documentOfSuffix(suffix);
    if (place === null) continue;
    let value: unknown;
    try {
      value = JSON.parse(text);
    } catch {
      unparsed.set(suffix, text);
      continue;
    }
    if (place.subMap === null) main[place.document] = value;
    else subMaps.set(place.subMap, { ...subMaps.get(place.subMap), [place.document]: value });
  }
  const lifted = liftedMap({ main, subMaps }, steps);
  if (lifted.kind !== 'lifted') return null;
  const served = new Map<MapFileSuffix, string>(unparsed);
  for (const kind of MAP_DOCUMENTS) {
    const value = lifted.map.main[kind];
    if (value !== undefined) served.set(MAP_DOCUMENT_SUFFIXES[kind], JSON.stringify(value));
  }
  for (const [id, scope] of lifted.map.subMaps) {
    const subMap = SubMapId.safeParse(id);
    if (!subMap.success) continue;
    for (const kind of SUB_MAP_DOCUMENTS) {
      const value = scope[kind];
      if (value !== undefined) served.set(subMapDocumentSuffix(subMap.data, kind), JSON.stringify(value));
    }
  }
  return { from: lifted.from, texts: served };
}
