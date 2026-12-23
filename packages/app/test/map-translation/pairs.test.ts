import { describe, expect, it } from 'vitest';
import { readsForeign, translateRoute } from '../../src/map-translation/pairs.js';

describe('translateRoute', () => {
  it('chains over English where no direct model answers', () => {
    expect(translateRoute('pol', 'ger')).toEqual({ from: 'pol', to: 'ger', pairs: ['pl-en', 'en-de'] });
    expect(translateRoute('ger', 'pol')).toEqual({ from: 'ger', to: 'pol', pairs: ['de-en', 'en-pl'] });
    expect(translateRoute('ger', 'rus')).toEqual({ from: 'ger', to: 'rus', pairs: ['de-en', 'en-ru'] });
    expect(translateRoute('pol', 'chs')).toEqual({ from: 'pol', to: 'chs', pairs: ['pl-en', 'en-zh'] });
    expect(translateRoute('rus', 'ita')).toEqual({ from: 'rus', to: 'ita', pairs: ['ru-en', 'en-it'] });
  });
});

describe('readsForeign', () => {
  it('counts only languages the reader does not read by choice', () => {
    expect(readsForeign('pol', 'ger')).toBe(true);
    expect(readsForeign('ger', 'ger')).toBe(false);
    // A Traditional Chinese reader reads Simplified by its own fallbacks.
    expect(readsForeign('chs', 'cht')).toBe(false);
    expect(readsForeign('pol', 'cht')).toBe(true);
    expect(readsForeign('rus', 'ita')).toBe(true);
  });
});
