import type { AssetId } from '@open-northland/data';
import {
  ASSET_MAX_BYTES,
  type AssetShare,
  assetOfSuffix,
  assetShareOf,
  EDITOR_DOCUMENT_SUFFIX,
  MAP_DOCUMENT_SUFFIXES,
  MAP_SHARE_BYTES,
  MAX_EDITOR_DOCUMENT_BYTES,
  MAX_MAP_ASSET_BYTES,
  MAX_MAP_ASSETS,
  MAX_MAP_DOCUMENT_BYTES,
  MAX_MAP_FILES,
  MAX_MAP_FILM_BYTES,
  type MapAssetFile,
  type MapFileSuffix,
  type MapId,
} from '@open-northland/map-format';
import { type ZipOptions, type Zippable, zipSync } from 'fflate';
import { type ArchiveEntry, detectArchiveFormat, type KeepEntry, type Unpack } from './archives/entries.js';
import { unpackZip } from './archives/zip.js';
import { ArchiveEntryRefused, MapImportError } from './errors.js';
import { CONTROL_CHARACTER } from './file-name.js';
import { mapFormatFileOf, mapsAmong } from './format-files.js';
import { DEFAULT_IMPORT_LIMITS, type ImportLimits } from './limits.js';
import { TreeBuilder } from './tree.js';

export { detectArchiveFormat };

/** As many of a file's first bytes as tell a zip and a RAR apart from any other file. */
export const ARCHIVE_HEAD_BYTES = 8;

/** The time every entry is stamped with: the zip format's first instant, 1980-01-01 00:00. A zip
 *  writes the local time, so it is made in the zone of the moment it is written, and a map gives the
 *  same bytes on every machine and day. */
const FIRST_YEAR = 1980;
export const noTime = (): Date => new Date(FIRST_YEAR, 0, 1);
/** Documents are JSON text with base64 lanes, which deflate well. */
export const DOCUMENT_LEVEL = 6;
/** Pictures, recordings and films are compressed already: they are stored as they are. */
const ASSET_LEVEL = 0;

/** The entries a map's zip may list: every file a map has (`MAX_MAP_FILES`), and as many again for
 *  what a tool that packs the zip anew adds beside them, a folder entry or a resource fork per file. */
export const MAX_MAP_ZIP_ENTRIES = 2 * MAX_MAP_FILES;
/** What one entry adds to a zip beyond its bytes: its local and central headers with its name in
 *  each, the longest name of a map's file being 157 characters (a 128-character map id and a
 *  sub-map's briefing suffix), with room to spare. */
const ZIP_ENTRY_OVERHEAD_BYTES = 1024;
/** The end-of-central-directory record a zip ends with (APPNOTE 4.3.16), here without a comment. */
const END_RECORD_BYTES = 22;
const END_RECORD_SIGNATURE = 0x06054b50;
const END_RECORD_COMMENT_LENGTH = 20;
/** The most bytes a map's assets hold together: its films and every other file at their caps. */
const MAX_ASSET_BYTES = MAX_MAP_ASSET_BYTES + MAX_MAP_FILM_BYTES;
/** The largest zip of a map: its documents, the editor's document and its assets at their caps, stored
 *  without compression, under the headers of the most entries the zip may list. A larger file is
 *  refused unread. */
export const MAX_MAP_ZIP_BYTES =
  MAX_MAP_DOCUMENT_BYTES +
  MAX_EDITOR_DOCUMENT_BYTES +
  MAX_ASSET_BYTES +
  MAX_MAP_ZIP_ENTRIES * ZIP_ENTRY_OVERHEAD_BYTES +
  END_RECORD_BYTES;

/** What a saved map fragment's file is named with, in place of `.zip`: the zip of the one map that
 *  carries the fragment, which an author keeps and passes on as a single file. */
export const FRAGMENT_FILE_EXTENSION = '.fragment';

/** What the unpacking may hold at once: every document, the editor's and every asset at its cap. */
const MAP_ZIP_LIMITS: ImportLimits = {
  ...DEFAULT_IMPORT_LIMITS,
  archiveBytes: MAX_MAP_ZIP_BYTES,
  unpackedBytes: MAX_MAP_DOCUMENT_BYTES + MAX_EDITOR_DOCUMENT_BYTES + MAX_ASSET_BYTES,
  entryBytes: MAX_MAP_DOCUMENT_BYTES,
  entries: MAX_MAP_ZIP_ENTRIES,
};

/**
 * Map `mapId`'s `files` as the one zip it moves between machines in (MAP-FORMAT.md "Files of a map"): each
 * file at the root, in the order of their names, stamped with one fixed time and nothing else (no
 * comment, no extra field, no attributes), so the same files always give the same bytes and the zip
 * holds only the map.
 */
