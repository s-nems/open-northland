/** The most characters of a map's text the interface shows outside a field, an editor design value:
 *  a hostile map may hold megabytes in one text. */
const MAX_SHOWN_CHARS = 1000;
const ELLIPSIS = '…';

const C0_LAST = 0x1f;
const DELETE = 0x7f;
const C1_LAST = 0x9f;
/** The first of the Unicode pictures of the C0 controls, U+2400 SYMBOL FOR NULL, and DEL's. */
const CONTROL_PICTURES = 0x2400;
const DELETE_PICTURE = '␡';
const REPLACEMENT = '�';
/** The marks that set the direction of the text around them: Arabic letter mark, LRM, RLM. */
const DIRECTION_MARKS: ReadonlySet<number> = new Set([0x061c, 0x200e, 0x200f]);
/** The embeddings and overrides LRE to RLO, and the isolates LRI to PDI. */
const DIRECTION_RANGES: readonly (readonly [number, number])[] = [
  [0x202a, 0x202e],
  [0x2066, 0x2069],
];

/** A control character or a mark that sets direction: nothing a reader sees, all a field may hide. */
function isHidden(code: number): boolean {
  return (
    code <= C0_LAST ||
    (code >= DELETE && code <= C1_LAST) ||
    DIRECTION_MARKS.has(code) ||
    DIRECTION_RANGES.some(([first, last]) => code >= first && code <= last)
  );
}

/** The visible mark of a hidden character: a C0 control's or DEL's picture, else the replacement
 *  character. */
function markOf(code: number): string {
  if (code <= C0_LAST) return String.fromCodePoint(CONTROL_PICTURES + code);
  return code === DELETE ? DELETE_PICTURE : REPLACEMENT;
}

/**
 * A text the map supplies, as the interface shows it outside a text field: each hidden character as
 * a visible mark, so a hostile text can neither hide its own words nor reorder the words beside it;
 * and at most {@link MAX_SHOWN_CHARS} characters of it.
 */
export function shownMapText(text: string): string {
  const short = text.length > MAX_SHOWN_CHARS ? `${text.slice(0, MAX_SHOWN_CHARS)}${ELLIPSIS}` : text;
  let shown = '';
  for (const char of short) {
    const code = char.codePointAt(0) ?? 0;
    shown += isHidden(code) ? markOf(code) : char;
  }
  return shown;
}

/** Whether `text` holds a character {@link shownMapText} shows as a mark, which a field would hide. */
export function hasHiddenCharacters(text: string): boolean {
  for (const char of text) if (isHidden(char.codePointAt(0) ?? 0)) return true;
  return false;
}
