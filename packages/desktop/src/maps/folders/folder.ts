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
export class ForeignFolder extends Error {}

const META = MAP_DOCUMENT_SUFFIXES.meta;
const TERRAIN = MAP_DOCUMENT_SUFFIXES.terrain;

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
  const metas = names.filter(
    (name) => name.endsWith(META) && MapId.safeParse(name.slice(0, -META.length)).success,
  );
  const [meta, ...others] = metas;
  if (meta === undefined || others.length > 0) throw new ForeignFolder('no single meta document');
  const mapId = meta.slice(0, -META.length);
  const stats = new Map<MapFileSuffix, { size: number; mtimeMs: number }>();
  for (const name of names) {
    const suffix = name.startsWith(`${mapId}.`) ? name.slice(mapId.length) : null;
    if (!isMapFileSuffix(suffix)) continue;
    const entry = await presentEntry(join(folder, name));
    if (entry === null) continue;
    if (!entry.isFile() || entry.size > MAX_INSTALLED_MAP_FILE_BYTES)
      throw new ForeignFolder(`${name} is no regular map file within the size limit`);
    stats.set(suffix, { size: entry.size, mtimeMs: entry.mtimeMs });
  }
  if (stats.size > MAX_STORED_MAP_FILES) throw new ForeignFolder('too many map files');
  return { mapId, stats };
}

/** The facts of `stats`, each file read and hashed again unless `known` holds it at the same size
 *  and time. */
export async function factsOf(
  folder: string,
  mapId: string,
  stats: ReadonlyMap<MapFileSuffix, { size: number; mtimeMs: number }>,
  known: FileFacts | undefined,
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

/** A JSON document of map `mapId` in `folder`, parsed; throws `ForeignFolder` for one that is not. */
async function documentOf(
  folder: string,
  mapId: string,
  suffix: MapFileSuffix,
): Promise<Readonly<Record<string, unknown>>> {
  let parsed: unknown;
  try {
    const bytes = await readBoundedFile(
      join(folder, mapFileName(mapId, suffix)),
      MAX_INSTALLED_MAP_FILE_BYTES,
    );
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch (error) {
    throw new ForeignFolder(`${suffix} does not read: ${String(error)}`);
  }
  if (!isRecord(parsed)) throw new ForeignFolder(`${suffix} is no document`);
  return parsed;
}

/** What a map's meta document says of the map, read without the schema, which a later format's may
 *  not pass: its format, its title in its own language and the map it was copied from. */
export interface MetaFacts {
  readonly mapFormat: number;
  readonly title: string | null;
  readonly copyOf: string | null;
}

export async function metaFactsOf(folder: string, mapId: string): Promise<MetaFacts> {
  const meta = await documentOf(folder, mapId, META);
  const header = isRecord(meta.header) ? meta.header : {};
  const envelope = versionEnvelopeOf(meta);
  if (header.map !== mapId || envelope === null)
    throw new ForeignFolder('the meta document names another map');
  const origin = isRecord(meta.origin) ? meta.origin : {};
  const copyOf = isRecord(origin.copyOf) ? origin.copyOf.map : null;
  return {
    mapFormat: envelope.format,
    title: ownTitleOf(meta),
    copyOf: MapId.safeParse(copyOf).success ? (copyOf as string) : null,
  };
}

/** The size of the map's main terrain in cells, from its terrain document. */
export async function terrainSizeOf(
  folder: string,
  mapId: string,
): Promise<{ readonly width: number; readonly height: number }> {
  const { width, height } = await documentOf(folder, mapId, TERRAIN);
  const positive = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;
  if (!positive(width) || !positive(height)) throw new ForeignFolder('the terrain holds no size');
  return { width, height };
}
