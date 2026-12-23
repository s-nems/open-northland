import { LANGUAGES } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { TRANSLATE_MODELS } from '../../src/map-translation/model-files.js';
import { translateRoute } from '../../src/map-translation/pairs.js';

describe('TRANSLATE_MODELS', () => {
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
});
