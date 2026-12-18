import { formatMessage } from '@open-northland/i18n';
import { safeFileStem } from '@open-northland/map-import/file-name';
import { desktopMaps } from '@open-northland/platform/desktop-bridge';
import type { EditorMessages } from '../i18n/index.js';

/** How handing the author a map's file ended: saved under a name, or the author closed the dialog
 *  that asks where, or it failed. */
export type Delivered =
  | { readonly kind: 'saved'; readonly name: string }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed' };

const ZIP_TYPE = 'application/zip';
/** A download reads its address after the click returns; the page lets the address go a minute
 *  later. An editor design value. */
const DOWNLOAD_KEPT_MS = 60_000;
/** The longest file name the common file systems take, in UTF-8 bytes; NTFS counts 255 UTF-16 units,
 *  which as many bytes always hold. */
const MAX_FILE_NAME_BYTES = 255;

/** The file name `named` gives the stem `name`, with what no file system takes left out of the stem,
 *  `unnamed` for an empty one, and the stem cut until the whole name fits a file system. */
export function fittedFileName(name: string, unnamed: string, named: (stem: string) => string): string {
  const stem = safeFileStem(name);
  const encoder = new TextEncoder();
  const chars = [...(stem === '' ? unnamed : stem)];
  let offered = named(chars.join(''));
  while (encoder.encode(offered).length > MAX_FILE_NAME_BYTES && chars.length > 0) {
    chars.pop();
    offered = named(chars.join('').trimEnd());
  }
  return offered;
}

/** The name a map's file is offered under: the map's name and the draft mark the game lists a draft by. */
export function mapFileName(name: string | null, draft: boolean, words: EditorMessages['mapFile']): string {
  const pattern = draft ? words.draftName : words.name;
  return fittedFileName(name ?? '', words.unnamed, (stem) => formatMessage(pattern, { name: stem }));
}

/** Hands `zip` to the author as the file `name`: through the shell's save dialog on desktop, as a
 *  download in a browser. The keyboard stays where it is. */
export async function deliverMapFile(zip: Uint8Array<ArrayBuffer>, name: string): Promise<Delivered> {
  const maps = desktopMaps();
  if (maps !== null) {
    try {
      const saved = await maps.saveFile(name, zip);
      return saved.kind === 'failed' ? { kind: 'failed' } : saved;
    } catch {
      return { kind: 'failed' };
    }
  }
  try {
    const address = URL.createObjectURL(new Blob([zip], { type: ZIP_TYPE }));
    const link = document.createElement('a');
    link.href = address;
    link.download = name;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(address), DOWNLOAD_KEPT_MS);
    return { kind: 'saved', name };
  } catch {
    return { kind: 'failed' };
  }
}
