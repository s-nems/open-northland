import type { MapsFolderProblem } from '@open-northland/map-import/maps-folder';

/** What the page lists of the maps folder beyond the records: the maps served from a zip in place,
 *  and every entry it cannot use. */
export interface MapsFolderListing {
  readonly zips: readonly { readonly mapId: string; readonly name: string }[];
  readonly problems: readonly MapsFolderProblem[];
}

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
/** Below it a character is a control character, which no JSON string holds raw. */
const SPACE = 0x20;
const WHITESPACE = new Set([' ', '\t', '\n', '\r']);
const ESCAPES = new Set(['"', '\\', '/', 'b', 'f', 'n', 'r', 't']);
const UNICODE_ESCAPE = /^[0-9a-fA-F]{4}$/;
const UNICODE_ESCAPE_DIGITS = 4;
const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const LITERALS = ['true', 'false', 'null'] as const;

/**
 * The offset of the first character at which `text` stops being one JSON text (RFC 8259), its length
 * for a text cut short; null for a whole one. Iterative, so no nesting depth overflows it.
 */
export function jsonErrorOffset(text: string): number | null {
  let at = 0;
  const skip = (): void => {
    while (at < text.length && WHITESPACE.has(text.charAt(at))) at++;
  };
  /** A string from `at`, left past it; false with `at` on the character that breaks it. */
  const string = (): boolean => {
    if (text.charCodeAt(at) !== QUOTE) return false;
    for (at++; at < text.length; at++) {
      const code = text.charCodeAt(at);
      if (code === QUOTE) {
        at++;
        return true;
      }
      if (code < SPACE) return false;
      if (code !== BACKSLASH) continue;
      at++;
      if (text.charAt(at) === 'u') {
        if (!UNICODE_ESCAPE.test(text.slice(at + 1, at + 1 + UNICODE_ESCAPE_DIGITS))) return false;
        at += UNICODE_ESCAPE_DIGITS;
      } else if (!ESCAPES.has(text.charAt(at))) return false;
    }
    return false;
  };
  /** A key and its colon from `at`; false with `at` where they break. */
  const key = (): boolean => {
    skip();
    if (!string()) return false;
    skip();
    if (text.charAt(at) !== ':') return false;
    at++;
    return true;
  };
  const open: ('}' | ']')[] = [];
  for (;;) {
    skip();
    const first = text.charAt(at);
    let scalar = false;
    if (first === '{' || first === '[') {
      at++;
      skip();
      const close = first === '{' ? '}' : ']';
      if (text.charAt(at) === close) {
        at++;
        scalar = true;
      } else {
        open.push(close);
        if (close === '}' && !key()) return at;
        continue;
      }
    }
    if (!scalar) {
      if (first === '"') {
        if (!string()) return at;
      } else {
        NUMBER.lastIndex = at;
        const literal = LITERALS.find((word) => text.startsWith(word, at));
        if (literal !== undefined) at += literal.length;
        else if (NUMBER.test(text)) at = NUMBER.lastIndex;
        else return at;
      }
    }
    // After a value: close what it ends, or a comma before the next value.
    for (;;) {
      skip();
      const close = open.at(-1);
      if (close === undefined) return at === text.length ? null : at;
      if (text.charAt(at) === close) {
        open.pop();
        at++;
        continue;
      }
      if (text.charAt(at) !== ',') return at;
      at++;
      if (close === '}' && !key()) return at;
      break;
    }
  }
}

/** The line and column, both from 1, of the first character of `text` that breaks its JSON; null
 *  for a whole JSON text. A column counts UTF-16 units, as an editor's cursor mostly does. */
export function jsonErrorPlace(text: string): { readonly line: number; readonly column: number } | null {
  const offset = jsonErrorOffset(text);
  if (offset === null) return null;
  const before = text.slice(0, offset);
  const lineStart = before.lastIndexOf('\n') + 1;
  return { line: before.split('\n').length, column: offset - lineStart + 1 };
}
