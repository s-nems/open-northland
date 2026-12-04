import { ASSET_ID_HEX_DIGITS, MAX_ID_NUMBER, SubMapId } from '@open-northland/data';
import {
  ASSET_MAX_BYTES,
  type Asset,
  assetSuffix,
  editorDocumentSuffix,
  SUB_MAP_DOCUMENTS,
  subMapDocumentSuffix,
} from '@open-northland/map-format';
import { foldedFileName, safeFileStem } from '@open-northland/map-import/file-name';
import {
  AUTO_VERSION_REASONS,
  autoVersionName,
  MAX_LABEL_NAME_CHARS,
  VERSION_EXTENSION,
} from '@open-northland/map-import/map-versions';

/** The longest path Windows opens without its long-path opt-in: 260 UTF-16 units with the closing NUL.
 *  Every platform keeps to it, so a folder made on one opens on another. */
export const MAX_PATH_CHARS = 259;
/** The longest name a map's folder takes from its title, in UTF-16 units: a design value. */
export const MAX_FOLDER_NAME_CHARS = 60;
/** The folder of a map's versions and, inside it, of the automatic ones. */
export const VERSIONS_FOLDER = 'Versions';
/** The room kept for the ` (n)` a name takes beside one it would share: up to ` (99)`, a design value. */
const COPY_MARK_CHARS = ' (99)'.length;
/** The separators between the maps folder, a map's folder and what lies in it. */
const SEPARATOR_CHARS = 2;

const LONGEST_SUB_MAP = SubMapId.parse(`s${MAX_ID_NUMBER}`);
/** The longest name after a map id this map format writes: a sub-map's document under the longest
 *  sub-map id, or an asset of the longest extension. */
const LONGEST_SUFFIX_CHARS = Math.max(
  editorDocumentSuffix(LONGEST_SUB_MAP).length,
  ...SUB_MAP_DOCUMENTS.map((kind) => subMapDocumentSuffix(LONGEST_SUB_MAP, kind).length),
  ...(Object.keys(ASSET_MAX_BYTES) as Asset['type'][]).map(
    (type) => assetSuffix({ id: 'f'.repeat(ASSET_ID_HEX_DIGITS), type }).length,
  ),
);
/** The longest path inside a map's folder its versions take: a named one of the longest title and
 *  label in single-unit characters, or an automatic one of the longest reason. */
const LONGEST_VERSION_PATH_CHARS =
  VERSIONS_FOLDER.length +
  1 +
  Math.max(
    MAX_LABEL_NAME_CHARS * 2 + 1 + COPY_MARK_CHARS + VERSION_EXTENSION.length,
    ...AUTO_VERSION_REASONS.map((reason) => autoVersionName(new Date(0), reason).length + COPY_MARK_CHARS),
  );

/**
 * The most UTF-16 units the folder of map `mapId` under `root` may take, so that its longest file and
 * its longest version stay within `MAX_PATH_CHARS`; below one no folder fits there.
 */
export function folderNameBudget(root: string, mapId: string): number {
  const inside = Math.max(mapId.length + LONGEST_SUFFIX_CHARS, LONGEST_VERSION_PATH_CHARS);
  return Math.min(MAX_FOLDER_NAME_CHARS, MAX_PATH_CHARS - root.length - SEPARATOR_CHARS - inside);
}

/** `text` as a file name of at most `units` UTF-16 units (`safeFileStem` counts code points). */
function fittedStem(text: string, units: number): string {
  for (let chars = units; chars > 0; chars--) {
    const stem = safeFileStem(text, chars);
    if (stem.length <= units) return stem;
  }
  return '';
}

/** The name a folder takes from `title` within `units`, with ` (copy)` from the second copy on; the map
 *  id where the title leaves no name. */
function nameOf(title: string | null, mapId: string, units: number, copy: number): string {
  const mark = copy === 1 ? '' : ` (${copy})`;
  const room = units - mark.length;
  return `${fittedStem(title ?? '', room) || fittedStem(mapId, room)}${mark}`;
}

/** The first name from `title` within `units` that none of `taken` holds, case and Unicode forms
 *  folded; null when `units` leaves no room for a name. */
export function freeFolderName(
  title: string | null,
  mapId: string,
  units: number,
  taken: Iterable<string>,
): string | null {
  const held = new Set([...taken].map(foldedFileName));
  for (let copy = 1; ; copy++) {
    const name = nameOf(title, mapId, units, copy);
    if (name === '' || name.length > units) return null;
    if (!held.has(foldedFileName(name))) return name;
  }
}

const COPY_MARK = / \((\d+)\)$/;

/** Whether `name` is one `freeFolderName` gives from `title` within `units`, a copy's included. */
export function namedFrom(name: string, title: string | null, mapId: string, units: number): boolean {
  const copy = Number(COPY_MARK.exec(name)?.[1] ?? 1);
  return (
    Number.isSafeInteger(copy) && foldedFileName(nameOf(title, mapId, units, copy)) === foldedFileName(name)
  );
}
