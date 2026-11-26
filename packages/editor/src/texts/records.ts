import { LANGUAGES, type Language } from '@open-northland/data';
import type { StringsDocument, SubMapId, TextId } from '@open-northland/data/map-format';
import type { DocumentSwap, RecordChange } from '../history/index.js';
import { freeId } from '../model/index.js';

/** A text in each language it is written in. */
export type TextWords = Readonly<Partial<Record<Language, string>>>;

/** The parts of the map model a change of the map's texts touches. */
export const TEXT_PARTS = ['texts'] as const;
/** The parts a change of a briefing's pages touches: a page names assets, so it changes what an asset
 *  check reads. */
export const BRIEFING_PARTS = ['texts', 'assets'] as const;

/** The id a new text of `strings` takes; null once the text ids ran out. */
export function newTextId(strings: StringsDocument): TextId | null {
  return freeId('t', Object.keys(strings.texts));
}

/** `words` with `value` in `language`, trimmed, the languages in registry order; an empty value
 *  removes the language. `words` itself when that changes nothing. */
export function withWords(words: TextWords, language: Language, value: string): TextWords {
  const text = value.trim();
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
  strings: StringsDocument,
  id: TextId,
  language: Language,
  value: string,
): ReadonlyMap<TextId, RecordChange> {
  const before = strings.texts[id];
  const words = before ?? {};
  const after = withWords(words, language, value);
  return after === words ? new Map() : new Map([[id, { before, after }]]);
}

/** The swap that writes `records` into `strings`, the strings document of scope `subMap`. */
export function recordsSwap(
  subMap: SubMapId | null,
  strings: StringsDocument,
  records: ReadonlyMap<TextId, RecordChange>,
): DocumentSwap {
  return { document: 'textRecords', subMap, base: strings, records, parts: TEXT_PARTS };
}
