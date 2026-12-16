import { MAP_TYPE, type MapsIndexEntry } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { TINY_FINGERPRINT } from '../../../../content/test/support/catalog-maps.js';
import { mapChoices } from '../../../src/editor/reading/map-choices.js';

describe('the maps a mode may be of', () => {
  const entry = (id: string, mapTypes: readonly number[], mode?: string): MapsIndexEntry => ({
    id,
    name: { eng: id },
    provenance: { kind: 'mod', folder: id },
    fingerprint: TINY_FINGERPRINT,
    minimap: false,
    mapTypes: [...mapTypes],
    ...(mode === undefined ? {} : { mode: { of: mode, name: { eng: id } } }),
  });

  it('lists the multiplayer maps first, then the free ones, leaving out a sub-mission and a mode', () => {
    const maps = mapChoices(
      [
        entry('bay', [MAP_TYPE.SINGLE_PLAYER_FREE]),
        entry('cave', [MAP_TYPE.SINGLE_PLAYER_CAMPAIGN]),
        entry('fortress', [MAP_TYPE.MULTI_PLAYER_FREE]),
        entry('fortress_ragnarok', [MAP_TYPE.MULTI_PLAYER_FREE], 'fortress'),
        entry('arena', [MAP_TYPE.MULTI_PLAYER_FREE]),
      ],
      'eng',
    );
    expect(maps.map((map) => map.id)).toEqual(['arena', 'fortress', 'bay']);
  });
});