export function mapZip(
  mapId: string,
  files: ReadonlyMap<MapFileSuffix, Uint8Array>,
): Uint8Array<ArrayBuffer> {
  // Each file goes under the name its store serves it by, without `/maps/`.
  const named = [...files].map(([suffix, bytes]) => [`${mapId}${suffix}`, suffix, bytes] as const);
  named.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const entries: Zippable = {};
  for (const [name, suffix, bytes] of named) {
    const options: ZipOptions = {
      level: assetOfSuffix(suffix) === null ? DOCUMENT_LEVEL : ASSET_LEVEL,
      mtime: noTime(),
    };
    entries[name] = [bytes, options];
  }
  // fflate writes the zip into an array of its own, never a shared buffer.
  return zipSync(entries) as Uint8Array<ArrayBuffer>;
}

/** The map format's files of a picked folder, by path, as a zip for {@link readMapZip}: stored without
 *  compression, as it lives only until it is read. */
export function pickedFolderZip(files: ReadonlyMap<string, Uint8Array>): Uint8Array<ArrayBuffer> {
  const entries: Zippable = {};
  for (const [path, bytes] of files) entries[path] = [bytes, { level: 0, mtime: noTime() }];
  return zipSync(entries) as Uint8Array<ArrayBuffer>;
}

/**
 * Why a file is not read as a map's zip, nothing of it kept:
 * - `tooLarge`: larger than the zip of the largest map, refused before it is read;
 * - `noMap`: no zip, or a zip with no map's meta document (`mapsAmong`): no map the editor saved;
 * - `damaged`: cut short, with bytes after its end, or headers and bodies that do not agree;
 * - `locked`: an entry of the map encrypted, or packed by a method the game does not read;
 * - `overfull`: more entries, or a file or files larger, than a map holds;
 * - `badName`: an entry named with a control character, from the root or a drive, or with a step out
 *   of the archive, or a link in place of a file of the map;
 * - `sameName`: two entries that name one file once case and Unicode forms are folded;
 * - `severalMaps`: the meta documents of more than one map.
 */
export type MapZipRefusal =
  'tooLarge' | 'noMap' | 'damaged' | 'locked' | 'overfull' | 'badName' | 'sameName' | 'severalMaps';

/** The files of the one map a zip holds, by the suffixes their names give after the map id, before
 *  any of them is trusted; or why the zip is not read. */
export type MapZipRead =
  | {
      readonly ok: true;
      readonly mapId: MapId;
      /** The documents, decoded as UTF-8. */
      readonly texts: ReadonlyMap<MapFileSuffix, string>;
      /** The asset files by asset id, typed by their names. */
      readonly assets: ReadonlyMap<AssetId, MapAssetFile>;
    }
  | { readonly ok: false; readonly refusal: MapZipRefusal };

/** A refusal raised while the zip is listed, which the zip reader passes on as its own. */
class MapZipRefused extends MapImportError {
  constructor(readonly refusal: MapZipRefusal) {
    super('unsupported-archive', `map zip: ${refusal}`);
  }
}
const refuse = (refusal: MapZipRefusal): never => {
  throw new MapZipRefused(refusal);
};

/** Whether `name` names a path no zip of ours holds: a control character, a path from the root or a
 *  drive, or a step out of the archive. */
export function unsafeName(name: string): boolean {
  if (CONTROL_CHARACTER.test(name)) return true;
  const parts = name.replace(/\\/g, '/').split('/');
  return parts[0] === '' || parts.some((part) => part === '..' || part.includes(':'));
}

/**
 * The map a zip of {@link mapZip} holds, read from `bytes` as hostile input: everything is bounded
 * before it is allocated, entry by entry by what the listing declares and while inflating by what an
 * entry really holds, against the format's caps on a map's documents and assets. Entries that name no
 * file of a map (folders, notes, what an archiver adds) are listed and never inflated. Never throws;
 * the documents are left to the format's validator.
 */
export async function readMapZip(bytes: Uint8Array): Promise<MapZipRead> {
  const outer = outerRefusal(bytes);
  return outer === null ? readMapEntries(bytes, unpackZip) : { ok: false, refusal: outer };
}

/** {@link readMapZip} past the zip's own frame: the map among the entries `unpack` lists of `bytes`, an
 *  archive no larger than `MAX_MAP_ZIP_BYTES`. */
