import { afterEach, describe, expect, it, vi } from 'vitest';
import { localeParam, messages, resolveLocale, setActiveLocale } from '../src/index.js';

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
});
