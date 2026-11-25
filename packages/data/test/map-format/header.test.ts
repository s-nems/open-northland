import { describe, expect, it } from 'vitest';
import { documentHeader, headerMismatch } from '../../src/map-format/header.js';

const MAP = 'magiczny_las';

describe('document header', () => {
  it('places a document in its own map and sub-map only', () => {
    const header = { document: 'strings', format: 1, map: MAP, subMap: 's2' } as const;
    const place = { document: 'strings', map: MAP, subMap: 's2' } as const;
    expect(headerMismatch(header, place)).toBeNull();
    expect(headerMismatch(header, { ...place, map: 'kraina_lodu' })).toBe(
      'expected map kraina_lodu, found map magiczny_las',
    );
    expect(headerMismatch(header, { ...place, subMap: null })).toBe('expected the main map, found s2');
    expect(headerMismatch({ document: 'strings', format: 1, map: MAP }, place)).toBe(
      'expected s2, found the main map',
    );
    expect(headerMismatch(header, { ...place, document: 'briefing' })).toBe(
      'expected the briefing document, found a strings document',
    );
  });

  it('refuses a document written in another format version', () => {
    const strings = documentHeader('strings');
    expect(strings.safeParse({ document: 'strings', format: 1, map: MAP }).success).toBe(true);
    for (const format of [0, 2]) {
      expect(strings.safeParse({ document: 'strings', format, map: MAP }).success).toBe(false);
    }
  });
});
