import { describe, expect, it } from 'vitest';
import {
  assetOfSuffix,
  documentOfSuffix,
  isMapFileSuffix,
  mapIdOfStem,
  SUB_MAP_DOCUMENTS,
  storedFileKind,
  subMapDocumentOfSuffix,
  subMapDocumentSuffix,
  subMapStem,
} from '../src/files.js';

describe('map file suffixes', () => {
  it('names the documents of the map, of each sub-map and its assets', () => {
    expect(SUB_MAP_DOCUMENTS.map((kind) => subMapDocumentSuffix('s12', kind))).toEqual([
      '.sub-s12.terrain.json',
      '.sub-s12.script.json',
      '.sub-s12.texts.json',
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

  it('reads the map back from a map`s and a sub-map`s stem', () => {
    expect(mapIdOfStem('walhalla')).toBe('walhalla');
    expect(mapIdOfStem(subMapStem('walhalla', 's12'))).toBe('walhalla');
  });

  it('reads the sub-map and its document back from a suffix, and nothing from any other', () => {
    for (const kind of SUB_MAP_DOCUMENTS) {
      expect(subMapDocumentOfSuffix(subMapDocumentSuffix('s12', kind))).toEqual({
        subMap: 's12',
        document: kind,
      });
    }
    for (const suffix of ['.json', '.sub-s01.json', '.sub-x1.script.json', '.sub-s1.meta.json', '.sub-s1']) {
      expect(subMapDocumentOfSuffix(suffix), suffix).toBeNull();
    }
  });

  it('takes any file name of the syntax every format version keeps, and no other', () => {
    for (const suffix of [
      '.rules.json',
      '.sub-s1.meta.json',
      '.sub-cave.rules.json',
      '.sub-s01.json',
      '.asset-0123456789abcdef.avif',
    ]) {
      expect(isMapFileSuffix(suffix), suffix).toBe(true);
      expect(storedFileKind(suffix), suffix).toBe(suffix.startsWith('.asset-') ? 'asset' : 'document');
      expect(documentOfSuffix(suffix), suffix).toBeNull();
      expect(assetOfSuffix(suffix), suffix).toBeNull();
    }
    for (const suffix of [
      '.sub-s1',
      '.sub-s1.json.png',
      '.sub-../s1.json',
      '.sub-s1/.json',
      '.Rules.json',
      `.${'x'.repeat(33)}.json`,
      '.a.b.json',
      '.map.png',
      '.asset-0123.png',
      '.asset-0123456789abcdef.',
      '.exe',
      'json',
      7,
    ]) {
      expect(isMapFileSuffix(suffix), String(suffix)).toBe(false);
      if (typeof suffix === 'string') expect(storedFileKind(suffix), suffix).toBeNull();
    }
  });
});
