import { MAP_TYPE, type MapsIndexEntry, parseContentSet } from '@open-northland/data';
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

  it('offers a tribute only the goods a building stocks, a food met by any food of its class', () => {
    const goods = contentChoices(testContent(), NAMES).tributeGoods;
    expect(goods.map(({ slug, group }) => (group ? `${slug} (group)` : slug))).toEqual([
      'bread (group)',
      'food_simple (group)',
      'leather',
      'meat (group)',
      'mushroom',
      'plank',
      'shoes',
      'stone',
      'sword',
      'wheat',
      'wood',
    ]);
  });

  it('offers the animals by species, their ages apart from the jobs, and each record with its size', () => {
    const content = parseContentSet({
      ...testContent(),
      jobs: [...testContent().jobs, { typeId: 48, id: 'baby_animal' }, { typeId: 49, id: 'adult_animal' }],
      buildingBobs: [
        {
          tribeId: 1,
          typeId: 1,
          level: 1,
          bmd: 'a',
          paletteName: 'house01',
          editName: 'viking hq',
          bobId: 2,
        },
        {
          tribeId: 1,
          typeId: 1,
          level: 0,
          bmd: 'a',
          paletteName: 'house01',
          editName: 'viking hq',
          bobId: 1,
        },
      ],
      landscapeGfx: [
        { index: 0, editName: 'tree 01', logicType: 2, maxValency: 3 },
        { index: 1, editName: 'stone 01', logicType: 2 },
        { index: 2, logicType: 2 },
      ],
      landscape: testContent().landscape.map((type) =>
        type.typeId === 2 ? { ...type, maxValency: 2 } : type,
      ),
      sounds: {
        ...testContent().sounds,
        staticGroups: [
          {
            name: 'Horn',
            logicSoundTypes: [7, 3],
            sfx: [{ file: 'static/horn.wav' }, { file: 'static/dummy.wav' }],
          },
          { name: 'Quiet', logicSoundTypes: [9], sfx: [{ file: 'static/dummy.wav' }] },
        ],
      },
    });
    const choices = contentChoices(content, NAMES);
    expect(slugs(choices.species)).toEqual([
      'test_bear',
      'test_bees',
      'test_boar',
      'test_butterfly',
      'test_cow',
      'test_deer',
      'test_wolves',
    ]);
    expect(slugs(choices.ages)).toEqual(['baby_animal', 'adult_animal']);
    expect(slugs(choices.jobs)).not.toContain('adult_animal');
    expect(choices.jobs.filter((job) => job.slug === 'carrier')).toHaveLength(1);
    expect(choices.houses.map(({ level, tribe }) => [level, tribe])).toEqual([
      [1, 'viking'],
      [0, 'viking'],
    ]);
    expect(choices.landscapes.map(({ slug, largest }) => [slug, largest])).toEqual([
      ['stone 01', 2],
      ['tree 01', 2],
    ]);
    // Each id by the name the sentences give it, a number where they give none, with the clips the game
    // plays for it: the data's silent placeholder plays nothing.
    expect(choices.sounds).toEqual([
      { id: 3, name: '3', clips: ['static/horn.wav'] },
      { id: 7, name: '7', clips: ['static/horn.wav'] },
      { id: 9, name: '9', clips: [] },
    ]);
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
