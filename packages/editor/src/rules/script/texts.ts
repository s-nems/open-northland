import type { MetaDocument, StringsDocument, TextId } from '@open-northland/data/map-format';
import { nextId } from './ids.js';

/** A language a map's text is written in. */
export type TextLanguage = MetaDocument['language'];

/** The id a new text of `strings` takes. */
export function newTextId(strings: StringsDocument): TextId {
  return nextId('t', Object.keys(strings.texts));
}

/**
 * `strings` with text `id` reading `text` in `language`, its other languages kept; `strings` itself
 * when it reads so already. An empty text is never stored (FORMAT.md "Meta document"): the caller
 * takes the line that names it out instead.
 */
export function writeText(
  strings: StringsDocument,
  id: TextId,
  language: TextLanguage,
  text: string,
): StringsDocument {
  if (text === '') throw new RangeError('rules: an empty text is never stored');
  const record = strings.texts[id] ?? {};
  if (record[language] === text) return strings;
  return { ...strings, texts: { ...strings.texts, [id]: { ...record, [language]: text } } };
}
