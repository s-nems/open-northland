import {
  currentLocale,
  isLocale,
  type Locale,
  type Messages,
  messages,
  resolveLocale,
} from '@open-northland/i18n';

export type UiLang = Locale;

function localeFromCode(lang: string): Locale {
  return isLocale(lang) ? lang : resolveLocale([lang]);
}

/** Resolve a catalog building id through the active hand-authored locale. */
export function localizedBuildingName(id: string, fallback: string, lang: string = currentLocale()): string {
  const names = messages(localeFromCode(lang)).building;
  return names[id as keyof Messages['building']] ?? fallback;
}
