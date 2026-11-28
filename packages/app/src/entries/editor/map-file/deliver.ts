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
/** The longest file name the common file systems take, in UTF-8 bytes; NTFS counts 255 UTF-16 units,
 *  which as many bytes always hold. */
const MAX_FILE_NAME_BYTES = 255;
/** Characters a file name holds on no common file system: Windows refuses these, and every system
 *  refuses the separators and the control characters. */
const NOT_IN_FILE_NAMES = new Set(['<', '>', ':', '"', '/', '\\', '|', '?', '*']);
/** A control character of any Unicode block, C0, DEL or C1. */
const CONTROL = /\p{Cc}/u;

const allowed = (char: string): boolean => !CONTROL.test(char) && !NOT_IN_FILE_NAMES.has(char);
/** Names Windows keeps for its devices, which it refuses as the part of a file's name before its first
 *  dot, the ports with a digit or a superscript one. */
const DEVICE_NAMES = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/iu;
/** What a device's name takes after it, so the file takes the name. */
const DEVICE_SUFFIX = '_';
const DOT = '.';

/** The name a map's file is offered under: the map's name with what no file system takes left out,
 *  and the draft mark the game lists a draft by. */
export function mapFileName(name: string | null, draft: boolean, words: EditorMessages['mapFile']): string {
  const kept = [...(name ?? '')]
    .map((char) => (allowed(char) ? char : ' '))
    .join('')
    .replace(/\s+/g, ' ')
    // Windows drops a name's trailing dots and spaces, and a leading dot hides a file elsewhere.
    .replace(/^[. ]+|[. ]+$/g, '');
  const pattern = draft ? words.draftName : words.name;
  const encoder = new TextEncoder();
  // Windows reads the part before the first dot, its end spaces left off, as the device's name.
  const dot = kept.indexOf(DOT);
  const stem = (dot < 0 ? kept : kept.slice(0, dot)).trimEnd();
  const named = DEVICE_NAMES.test(stem) ? `${stem}${DEVICE_SUFFIX}${kept.slice(stem.length)}` : kept;
  const chars = [...(named === '' ? words.unnamed : named)];
  let offered = formatMessage(pattern, { name: chars.join('') });
  while (encoder.encode(offered).length > MAX_FILE_NAME_BYTES && chars.length > 0) {
    chars.pop();
    offered = formatMessage(pattern, { name: chars.join('').trimEnd() });
  }
  return offered;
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
