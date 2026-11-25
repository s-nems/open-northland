import type { Language } from '@open-northland/data';
import type { MapTextEntry } from './map-texts.js';

/**
 * Whether a player of `language` reads `entry` in the map's required language instead (UI.md "Teksty
 * i pliki"): the game shows it, it is written in `required`, and not in `language`. The format stores
 * no empty translation, so a language a text holds is a language it is written in.
 */
export function isMissing(entry: MapTextEntry, language: Language, required: Language): boolean {
  return entry.shown && entry.words[required] !== undefined && entry.words[language] === undefined;
}

/** The texts missing in `language`, the number the language bar, „Tylko brakujące” and the check
 *  all show. */
export function missingTexts(
  entries: readonly MapTextEntry[],
  language: Language,
  required: Language,
): MapTextEntry[] {
  return entries.filter((entry) => isMissing(entry, language, required));
}
