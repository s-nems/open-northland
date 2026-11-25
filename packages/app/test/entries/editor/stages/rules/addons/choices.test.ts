import { MAP_TYPE, type MapsIndexEntry } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { testContent } from '../../../../../../../sim/test/fixtures/content.js';
import {
  contentChoices,
  mapChoices,
} from '../../../../../../src/entries/editor/stages/rules/addons/choices.js';
import type { ContentNames } from '../../../../../../src/entries/editor/stages/rules/content-names.js';

import { TINY_FINGERPRINT } from '../../../../../support/catalog-maps.js';

const NAMES: ContentNames = {
  content: (_kind, name) => name,
  building: (house) => house,
  stance: (stance) => stance,
  sound: () => undefined,
};
const slugs = (list: readonly { readonly slug: string }[]) => list.map((choice) => choice.slug);

describe('content choices of the add-on forms', () => {
  it('offers the playable tribes, the trades that fight, the ships and the carts, each by name', () => {
    const choices = contentChoices(testContent(), NAMES);
    expect(slugs(choices.tribes)).toEqual(['viking']);
    expect(slugs(choices.fighters)).toEqual(['hero_saber_hatschi', 'soldier_unarmed']);
    expect(slugs(choices.ships)).toEqual(['ship_small']);
    expect(slugs(choices.carts)).toEqual(['cart_no_ox', 'handcart', 'oxcart']);
  });
});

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
