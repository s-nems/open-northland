import { describe, expect, it } from 'vitest';
import { isMapFileSuffix, SUB_MAP_DOCUMENTS, subMapDocumentSuffix } from '../../src/map-format/files.js';

describe('map file suffixes', () => {
  it('names the documents of the map, of each sub-map and its assets', () => {
    expect(SUB_MAP_DOCUMENTS.map((kind) => subMapDocumentSuffix('s12', kind))).toEqual([
      '.sub-s12.json',
      '.sub-s12.script.json',
      '.sub-s12.strings.json',
      '.sub-s12.briefing.json',
    ]);
    for (const suffix of [
      '.json',
      '.meta.json',
      '.sub-s0.json',
      '.sub-s12.briefing.json',
      '.asset-0123456789abcdef.png',
      '.asset-0123456789abcdef.ogg',
    ]) {
      expect(isMapFileSuffix(suffix), suffix).toBe(true);
    }
  });

  it('refuses a sub-map meta document, a malformed sub-map id and every other name', () => {
    for (const suffix of [
      '.sub-s1.meta.json',
      '.sub-s01.json',
      '.sub-x1.json',
      '.sub-s1',
      '.sub-s1.json.png',
      '.sub-../s1.json',
      '.sub-s1/.json',
      '.map.png',
      '.asset-0123.png',
      'json',
      7,
    ]) {
      expect(isMapFileSuffix(suffix), String(suffix)).toBe(false);
    }
  });
});
