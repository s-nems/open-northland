import type { TextsDocument } from '@open-northland/map-format';
import { MAP_FORMAT_VERSION } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { mapStringLookup } from '../../src/map/strings.js';

describe('mapStringLookup', () => {
  const strings: TextsDocument = {
    header: { document: 'texts', format: MAP_FORMAT_VERSION, map: 'wyspa' },
    texts: {
      t1: { pol: 'Drewno dla sąsiada', eng: 'Timber for the neighbour' },
      t2: { pol: 'Sakiewka monet' },
      t3: { eng: 'English only' },
      t4: {},
    },
  };

  it('reads the chosen language first and falls back through the shipped ones', () => {
    const english = mapStringLookup(strings, 'eng');
    expect(english(1)).toBe('Timber for the neighbour');
    expect(english(2)).toBe('Sakiewka monet'); // only Polish carries it
    const polish = mapStringLookup(strings, 'pol');
    expect(polish(1)).toBe('Drewno dla sąsiada');
    expect(polish(3)).toBe('English only');
  });

  it('answers nothing for an id no language carries or with no strings at all, whatever the language', () => {
    expect(mapStringLookup(strings, 'eng')(9)).toBeUndefined();
    expect(mapStringLookup(strings, 'eng')(4)).toBeUndefined();
    expect(mapStringLookup(strings, 'ger')(2)).toBe('Sakiewka monet'); // no German text: the preference order decides
    expect(mapStringLookup(null, 'pol')(1)).toBeUndefined();
  });
});
