import {
  assetOfSuffix,
  MAP_DOCUMENT_SUFFIXES,
  type MapDocumentSuffix,
} from '@open-northland/data/map-format';

export const INSTALLED_MAP_GENERATION = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const MAX_INSTALLED_MAP_RECORD_BYTES = 1024 * 1024;

/** A map id names a file on every peer, so it is one plain ASCII token (the app's `isMapId`). */
const INSTALLED_MAP_ID = /^[a-z0-9_-]{1,128}$/i;

/** A document's suffix, or a picture's or recording's named by its asset id. */
export type InstalledMapSuffix = MapDocumentSuffix | `.asset-${string}`;
const DOCUMENT_SUFFIXES: readonly MapDocumentSuffix[] = Object.values(MAP_DOCUMENT_SUFFIXES);

/** The app's own cap on one map document; a picture is far smaller. */
export const MAX_INSTALLED_MAP_FILE_BYTES = 64 * 1024 * 1024;

export interface InstalledMapFileWrite {
  readonly mapId: string;
  readonly suffix: InstalledMapSuffix;
  readonly bytes: Uint8Array;
}

export function parseInstalledMapId(value: unknown): string {
  if (typeof value !== 'string' || !INSTALLED_MAP_ID.test(value)) throw new Error('Invalid map id');
  return value;
}

export function parseInstalledMapSuffix(value: unknown): InstalledMapSuffix {
  if (typeof value === 'string' && assetOfSuffix(value) !== null) return value as `.asset-${string}`;
  const suffix = DOCUMENT_SUFFIXES.find((candidate) => candidate === value);
  if (suffix === undefined) throw new Error('Invalid map file suffix');
  return suffix;
}

/** The renderer's write request, checked before anything touches the disk. */
export function parseInstalledMapFileWrite(
  mapId: unknown,
  suffix: unknown,
  bytes: unknown,
): InstalledMapFileWrite {
  const id = parseInstalledMapId(mapId);
  const known = parseInstalledMapSuffix(suffix);
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) throw new Error('Invalid map file bytes');
  if (bytes.byteLength > MAX_INSTALLED_MAP_FILE_BYTES) throw new Error('Map file exceeds the size limit');
  return { mapId: id, suffix: known, bytes };
}
