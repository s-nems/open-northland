import { LANGUAGES, type Language } from '@open-northland/data';
import {
  clipText,
  MAX_TEXT_CHARS,
  type SubMapId,
  type TextId,
  type TextsDocument,
} from '@open-northland/data/map-format';
import type { DocumentSwap, RecordChange } from '../history/index.js';
import { freeId, type IdRefusal } from '../model/index.js';

/** A text in each language it is written in. */
export type TextWords = Readonly<Partial<Record<Language, string>>>;

/** The parts of the map model a change of the map's texts touches. */
export const TEXT_PARTS = ['texts'] as const;
/** The parts a change of a briefing's pages touches: a page names assets, so it changes what an asset
 *  check reads. */
export const BRIEFING_PARTS = ['texts', 'assets'] as const;

/** The id a new text of `strings` takes; null once the text ids ran out. */
export function newTextId(strings: TextsDocument): TextId | null {
  return freeId('t', Object.keys(strings.texts));
}

/** `words` with `value` in `language`, trimmed and cut to the format's longest text, the languages in
 *  registry order; an empty value removes the language. `words` itself when that changes nothing. */
export function withWords(words: TextWords, language: Language, value: string): TextWords {
  const text = clipText(value.trim(), MAX_TEXT_CHARS);
  if ((words[language] ?? '') === text) return words;
  const next: Partial<Record<Language, string>> = {};
  for (const each of LANGUAGES) {
    const kept = each === language ? text : words[each];
    if (kept !== undefined && kept !== '') next[each] = kept;
  }
  return next;
}

/** The change of record `id` of `strings`, new or held, that writes `value` in `language` as
 *  {@link withWords} does; empty when the record reads so already. */
export function writeRecord(
  strings: TextsDocument,
  id: TextId,
  language: Language,
  value: string,
): ReadonlyMap<TextId, RecordChange> {
  const before = strings.texts[id];
  const words = before ?? {};
  const after = withWords(words, language, value);
  return after === words ? new Map() : new Map([[id, { before, after }]]);
}

/** A text of the map as an edit leaves it: the record it names, none, and the records it writes; or
 *  refused, naming what it did, when the map has no id left for a new text. */
export interface WrittenText {
  readonly id: TextId | undefined;
  readonly records: ReadonlyMap<TextId, RecordChange>;
  readonly refused: IdRefusal | null;
}

/**
 * The text `id` names, or a new one when it names none, reading `typed` in `language`, its ends
 * trimmed. An emptied text names no record: its record stays for the Texts stage to list as unused. No record
 * changes where the text reads so already.
 */
export function writtenText(
  strings: TextsDocument,
  id: TextId | undefined,
  language: Language,
  typed: string,
): WrittenText {
  const text = typed.trim();
  if (text === '') return { id: undefined, records: new Map(), refused: null };
  const named = id ?? newTextId(strings);
  if (named === null) return { id, records: new Map(), refused: 'noFreeId' };
  return { id: named, records: writeRecord(strings, named, language, text), refused: null };
}

/** A new record holding the words text `id` holds in every language, and its id; refused, the record
 *  not made, once the text ids ran out or where `strings` lacks the text. */
export function copiedText(strings: TextsDocument, id: TextId): WrittenText {
  const words = strings.texts[id];
  if (words === undefined) return { id, records: new Map(), refused: null };
  const copy = newTextId(strings);
  if (copy === null) return { id, records: new Map(), refused: 'noFreeId' };
  return { id: copy, records: new Map([[copy, { before: undefined, after: words }]]), refused: null };
}

/** The swap that writes `records` into `strings`, the texts document of scope `subMap`. */
export function recordsSwap(
  subMap: SubMapId | null,
  strings: TextsDocument,
  records: ReadonlyMap<TextId, RecordChange>,
): DocumentSwap {
  return { document: 'textRecords', subMap, base: strings, records, parts: TEXT_PARTS };
}
