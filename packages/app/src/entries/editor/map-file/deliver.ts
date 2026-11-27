import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import { desktopMaps } from '../../../view/platform/desktop-bridge.js';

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
/** The most characters of a map's name its file name keeps, well under the 255 every common file
 *  system takes. An editor design value. */
const MAX_FILE_NAME_CHARS = 120;
/** Characters a file name holds on no common file system: Windows refuses these, and every system
 *  refuses the separators and the control characters. */
const NOT_IN_FILE_NAMES = new Set(['<', '>', ':', '"', '/', '\\', '|', '?', '*']);
const CONTROL_BELOW = 0x20;
const DELETE = 0x7f;

const allowed = (char: string): boolean => {
  const code = char.codePointAt(0) ?? 0;
  return code >= CONTROL_BELOW && code !== DELETE && !NOT_IN_FILE_NAMES.has(char);
};

/** The name a map's file is offered under: the map's name with what no file system takes left out,
 *  and the draft mark the game lists a draft by. */
export function mapFileName(name: string | null, draft: boolean, words: EditorMessages['mapFile']): string {
  const kept = [...(name ?? '')]
    .map((char) => (allowed(char) ? char : ' '))
    .join('')
    .replace(/\s+/g, ' ')
    // Windows drops a name's trailing dots and spaces, and a leading dot hides a file elsewhere.
    .replace(/^[. ]+|[. ]+$/g, '');
  const base = [...(kept === '' ? words.unnamed : kept)].slice(0, MAX_FILE_NAME_CHARS).join('').trim();
  return formatMessage(draft ? words.draftName : words.name, { name: base });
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
