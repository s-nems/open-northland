import { LANGUAGES, type Language } from '@open-northland/data';
import { z } from 'zod';
import { boundedLists, MAX_LONG_LIST_ENTRIES } from '../bounded.js';
import { holdsEntries, languageRecord, numberedRecord } from '../canonical.js';
import { documentHeader } from '../header.js';
import { TextId } from '../ids.js';

/** The longest translation of a record of the texts document and of a converted page's paragraph:
 *  twice the longest whole page a shipped map holds. */
export const MAX_TEXT_CHARS = 16_384;

/** A text in each language it is written in. An emptied translation is removed, never stored empty. */
const translations = (value: z.ZodString) => languageRecord(value.min(1));

/** A `MapText`: at least one language, each translation at most `maxChars` long. Only a record of
 *  the texts document may hold no language. */
export function mapText(maxChars: number) {
  return translations(z.string().max(maxChars)).refine(holdsEntries, 'holds no language');
}

/** The map's texts, one record per text id. A record may hold no language: a text a converted
 *  script names and its string tables lack, or one nobody has written yet, which only warns.
 *  {@link TextsDocument} bounds its lists. */
export const TextsShape = z.strictObject({
  header: documentHeader('texts'),
  texts: numberedRecord(TextId, translations(z.string().max(MAX_TEXT_CHARS)), MAX_LONG_LIST_ENTRIES),
});
export const TextsDocument = boundedLists(TextsShape);
export type TextsDocument = z.infer<typeof TextsDocument>;

/** The languages any text of `document` is written in, in registry order. */
export function textLanguages(document: TextsDocument): Language[] {
  const written = new Set(Object.values(document.texts).flatMap((text) => Object.keys(text)));
  return LANGUAGES.filter((language) => written.has(language));
}

const HIGH_SURROGATE_FIRST = 0xd800;
const HIGH_SURROGATE_LAST = 0xdbff;

/** `text` cut to `max` UTF-16 units, the unit the schemas count, without leaving half a pair. */
export function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  return text.slice(0, last >= HIGH_SURROGATE_FIRST && last <= HIGH_SURROGATE_LAST ? max - 1 : max);
}
