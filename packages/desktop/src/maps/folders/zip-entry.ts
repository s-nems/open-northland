import type { Stats } from 'node:fs';
import { assetSuffix, type MapFileSuffix } from '@open-northland/map-format';
import { MAX_MAP_ZIP_BYTES, type MapZipRefusal, readMapZip } from '@open-northland/map-import/map-zip';
import type { EntryProblem } from '@open-northland/map-import/maps-folder';
import { readBoundedFile } from '../local-input.js';
import type { MapsEntry, ZipEntry } from './cache.js';
import { readMapOf } from './documents.js';
import { contentRevision, sha256 } from './folder.js';
import { mapRecord } from './record.js';

/** What an entry of the maps folder holds: a map, or why it is none. */
export type FoundEntry =
  | { readonly kind: 'map'; readonly entry: MapsEntry }
  | { readonly kind: 'problem'; readonly problem: EntryProblem };

/** How a person is told why a zip is no map's. */
const ZIP_PROBLEMS: { readonly [Refusal in MapZipRefusal]: EntryProblem } = {
  tooLarge: { reason: 'tooLarge', file: null },
  overfull: { reason: 'tooLarge', file: null },
  noMap: { reason: 'notMap' },
  severalMaps: { reason: 'severalMaps' },
  damaged: { reason: 'damaged' },
  locked: { reason: 'damaged' },
  badName: { reason: 'damaged' },
  sameName: { reason: 'damaged' },
};

/** The map a zip's `bytes` hold and its files by suffix, read as hostile input by the map zip reader;
 *  or why they hold none. */
export async function zipMapFiles(
  bytes: Uint8Array,
): Promise<
  | { readonly mapId: string; readonly files: ReadonlyMap<MapFileSuffix, Uint8Array> }
  | { readonly problem: EntryProblem }
> {
  const zip = await readMapZip(bytes);
  if (!zip.ok) return { problem: ZIP_PROBLEMS[zip.refusal] };
  const encoder = new TextEncoder();
  const files = new Map<MapFileSuffix, Uint8Array>();
  for (const [suffix, text] of zip.texts) files.set(suffix, encoder.encode(text));
  for (const [id, asset] of zip.assets)
    files.set(assetSuffix({ id, type: asset.type }) as MapFileSuffix, asset.bytes);
  return { mapId: zip.mapId, files };
}

/** The bytes of the zip at `path`, read within the size of the largest map's zip. */
export const zipBytes = (path: string): Promise<Uint8Array> => readBoundedFile(path, MAX_MAP_ZIP_BYTES);

/**
 * The zip `name` at `path`, as `lstat` saw it (`stat`), read as a map served in place: `cached` while
 * the file keeps its size and time, or its bytes, else read and checked like a folder's map.
 */
export async function readZipEntry(
  path: string,
  name: string,
  stat: Stats,
  cached: ZipEntry | undefined,
): Promise<FoundEntry> {
  if (stat.size > MAX_MAP_ZIP_BYTES) return { kind: 'problem', problem: { reason: 'tooLarge', file: null } };
  if (cached !== undefined && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs)
    return { kind: 'map', entry: cached };
  const bytes = await zipBytes(path);
  const digest = sha256(bytes);
  const moved = { name, size: stat.size, mtimeMs: stat.mtimeMs };
  if (cached !== undefined && cached.sha256 === digest)
    return { kind: 'map', entry: { ...cached, ...moved } };
  const read = await zipMapFiles(bytes);
  if ('problem' in read) return { kind: 'problem', problem: read.problem };
  const map = readMapOf(read.mapId, read.files);
  if (map.kind === 'problem') return map;
  const record = mapRecord(read.mapId, contentRevision(digest), map.facts, {
    suffixes: [...read.files.keys()],
    size: [...read.files.values()].reduce((sum, file) => sum + file.byteLength, 0),
    changedAt: stat.mtimeMs,
  });
  return { kind: 'map', entry: { kind: 'zip', ...moved, record, sha256: digest } };
}
