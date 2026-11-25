import { z } from 'zod';
import { holdsEntries, languageRecord, numberedRecord } from './canonical.js';
import { documentHeader } from './header.js';
import { TextId } from './ids.js';

/** A text in each language it is written in. An emptied translation is removed, never stored empty. */
const translations = (value: z.ZodString) => languageRecord(value.min(1));

/** A `MapText`: at least one language, each translation at most `maxChars` long. Only a strings
 *  document record may hold no language. */
export function mapText(maxChars: number) {
  return translations(z.string().max(maxChars)).refine(holdsEntries, 'holds no language');
}

/** The map's texts, one record per text id. A record may hold no language: a text a converted
 *  script names and its string tables lack, or one nobody has written yet, which only warns. */
export const StringsDocument = z.strictObject({
  header: documentHeader('strings'),
  texts: numberedRecord(TextId, translations(z.string())),
});
export type StringsDocument = z.infer<typeof StringsDocument>;
