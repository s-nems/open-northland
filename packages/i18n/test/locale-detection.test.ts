import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  defaultLocale,
  formatClockTime,
  localeParam,
  messages,
  pluralForm,
  resolveLocale,
  setActiveLocale,
} from '../src/index.js';

afterEach(() => {
  setActiveLocale('pol');
  vi.unstubAllGlobals();
});

function browserLanguages(languages: readonly string[]): void {
  vi.stubGlobal('navigator', { languages });
}

describe('locale detection', () => {
  it('takes the first preferred language with a shipped catalog', () => {
    expect(resolveLocale(['pl-PL'])).toBe('pol');
    expect(resolveLocale(['en-GB'])).toBe('eng');
    expect(resolveLocale(['PL'])).toBe('pol');
    expect(resolveLocale(['ja-JP', 'pl-PL', 'en'])).toBe('pol');
  });

  it('falls back to English when no preference has a catalog', () => {
    expect(resolveLocale(['ja-JP'])).toBe('eng');
    expect(resolveLocale(['sr-Latn-RS'])).toBe('eng');
    expect(resolveLocale([])).toBe('eng');
  });

  it('tells Simplified from Traditional Chinese by script, else by region', () => {
    for (const tag of ['zh', 'zh-Hans', 'zh-CN', 'zh-SG', 'zh-Hans-HK', 'zh_CN']) {
      expect(resolveLocale([tag]), tag).toBe('chs');
    }
    for (const tag of ['zh-Hant', 'zh-TW', 'zh-HK', 'zh-MO', 'zh-Hant-CN', 'ZH-tw']) {
      expect(resolveLocale([tag]), tag).toBe('cht');
    }
  });

  it('reads the default from the browser preference list', () => {
    browserLanguages(['zh-TW', 'pl-PL']);
    expect(defaultLocale()).toBe('cht');
    browserLanguages(['ja-JP', 'pl-PL']);
    expect(defaultLocale()).toBe('pol');
    browserLanguages(['de-DE']);
    expect(defaultLocale()).toBe('ger');
    browserLanguages(['ru-RU']);
    expect(defaultLocale()).toBe('rus');
  });
});

describe('application locale', () => {
  it('accepts the public and short language codes, else the detected default', () => {
    browserLanguages(['pl-PL']);
    expect(localeParam(new URLSearchParams())).toBe('pol');
    browserLanguages(['en-US']);
    expect(localeParam(new URLSearchParams())).toBe('eng');
    expect(localeParam(new URLSearchParams('lang=pol'))).toBe('pol');
    expect(localeParam(new URLSearchParams('lang=pl'))).toBe('pol');
    expect(localeParam(new URLSearchParams('lang=eng'))).toBe('eng');
    expect(localeParam(new URLSearchParams('lang=en'))).toBe('eng');
  });

  it('accepts the Chinese codes and script tags, a bare zh as Simplified', () => {
    browserLanguages(['pl-PL']);
    expect(localeParam(new URLSearchParams('lang=chs'))).toBe('chs');
    expect(localeParam(new URLSearchParams('lang=cht'))).toBe('cht');
    expect(localeParam(new URLSearchParams('lang=zh-hans'))).toBe('chs');
    expect(localeParam(new URLSearchParams('lang=zh-Hant'))).toBe('cht');
    expect(localeParam(new URLSearchParams('lang=zh'))).toBe('chs');
    expect(localeParam(new URLSearchParams('lang=xx'))).toBe('pol');
  });

  it('writes a chat stamp as the local hour and minute', () => {
    const evening = new Date(2026, 0, 1, 21, 7, 45).getTime();
    expect(formatClockTime(evening, 'pl')).toBe('21:07');
    expect(formatClockTime(evening, 'de')).toBe('21:07');
  });
});

describe('translated catalogs', () => {
  function leaves(value: unknown, path = ''): Map<string, string> {
    if (typeof value === 'string') return new Map([[path, value]]);
    if (value === null || typeof value !== 'object') throw new Error(`Not catalog text: ${path}`);
    return new Map(Object.entries(value).flatMap(([key, child]) => [...leaves(child, `${path}.${key}`)]));
  }

  const placeholders = (text: string): string[] =>
    [...text.matchAll(/\{[A-Za-z][A-Za-z0-9]*\}|%(?:\d+\$)?[sdiuf]/g)].map((m) => m[0]).sort();

  it.each(['ger', 'rus', 'ita', 'chs', 'cht'] as const)(
    '%s translates every entry and preserves interpolation tokens',
    (locale) => {
      const source = leaves(messages('eng'));
      const translated = leaves(messages(locale));
      expect([...translated.keys()]).toEqual([...source.keys()]);
      for (const [key, text] of translated) {
        expect(text.trim(), key).not.toBe('');
        expect(text, key).not.toContain('�');
        expect(placeholders(text), key).toEqual(placeholders(source.get(key) ?? ''));
      }
    },
  );

  it('uses the Russian one/few/many forms at teen and tens boundaries', () => {
    const forms = messages('rus').network.members;
    for (const [count, word] of [
      [1, 'игрок'],
      [2, 'игрока'],
      [5, 'игроков'],
      [11, 'игроков'],
      [21, 'игрок'],
      [22, 'игрока'],
      [25, 'игроков'],
    ] as const) {
      expect(pluralForm(count, forms, 'ru')).toBe(`{count} ${word}`);
    }
    expect(pluralForm(2, messages('ger').mainMenu.mapSelect.maps, 'de')).toBe('{count} Karten');
  });
});
