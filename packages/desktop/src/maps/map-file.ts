import { randomUUID } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { MAX_MAP_ZIP_BYTES } from '@open-northland/map-import/map-zip';

/** How the save dialog for a map's file ended, as the page's bridge reads it. */
export type MapFileSave =
  | { readonly kind: 'saved'; readonly name: string }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed'; readonly message: string };

const ZIP_EXTENSION = '.zip';
/** The longest file name the common file systems take, in UTF-16 units. */
const MAX_FILE_NAME_CHARS = 255;
const CONTROL_BELOW = 0x20;
const DELETE = 0x7f;
/** Characters Windows refuses in a file name, beside the separators every system refuses. */
const NOT_IN_FILE_NAMES = /[<>:"/\\|?*]/;

/** The file name the page offers a map's file under: one plain name of a zip, no path. */
export function mapFileName(value: unknown): string {
  if (typeof value !== 'string' || value.length > MAX_FILE_NAME_CHARS || !value.endsWith(ZIP_EXTENSION))
    throw new Error('Invalid map file name');
  for (let at = 0; at < value.length; at++) {
    const code = value.charCodeAt(at);
    if (code < CONTROL_BELOW || code === DELETE) throw new Error('Invalid map file name');
  }
  if (NOT_IN_FILE_NAMES.test(value) || value.startsWith('.')) throw new Error('Invalid map file name');
  return value;
}

/** Writes `bytes` to `path` whole or not at all: beside it first, then in its place, so a failed
 *  write never leaves half a file under the author's name. */
async function writeWhole(path: string, bytes: Uint8Array): Promise<void> {
  const staged = `${path}.${randomUUID()}.part`;
  try {
    await writeFile(staged, bytes, { flag: 'wx' });
    await rename(staged, path);
  } catch (error) {
    await rm(staged, { force: true });
    throw error;
  }
}

/**
 * The shell's way to save a map's file: `show` asks the author where, offering the page's name, and
 * answers the chosen path or nothing; only that path is written, never one the page names. The name
 * and the bytes are checked before the dialog opens: a zip no larger than a map's zip may be.
 */
export function createMapFileSaver(
  show: (name: string) => Promise<string | undefined>,
  write: (path: string, bytes: Uint8Array) => Promise<void> = writeWhole,
): (name: unknown, bytes: unknown) => Promise<MapFileSave> {
  return async (name, bytes) => {
    const offered = mapFileName(name);
    if (!(bytes instanceof Uint8Array) || bytes.length > MAX_MAP_ZIP_BYTES)
      throw new Error('Invalid map file');
    const path = await show(offered);
    if (path === undefined) return { kind: 'cancelled' };
    try {
      await write(path, bytes);
      return { kind: 'saved', name: basename(path) };
    } catch (error) {
      return { kind: 'failed', message: error instanceof Error ? error.message : String(error) };
    }
  };
}
