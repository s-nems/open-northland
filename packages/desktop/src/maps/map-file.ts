import { randomBytes } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { FRAGMENT_FILE_EXTENSION, MAX_MAP_ZIP_BYTES } from '@open-northland/map-import/map-zip';

/** How the save dialog for a map's file ended, as the page's bridge reads it. */
export type MapFileSave =
  | { readonly kind: 'saved'; readonly name: string }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed'; readonly message: string };

/** The endings of the files the page may offer: a map's zip, and a saved fragment's. */
export const MAP_FILE_EXTENSIONS = ['.zip', FRAGMENT_FILE_EXTENSION] as const;
/** The longest file name the common file systems take, in UTF-8 bytes; NTFS counts 255 UTF-16 units,
 *  which as many bytes always hold. */
const MAX_FILE_NAME_BYTES = 255;
/** The random part of a staged file's name: short, so the staged name fits wherever the file's does. */
const STAGE_ID_BYTES = 6;
/** A control character of any Unicode block, C0, DEL or C1. */
const CONTROL = /\p{Cc}/u;
/** Characters Windows refuses in a file name, beside the separators every system refuses. */
const NOT_IN_FILE_NAMES = /[<>:"/\\|?*]/;

/** The file name the page offers a map's file under: one plain name with an ending of
 *  {@link MAP_FILE_EXTENSIONS}, no path. */
export function mapFileName(value: unknown): string {
  if (
    typeof value !== 'string' ||
    Buffer.byteLength(value, 'utf8') > MAX_FILE_NAME_BYTES ||
    !MAP_FILE_EXTENSIONS.some((extension) => value.endsWith(extension))
  )
    throw new Error('Invalid map file name');
  if (CONTROL.test(value) || NOT_IN_FILE_NAMES.test(value) || value.startsWith('.'))
    throw new Error('Invalid map file name');
  return value;
}

/** Writes `bytes` to `path` whole or not at all: beside it first, then in its place, so a failed
 *  write never leaves half a file under the author's name. */
export async function writeWhole(path: string, bytes: Uint8Array): Promise<void> {
  const staged = join(dirname(path), `.${randomBytes(STAGE_ID_BYTES).toString('hex')}.part`);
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
