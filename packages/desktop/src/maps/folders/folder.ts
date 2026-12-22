import { createHash } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
  isMapFileSuffix,
  MAP_DOCUMENT_SUFFIXES,
  MAX_STORED_MAP_FILES,
  type MapFileSuffix,
  MapId,
  versionEnvelopeOf,
} from '@open-northland/map-format';
import { ownTitleOf } from '@open-northland/map-import/map-versions';
import type { EntryProblem } from '@open-northland/map-import/maps-folder';
import { presentEntry } from '../disk.js';
import { MAX_INSTALLED_MAP_FILE_BYTES } from '../installed.js';
import { readBoundedFile } from '../local-input.js';

/** What the store knows of one file of a map's folder: as `lstat` saw it, and the SHA-256 of its bytes. */
export interface FileFact {
  readonly size: number;
  readonly mtimeMs: number;
  readonly sha256: string;
}

export type FileFacts = ReadonlyMap<MapFileSuffix, FileFact>;

/** A folder that holds no map the store reads, and why; it is left as it lies. */
export class ForeignFolder extends Error {
  constructor(readonly problem: EntryProblem) {
    super(`Not a map folder: ${problem.reason}`);
  }
}

const META = MAP_DOCUMENT_SUFFIXES.meta;

/** The file name map `mapId` keeps a file of `suffix` under, inside its folder as inside its zip. */
export const mapFileName = (mapId: string, suffix: MapFileSuffix): string => `${mapId}${suffix}`;

export const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** The digest of a map's files by their names and bytes, which names its content. */
export function folderDigest(files: FileFacts): string {
  const lines = [...files]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([suffix, fact]) => `${suffix}\0${fact.sha256}\n`);
  return createHash('sha256').update(lines.join('')).digest('hex');
}

/** A store revision named by `digest`, in the UUID form every record's revision takes. */
export function contentRevision(digest: string): string {
  const parts = [digest.slice(0, 8), digest.slice(8, 12), digest.slice(12, 16), digest.slice(16, 20)];
  return [...parts, digest.slice(20, 32)].join('-');
}

/** The map ids whose meta document `<mapId>.meta.json` is among `names`. */
const metaIdsIn = (names: readonly string[]): string[] =>
  names.flatMap((name) => {
    const mapId = name.endsWith(META) ? name.slice(0, -META.length) : '';
    return MapId.safeParse(mapId).success ? [mapId] : [];
  });

/** The map whose one meta document, a regular file, `folder` holds; null for a folder with none or
 *  several. */
export async function soleMapId(folder: string): Promise<string | null> {
  const [mapId, ...others] = metaIdsIn(await readdir(folder));
  if (mapId === undefined || others.length > 0) return null;
  return (await presentEntry(join(folder, mapFileName(mapId, META))))?.isFile() === true ? mapId : null;
}

/**
 * The map `folder` holds, by its one meta document `<mapId>.meta.json`, and the files of that map as
 * `lstat` sees them: every regular file named `<mapId>` and a map file suffix. Anything else in the
 * folder, `Versions/` among it, is no file of the map. Throws `ForeignFolder` for a folder without
 * one such meta document or with a map file that is a link, too large, or one too many.
 */
export async function mapFilesIn(folder: string): Promise<{
  readonly mapId: string;
  readonly stats: ReadonlyMap<MapFileSuffix, { size: number; mtimeMs: number }>;
}> {
  const names = await readdir(folder);
  const [mapId, ...others] = metaIdsIn(names);
  if (mapId === undefined) throw new ForeignFolder({ reason: 'notMap' });
  if (others.length > 0) throw new ForeignFolder({ reason: 'severalMaps' });
  const stats = new Map<MapFileSuffix, { size: number; mtimeMs: number }>();
  for (const name of names) {
    const suffix = name.startsWith(`${mapId}.`) ? name.slice(mapId.length) : null;
    if (!isMapFileSuffix(suffix)) continue;
    const entry = await presentEntry(join(folder, name));
    if (entry === null) continue;
    if (entry.isSymbolicLink()) throw new ForeignFolder({ reason: 'link', file: name });
    if (!entry.isFile()) throw new ForeignFolder({ reason: 'notMap' });
    if (entry.size > MAX_INSTALLED_MAP_FILE_BYTES)
      throw new ForeignFolder({ reason: 'tooLarge', file: name });
    stats.set(suffix, { size: entry.size, mtimeMs: entry.mtimeMs });
  }
  if (stats.size > MAX_STORED_MAP_FILES) throw new ForeignFolder({ reason: 'tooLarge', file: null });
  return { mapId, stats };
}

