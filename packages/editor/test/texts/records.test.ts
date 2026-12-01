import { MAP_FORMAT_VERSION, TextsDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { writtenText } from '../../src/texts/records.js';
import { MAP_ID } from '../fixtures/map.js';

describe('a text an edit writes', () => {
  const strings = TextsDocument.parse({
    header: { document: 'texts', format: MAP_FORMAT_VERSION, map: MAP_ID },
    texts: { t1: { pol: 'Brama', eng: 'Gate' }, t4: { pol: 'Most' } },
  });

  it('rewrites the text it names in the language typed, keeping its other languages', () => {
    const written = writtenText(strings, 't1', 'pol', '  Brama zachodnia ');
    expect(written.id).toBe('t1');
    expect(written.records.get('t1')?.after).toEqual({ pol: 'Brama zachodnia', eng: 'Gate' });
    expect(writtenText(strings, 't1', 'pol', 'Brama').records.size).toBe(0);
  });

  it('writes a new text where it names none and names none once emptied', () => {
    const written = writtenText(strings, undefined, 'pol', 'Wieża');
    expect(written.id).toBe('t5');
    expect(written.records.get('t5')).toEqual({ before: undefined, after: { pol: 'Wieża' } });
    expect(writtenText(strings, 't4', 'pol', '   ')).toEqual({
      id: undefined,
      records: new Map(),
      refused: null,
    });
  });

  it('refuses a new text once the map has no text id left, naming what it did', () => {
    const full = { ...strings, texts: { ...strings.texts, t999999999: { pol: 'Ostatni' } } };
    expect(writtenText(full, undefined, 'pol', 'Wieża')).toEqual({
      id: undefined,
      records: new Map(),
      refused: 'noFreeId',
    });
    expect(writtenText(full, 't4', 'pol', 'Wieża').refused).toBeNull();
  });
});
