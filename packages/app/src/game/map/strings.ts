import { type MapText, type MapTextLanguage, textReadingOrder } from '@open-northland/data';
import type { TextsDocument } from '@open-northland/map-format';

/** The token a map's text prints a whole number at: a goal text its rule's counter, an info line its
 *  count and then its `extra`. */
export const COUNT_PLACEHOLDER = '%d';

/** `text` with its first `placeholder` replaced by `value`; the same text without one. */
export function withFirstPlaceholder(text: string, placeholder: string, value: string): string {
  const at = text.indexOf(placeholder);
  return at < 0 ? text : `${text.slice(0, at)}${value}${text.slice(at + placeholder.length)}`;
}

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
  strings: TextsDocument | null,
  lang: MapTextLanguage,
): (stringId: number) => string | undefined {
  const lookup = mapStringLookupWithLang(strings, lang);
  return (stringId) => lookup(stringId)?.text;
}

/** {@link mapStringLookup} with the language each string read in, for foreign-text handling. */
export function mapStringLookupWithLang(
  strings: TextsDocument | null,
  lang: MapTextLanguage,
): (stringId: number) => LocalizedMapString | undefined {
  const order = textReadingOrder(lang);
  return (stringId) => readText(strings?.texts[`t${stringId}`], lang, order);
}
