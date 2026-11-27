import type { MetaDocument } from '@open-northland/data/map-format';

/** The most code points of a map's text the interface shows outside a field, an editor design value:
 *  a hostile map may hold megabytes in one text. */
const MAX_SHOWN_CODE_POINTS = 1000;
const ELLIPSIS = '…';

const LINE_FEED = 0x0a;
const C0_LAST = 0x1f;
const DELETE = 0x7f;
const C1_LAST = 0x9f;
/** The first of the Unicode pictures of the C0 controls, U+2400 SYMBOL FOR NULL, and DEL's. */
const CONTROL_PICTURES = 0x2400;
const DELETE_PICTURE = '␡';
const REPLACEMENT = '�';
/** Single characters a reader does not see: the marks that set direction (Arabic letter mark, LRM,
 *  RLM), the word joiner and the byte order mark. */
const HIDDEN_CHARACTERS: ReadonlySet<number> = new Set([0x061c, 0x200e, 0x200f, 0x2060, 0xfeff]);
/** Ranges of them: the zero-width space, non-joiner and joiner; the embeddings and overrides LRE to
 *  RLO; the isolates LRI to PDI; the tag characters. */
const HIDDEN_RANGES: readonly (readonly [number, number])[] = [
  [0x200b, 0x200d],
  [0x202a, 0x202e],
  [0x2066, 0x2069],
  [0xe0000, 0xe007f],
];

/** How a text is shown: `lineBreaks` where its place holds lines, so a line break is no hidden
 *  character there. */
export interface ShownTextOptions {
  readonly lineBreaks?: boolean;
}

/** A control character or a character a reader does not see, which a field would hide. */
function isHidden(code: number, { lineBreaks = false }: ShownTextOptions): boolean {
  if (code === LINE_FEED && lineBreaks) return false;
  return (
    code <= C0_LAST ||
    (code >= DELETE && code <= C1_LAST) ||
    HIDDEN_CHARACTERS.has(code) ||
    HIDDEN_RANGES.some(([first, last]) => code >= first && code <= last)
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
 * a visible mark where it stands, so a hostile text can neither hide its own words nor reorder the
 * words beside it; and at most {@link MAX_SHOWN_CODE_POINTS} code points of it, never half a pair.
 */
export function shownMapText(text: string, options: ShownTextOptions = {}): string {
  let shown = '';
  let count = 0;
  for (const char of text) {
    if (count === MAX_SHOWN_CODE_POINTS) return `${shown}${ELLIPSIS}`;
    const code = char.codePointAt(0) ?? 0;
    shown += isHidden(code, options) ? markOf(code) : char;
    count++;
  }
  return shown;
}

/** Whether `text` holds a character {@link shownMapText} shows as a mark, which a field would hide. */
export function hasHiddenCharacters(text: string, options: ShownTextOptions = {}): boolean {
  for (const char of text) if (isHidden(char.codePointAt(0) ?? 0, options)) return true;
  return false;
}

/** `text` without the characters {@link shownMapText} shows as marks, as a field takes typing: no
 *  control, no direction mark, no invisible joiner. */
export function withoutHiddenCharacters(text: string, options: ShownTextOptions = {}): string {
  let kept = '';
  for (const char of text) if (!isHidden(char.codePointAt(0) ?? 0, options)) kept += char;
  return kept;
}

/** A map's name, „Nazwa mapy”: its title in the map's own language, else in its first one. */
export function mapNameOf(meta: MetaDocument): string | undefined {
  return meta.title[meta.language] ?? Object.values(meta.title)[0];
}
