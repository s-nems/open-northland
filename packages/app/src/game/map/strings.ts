import { type MapText, type MapTextLanguage, textReadingOrder } from '@open-northland/data';
import type { StringsDocument } from '@open-northland/data/map-format';

/** The value {@link localizedMapText} answers, with the language it read in. */
export interface LocalizedMapString {
  readonly text: string;
  /** The language the text reads in, or null when `lang` itself carries it. */
  readonly lang: MapTextLanguage | null;
}

/** `text` in the first language of `order` that has it; `lang` is the reader's own language. */
function readText(
  text: MapText | undefined,
  lang: MapTextLanguage,
  order: readonly MapTextLanguage[],
): LocalizedMapString | undefined {
  if (text === undefined) return undefined;
  for (const code of order) {
    const value = text[code];
    if (value !== undefined) return { text: value, lang: code === lang ? null : code };
  }
  return undefined;
}

/** A map's name, description or seat name in `lang`, else in the first shipped language that has it. */
export function localizedMapText(text: MapText | undefined, lang: MapTextLanguage): string | undefined {
  return localizedMapTextWithLang(text, lang)?.text;
}

/** {@link localizedMapText} with the language the text reads in, for foreign-text handling. */
export function localizedMapTextWithLang(
  text: MapText | undefined,
  lang: MapTextLanguage,
): LocalizedMapString | undefined {
  return readText(text, lang, textReadingOrder(lang));
}

/**
 * A map's own strings by id (`CreateTribute`'s description, `SetHumanName`, the info lines), read in
 * {@link textReadingOrder}: `lang` first, then the languages its readers fall back to. Undefined for an
 * id no language carries.
 */
export function mapStringLookup(
  strings: StringsDocument | null,
  lang: MapTextLanguage,
): (stringId: number) => string | undefined {
  const lookup = mapStringLookupWithLang(strings, lang);
  return (stringId) => lookup(stringId)?.text;
}

/** {@link mapStringLookup} with the language each string read in, for foreign-text handling. */
export function mapStringLookupWithLang(
  strings: StringsDocument | null,
  lang: MapTextLanguage,
): (stringId: number) => LocalizedMapString | undefined {
  const order = textReadingOrder(lang);
  return (stringId) => readText(strings?.texts[`t${stringId}`], lang, order);
}