export async function readMapEntries(bytes: Uint8Array, unpack: Unpack): Promise<MapZipRead> {
  const refused = (refusal: MapZipRefusal): MapZipRead => ({ ok: false, refusal });
  const folded = new Set<string>();
  let documentBytes = 0;
  const heldBytes: Record<AssetShare, number> = { films: 0, files: 0 };
  let assets = 0;
  const keep: KeepEntry = (name, size = 0) => {
    if (unsafeName(name)) refuse('badName');
    const fold = name.normalize('NFKC').toLowerCase();
    if (folded.has(fold)) refuse('sameName');
    folded.add(fold);
    const file = mapFormatFileOf(name);
    if (file === null) return false;
    // The editor's document never refuses a map: one past its cap is left in the zip unread.
    if (file.suffix === EDITOR_DOCUMENT_SUFFIX) return size <= MAX_EDITOR_DOCUMENT_BYTES;
    const asset = assetOfSuffix(file.suffix);
    if (asset === null) {
      documentBytes += size;
      if (documentBytes > MAX_MAP_DOCUMENT_BYTES) refuse('overfull');
      return true;
    }
    assets += 1;
    const share = assetShareOf(asset.type);
    heldBytes[share] += size;
    if (
      size > ASSET_MAX_BYTES[asset.type] ||
      heldBytes[share] > MAP_SHARE_BYTES[share] ||
      assets > MAX_MAP_ASSETS
    )
      refuse('overfull');
    return true;
  };
  let entries: ArchiveEntry[];
  try {
    entries = await unpack(bytes, new TreeBuilder(MAP_ZIP_LIMITS, 'map archive'), keep);
  } catch (error) {
    return refused(refusalOf(error));
  }
  const placed = entries.flatMap((entry) => {
    const file = mapFormatFileOf(entry.path);
    return file === null ? [] : [{ ...file, bytes: entry.bytes }];
  });
  const [map, ...others] = mapsAmong(placed);
  if (map === undefined) return refused('noMap');
  if (others.length > 0) return refused('severalMaps');
  const { mapId, folder } = map;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const texts = new Map<MapFileSuffix, string>();
  const files = new Map<AssetId, MapAssetFile>();
  for (const { suffix, bytes: body } of placed.filter(
    (file) => file.mapId === mapId && file.folder === folder,
  )) {
    const asset = assetOfSuffix(suffix);
    if (asset !== null) files.set(asset.id, { type: asset.type, bytes: body });
    else {
      try {
        texts.set(suffix, decoder.decode(body));
      } catch {
        return refused('damaged');
      }
    }
  }
  return { ok: true, mapId, texts, assets: files };
}

/** Why `bytes` are no map's zip before a header of it is read: too large, no zip, or a zip that does
 *  not end with its end record; null otherwise. */
function outerRefusal(bytes: Uint8Array): MapZipRefusal | null {
  if (bytes.length > MAX_MAP_ZIP_BYTES) return 'tooLarge';
  if (detectArchiveFormat(bytes) !== 'zip') return 'noMap';
  // The editor writes no comment, so the end record closes the file.
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - END_RECORD_BYTES;
  return end < 0 ||
    view.getUint32(end, true) !== END_RECORD_SIGNATURE ||
    view.getUint16(end + END_RECORD_COMMENT_LENGTH, true) !== 0
    ? 'damaged'
    : null;
}

/**
 * The meta document of the one map a zip of {@link mapZip} holds, and that map's id, read as
 * {@link readMapZip} reads the zip but inflating that document alone; null for a zip it refuses
 * outright, or one without exactly one map's meta document (`mapsAmong`) that is UTF-8 within its cap.
 */
export async function readMapZipMeta(
  bytes: Uint8Array,
): Promise<{ readonly mapId: MapId; readonly text: string } | null> {
  if (outerRefusal(bytes) !== null) return null;
  const keep: KeepEntry = (name, size = 0) =>
    !unsafeName(name) &&
    mapFormatFileOf(name)?.suffix === MAP_DOCUMENT_SUFFIXES.meta &&
    size <= MAX_MAP_DOCUMENT_BYTES;
  let entries: ArchiveEntry[];
  try {
    entries = await unpackZip(bytes, new TreeBuilder(MAP_ZIP_LIMITS, 'map zip'), keep);
  } catch {
    return null;
  }
  const metas = entries.flatMap((entry) => {
    const file = mapFormatFileOf(entry.path);
    return file === null ? [] : [{ ...file, bytes: entry.bytes }];
  });
  const [meta, ...others] = mapsAmong(metas);
  if (meta === undefined || others.length > 0) return null;
  try {
    return { mapId: meta.mapId, text: new TextDecoder('utf-8', { fatal: true }).decode(meta.bytes) };
  } catch {
    return null;
  }
}

/** What the archive reader's failure says about the file. */
function refusalOf(error: unknown): MapZipRefusal {
  if (error instanceof MapZipRefused) return error.refusal;
  if (error instanceof ArchiveEntryRefused) return error.problem === 'link' ? 'badName' : 'locked';
  if (error instanceof MapImportError && error.kind === 'too-large') return 'overfull';
  return 'damaged';
}