/** The facts of `stats`, each file read and hashed again unless `known` holds it at the same size
 *  and time; `read` collects the bytes of the files read. */
export async function factsOf(
  folder: string,
  mapId: string,
  stats: ReadonlyMap<MapFileSuffix, { size: number; mtimeMs: number }>,
  known: FileFacts | undefined,
  read?: Map<MapFileSuffix, Uint8Array>,
): Promise<FileFacts> {
  const facts = new Map<MapFileSuffix, FileFact>();
  for (const [suffix, stat] of stats) {
    const held = known?.get(suffix);
    if (held !== undefined && held.size === stat.size && held.mtimeMs === stat.mtimeMs) {
      facts.set(suffix, held);
      continue;
    }
    const bytes = await readBoundedFile(
      join(folder, mapFileName(mapId, suffix)),
      MAX_INSTALLED_MAP_FILE_BYTES,
    );
    read?.set(suffix, bytes);
    facts.set(suffix, { ...stat, sha256: sha256(bytes) });
  }
  return facts;
}

/** Whether `a` and `b` name the same files at the same sizes and times. */
export function sameStats(
  a: ReadonlyMap<MapFileSuffix, { size: number; mtimeMs: number }>,
  b: ReadonlyMap<MapFileSuffix, { size: number; mtimeMs: number }>,
): boolean {
  if (a.size !== b.size) return false;
  for (const [suffix, stat] of a) {
    const other = b.get(suffix);
    if (other === undefined || other.size !== stat.size || other.mtimeMs !== stat.mtimeMs) return false;
  }
  return true;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** What a map's meta document in `folder` says without the schema: its title in its own language,
 *  which names the folder, and its `identity.revision`, 0 without one. Throws `ForeignFolder` for a
 *  meta document that does not read or names another map. */
export async function metaFactsOf(
  folder: string,
  mapId: string,
): Promise<{ readonly title: string | null; readonly revision: number }> {
  const file = mapFileName(mapId, META);
  let meta: unknown;
  try {
    const bytes = await readBoundedFile(join(folder, file), MAX_INSTALLED_MAP_FILE_BYTES);
    meta = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new ForeignFolder({ reason: 'document', file, path: '' });
  }
  const header = isRecord(meta) && isRecord(meta.header) ? meta.header : {};
  if (!isRecord(meta) || header.map !== mapId || versionEnvelopeOf(meta) === null)
    throw new ForeignFolder({ reason: 'document', file, path: 'header' });
  const identity = isRecord(meta.identity) ? meta.identity : {};
  const revision = Number.isSafeInteger(identity.revision) ? Number(identity.revision) : 0;
  return { title: ownTitleOf(meta), revision };
}

/** The bytes of map `mapId`'s files `suffixes` in `folder`, each read within the file limit. */
export async function filesOf(
  folder: string,
  mapId: string,
  suffixes: Iterable<MapFileSuffix>,
): Promise<Map<MapFileSuffix, Uint8Array>> {
  const files = new Map<MapFileSuffix, Uint8Array>();
  for (const suffix of suffixes)
    files.set(
      suffix,
      await readBoundedFile(join(folder, mapFileName(mapId, suffix)), MAX_INSTALLED_MAP_FILE_BYTES),
    );
  return files;
}
