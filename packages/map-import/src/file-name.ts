/** Characters a file name holds on no common file system: Windows refuses these, and every system
 *  refuses the separators. */
const NOT_IN_FILE_NAMES = new Set(['<', '>', ':', '"', '/', '\\', '|', '?', '*']);
/** A control character of any Unicode block, C0, DEL or C1. */
export const CONTROL_CHARACTER = /\p{Cc}/u;
/** Names Windows keeps for its devices, which it refuses as the part of a file's name before its first
 *  dot, the ports with a digit or a superscript one. */
const DEVICE_NAMES = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/iu;
/** What a device's name takes after it, so the file takes the name. */
const DEVICE_SUFFIX = '_';
const DOT = '.';

const allowed = (char: string): boolean => !CONTROL_CHARACTER.test(char) && !NOT_IN_FILE_NAMES.has(char);

/** Whether every character of `name` is one the common file systems take in a file's name. */
export function holdsFileNameCharacters(name: string): boolean {
  return [...name].every(allowed);
}

/** A name as the file systems that fold case and Unicode forms compare it, as macOS and Windows do. */
export function foldedFileName(name: string): string {
  return name.normalize('NFC').toLowerCase();
}

/** Whether Windows reads `stem`, a name's part before its first dot, as a device. */
export function isDeviceName(stem: string): boolean {
  return DEVICE_NAMES.test(stem);
}

/**
 * `text` as a file name every common file system takes, without an extension: NFC, what no system
 * takes turned into spaces and runs of spaces into one, cut at `maxChars` code points, leading and
 * trailing dots and spaces dropped (Windows drops the trailing ones, a leading dot hides a file
 * elsewhere), and a device's name followed by `_`. Empty when nothing of `text` is left.
 */
export function safeFileStem(text: string, maxChars = Number.POSITIVE_INFINITY): string {
  const kept = [...text.normalize('NFC')]
    .map((char) => (allowed(char) ? char : ' '))
    .join('')
    .replace(/\s+/g, ' ');
  const cut = [...kept]
    .slice(0, maxChars)
    .join('')
    .replace(/^[. ]+|[. ]+$/g, '');
  // Windows reads the part before the first dot, its end spaces left off, as the device's name.
  const dot = cut.indexOf(DOT);
  const stem = (dot < 0 ? cut : cut.slice(0, dot)).trimEnd();
  return isDeviceName(stem) ? `${stem}${DEVICE_SUFFIX}${cut.slice(stem.length)}` : cut;
}
