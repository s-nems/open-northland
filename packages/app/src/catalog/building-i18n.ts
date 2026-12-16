import {
  currentLocale,
  isLocale,
  type Locale,
  type Messages,
  messages,
  resolveLocale,
} from '@open-northland/i18n';
import { VIKING_BUILDINGS } from './buildings.js';

export type UiLang = Locale;

function localeFromCode(lang: string): Locale {
  return isLocale(lang) ? lang : resolveLocale([lang]);
}

/** Resolve a catalog building id through the active hand-authored locale. */
export function localizedBuildingName(id: string, fallback: string, lang: string = currentLocale()): string {
  const names = messages(localeFromCode(lang)).building;
  return names[id as keyof Messages['building']] ?? fallback;
}

/** Catalog ids missing from a locale, used as a compile-time-adjacent drift guard in tests. */
export function untranslatedBuildingIds(lang: UiLang): readonly string[] {
  const names = messages(lang).building;
  return VIKING_BUILDINGS.filter((building) => names[building.id as keyof typeof names] === undefined).map(
    (building) => building.id,
  );
}
