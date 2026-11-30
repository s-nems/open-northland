import { LANGUAGES } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { TRANSLATE_MODELS } from '../../src/map-translation/model-files.js';
import { translateRoute } from '../../src/map-translation/pairs.js';

describe('TRANSLATE_MODELS', () => {
  const SHA256 = /^[0-9a-f]{64}$/;

  it('describes every pinned file exactly: name, Mozilla URL, size and hash', () => {
    expect(Object.keys(TRANSLATE_MODELS).sort()).toEqual(
      [
        'de-en',
        'en-de',
        'en-it',
        'en-pl',
        'en-ru',
        'en-zh',
        'en-zh_hant',
        'it-en',
        'pl-en',
        'ru-en',
        'zh-en',
        'zh_hant-en',
      ].sort(),
    );
    for (const [pair, model] of Object.entries(TRANSLATE_MODELS)) {
      expect(model.id).toBe(pair);
      expect(model.vocabs.length).toBeGreaterThan(0);
      for (const file of [model.model, model.shortlist, ...model.vocabs]) {
        expect(file.name).toMatch(/^(model|lex\.|vocab\.|srcvocab\.|trgvocab\.)/);
        expect(file.url.startsWith('https://storage.googleapis.com/moz-fx-translations-data')).toBe(true);
        expect(file.url.endsWith(`${file.name}.gz`)).toBe(true);
        expect(file.bytes).toBeGreaterThan(0);
        expect(file.sha256).toMatch(SHA256);
      }
    }
  });

  it('reaches every game language from every other, directly or over English', () => {
    for (const from of LANGUAGES) {
      for (const to of LANGUAGES) {
        if (from === to) continue;
        const pairs = translateRoute(from, to)?.pairs ?? [];
        expect(pairs.length, `${from} to ${to}`).toBeGreaterThan(0);
        for (const pair of pairs) expect(TRANSLATE_MODELS[pair], pair).toBeDefined();
      }
    }
  });

  it('keeps the network weights apart per direction and two vocabularies for Chinese', () => {
    expect(TRANSLATE_MODELS['en-de']?.model.sha256).not.toBe(TRANSLATE_MODELS['de-en']?.model.sha256);
    expect(TRANSLATE_MODELS['en-zh_hant']?.vocabs.length).toBe(2);
  });
});
