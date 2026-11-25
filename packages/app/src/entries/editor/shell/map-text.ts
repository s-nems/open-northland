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

function reordersText(code: number): boolean {
  return DIRECTION_MARKS.has(code) || DIRECTION_RANGES.some(([first, last]) => code >= first && code <= last);
}

/**
 * A text the map supplies, as the interface shows it outside a text field: a C0 control and DEL as
 * their Unicode pictures, a C1 control or a mark that sets direction as the replacement character, so
 * a hostile text can neither hide its own words nor reorder the words beside it; and at most
 * {@link MAX_SHOWN_CHARS} characters of it.
 */
export function shownMapText(text: string): string {
  const short = text.length > MAX_SHOWN_CHARS ? `${text.slice(0, MAX_SHOWN_CHARS)}${ELLIPSIS}` : text;
  let shown = '';
  for (const char of short) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= C0_LAST) shown += String.fromCodePoint(CONTROL_PICTURES + code);
    else if (code === DELETE) shown += DELETE_PICTURE;
    else if (code <= C1_LAST && code > DELETE) shown += REPLACEMENT;
    else if (reordersText(code)) shown += REPLACEMENT;
    else shown += char;
  }
  return shown;
}
