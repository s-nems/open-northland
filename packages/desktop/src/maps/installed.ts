import {
  isMapFileSuffix,
  MAX_MAP_DOCUMENT_BYTES,
  type MapFileSuffix,
  type MapPart,
} from '@open-northland/map-format';

export const INSTALLED_MAP_GENERATION = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const MAX_INSTALLED_MAP_RECORD_BYTES = 1024 * 1024;

/** A map id names a file on every peer, so it is one plain ASCII token (the app's `isMapId`). */
const INSTALLED_MAP_ID = /^[a-z0-9_-]{1,128}$/i;

/** The format's cap on one map document; a picture is far smaller. */
export const MAX_INSTALLED_MAP_FILE_BYTES = MAX_MAP_DOCUMENT_BYTES;

export interface InstalledMapFileWrite {
  readonly mapId: string;
  readonly suffix: MapFileSuffix;
  readonly bytes: Uint8Array;
}

export function parseInstalledMapId(value: unknown): string {
  if (typeof value !== 'string' || !INSTALLED_MAP_ID.test(value)) throw new Error('Invalid map id');
  return value;
}

export function parseInstalledMapSuffix(value: unknown): MapFileSuffix {
  if (!isMapFileSuffix(value)) throw new Error('Invalid map file suffix');
  return value;
}

/** The part of a map the renderer asks to read; a read that names none takes the whole map. */
export function parseMapPart(value: unknown): MapPart {
  if (value === undefined) return 'whole';
  if (value !== 'whole' && value !== 'documents') throw new Error('Invalid map part');
  return value;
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
