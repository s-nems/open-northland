import {
  bcp47Tag,
  localeParam,
  messages,
  professionLabel,
  resolveLocale,
  setActiveLocale,
} from '@open-northland/i18n';
import { afterEach, describe, expect, it } from 'vitest';
import { localizedBuildingName, untranslatedBuildingIds } from '../../src/catalog/building-i18n.js';

describe('building name localization', () => {
  it('has a Polish name for every catalog building (no drift)', () => {
    expect(untranslatedBuildingIds('pol')).toEqual([]);
  });

  it('returns the Polish name for `pol` and keeps the English fallback otherwise', () => {
    // A known building resolves to its authored Polish name under `pol` …
    expect(localizedBuildingName('barracks', 'Barracks', 'pol')).toBe('Koszary');
    // … and to the English catalog label under an unlocalized language or an unknown id.
    expect(localizedBuildingName('barracks', 'Barracks', 'eng')).toBe('Barracks');
    expect(localizedBuildingName('unknown_id', 'Fallback', 'pol')).toBe('Fallback');
  });
});

describe('building names in the active locale', () => {
  afterEach(() => {
    setActiveLocale('pol');
  });

  it('drives hand-authored profession and building labels from one active locale', () => {
    setActiveLocale('eng');
    expect(professionLabel('smith')).toBe('Blacksmith');
    expect(localizedBuildingName('barracks', 'fallback')).toBe('Barracks');

    setActiveLocale('pol');
    expect(professionLabel('smith')).toBe('Kowal');
    expect(localizedBuildingName('barracks', 'fallback')).toBe('Koszary');
  });

  it.each([
    ['ger', 'de', 'de-AT'],
    ['rus', 'ru', 'ru-RU'],
    ['ita', 'it', 'it-IT'],
    ['chs', 'zh-Hans', 'zh-CN'],
    ['cht', 'zh-Hant', 'zh-TW'],
  ] as const)('recognizes %s in preferences, URLs and document language', (locale, tag, regional) => {
    expect(resolveLocale([regional, 'en-US'])).toBe(locale);
    expect(localeParam(new URLSearchParams({ lang: locale }))).toBe(locale);
    expect(localeParam(new URLSearchParams({ lang: tag }))).toBe(locale);
    expect(bcp47Tag(locale)).toBe(tag);
    setActiveLocale(locale);
    expect(localizedBuildingName('barracks', 'fallback')).toBe(messages(locale).building.barracks);
    expect(localizedBuildingName('barracks', 'fallback', tag)).toBe(messages(locale).building.barracks);
  });
});
