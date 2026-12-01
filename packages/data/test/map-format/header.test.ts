import { describe, expect, it } from 'vitest';
import { documentHeader, headerMismatch } from '../../src/map-format/header.js';
import { MAP_FORMAT_VERSION } from '../../src/map-format/version.js';

const MAP = 'magiczny_las';

describe('document header', () => {
  it('places a document in its own map and sub-map only', () => {
    const header = { document: 'texts', format: MAP_FORMAT_VERSION, map: MAP, subMap: 's2' } as const;
    const place = { document: 'texts', map: MAP, subMap: 's2' } as const;
    expect(headerMismatch(header, place)).toBeNull();
    expect(headerMismatch(header, { ...place, map: 'kraina_lodu' })).toEqual({
      field: 'map',
      expected: 'kraina_lodu',
      found: MAP,
    });
    expect(headerMismatch(header, { ...place, subMap: null })).toEqual({
      field: 'subMap',
      expected: null,
      found: 's2',
    });
    expect(headerMismatch({ document: 'texts', format: MAP_FORMAT_VERSION, map: MAP }, place)).toEqual({
      field: 'subMap',
      expected: 's2',
      found: null,
    });
    expect(headerMismatch(header, { ...place, document: 'briefing' })).toEqual({
      field: 'document',
      expected: 'briefing',
      found: 'texts',
    });
  });

  it('refuses a document written in another format version', () => {
    const texts = documentHeader('texts');
    expect(texts.safeParse({ document: 'texts', format: MAP_FORMAT_VERSION, map: MAP }).success).toBe(true);
    for (const format of [0, 2]) {
      expect(texts.safeParse({ document: 'texts', format, map: MAP }).success).toBe(false);
    }
  });
});
