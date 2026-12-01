import {
  documentOfSuffix,
  keptCopyFormat,
  keptCopySuffix,
  type MapFileSuffix,
} from '@open-northland/data/map-format';
import { mapZip } from '@open-northland/map-import/map-zip';
import type { InstallableMap, InstalledMapRecord } from './installed.js';

type Files = ReadonlyMap<MapFileSuffix, Uint8Array>;

/**
 * `record` and `files` as an update stores them over the map `current` records: with the copies the
 * store already keeps of the map's older documents, whatever `record` lists, and, for the write that
 * takes the map into a newer format, with the documents as `storedFiles` holds them as one more, a
 * zip of them. Such a write holds every document, or it throws: no map is stored in two formats.
 */
export async function withKeptCopies(
  record: InstalledMapRecord,
  files: Files,
  current: InstalledMapRecord,
  storedFiles: () => Promise<Files>,
): Promise<InstallableMap> {
  const copies = current.suffixes.filter(
    (suffix) => keptCopyFormat(suffix) !== null && !record.suffixes.includes(suffix),
  );
  const carried = { record: { ...record, suffixes: [...record.suffixes, ...copies] }, files };
  if (current.mapFormat >= record.mapFormat) return carried;
  const isDocument = (suffix: MapFileSuffix): boolean => documentOfSuffix(suffix) !== null;
  if (record.suffixes.some((suffix) => isDocument(suffix) && !files.has(suffix)))
    throw new Error('A write into a newer map format holds every document');
  const copy = keptCopySuffix(current.mapFormat);
  if (current.suffixes.includes(copy)) return carried;
  const documents = new Map([...(await storedFiles())].filter(([suffix]) => isDocument(suffix)));
  return {
    record: { ...record, suffixes: [...record.suffixes, ...copies, copy] },
    files: new Map([...files, [copy, mapZip(record.mapId, documents)]]),
  };
}
