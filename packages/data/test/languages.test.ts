import { describe, expect, it } from 'vitest';
import { isPackLanguage, isSourceLanguage, textReadingOrder } from '../src/languages.js';

describe('textReadingOrder', () => {
  it('sends a Chinese reader to English before the mod language', () => {
    expect(textReadingOrder('chs').slice(0, 2)).toEqual(['chs', 'eng']);
    expect(textReadingOrder('cht').slice(0, 3)).toEqual(['cht', 'chs', 'eng']);
  });
  it('lets the pack ship Italian without making it a source language', () => {
    expect(isPackLanguage('ita')).toBe(true);
    expect(isSourceLanguage('ita')).toBe(false);
    expect(isPackLanguage('chs')).toBe(false);
  });
});
