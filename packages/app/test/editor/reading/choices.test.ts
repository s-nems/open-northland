import { parseContentSet, peopleIndex, peopleTable } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { testContent } from '../../../../sim/test/fixtures/content.js';
import { contentChoices, type HouseWords } from '../../../src/editor/reading/choices.js';
import type { ContentNames } from '../../../src/editor/reading/content-names.js';
import { STORED_NAMES } from '../support/rules-stage.js';

/** A logic sound code past the last the game names. */
const UNNAMED_SOUND = 195;

const NAMES: ContentNames = { ...STORED_NAMES, people: peopleIndex(peopleTable(testContent())) };
const HOUSE_WORDS: HouseWords = {
  setName: (set) => `set ${set}`,
  stageName: (wonder, stages, stage) => `${wonder ? 'wonder ' : ''}${stage + 1}/${stages}`,
};
const slugs = (list: readonly { readonly slug: string }[]) => list.map((choice) => choice.slug);
/** A body of the headquarters of the test content, less its record, level and frame. */
const HOUSE_BODY = { tribeId: 1, typeId: 1, bmd: 'a', paletteName: 'house01' };

describe('content choices of the add-on forms', () => {
  it('offers the playable tribes, the soldiers, the ships and the carts, each by name', () => {
    const choices = contentChoices(testContent(), NAMES, HOUSE_WORDS);
    expect(slugs(choices.tribes)).toEqual(['frank', 'viking']);
    expect(slugs(choices.soldiers)).toEqual(['soldier_unarmed']);
    expect(slugs(choices.ships)).toEqual(['ship_small']);
    expect(slugs(choices.carts)).toEqual(['cart_no_ox', 'handcart', 'oxcart']);
  });

  it('offers a tribute only the goods a building stocks, a food met by any food of its class', () => {
    const goods = contentChoices(testContent(), NAMES, HOUSE_WORDS).tributeGoods;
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
      tribes: testContent().tribes.map(({ buildingSet: _derived, ...tribe }) => tribe),
      buildingBobs: [
        { ...HOUSE_BODY, editName: 'viking hq', level: 0, bobId: 1 },
        { ...HOUSE_BODY, editName: 'viking hq', level: 1, bobId: 2 },
        { ...HOUSE_BODY, editName: 'keep', level: 0, bobId: 3 },
      ],
      buildingSets: [{ id: 'viking', nation: 1 }, { id: 'ramparts' }],
      buildingLooks: [
        {
          set: 'viking',
          typeId: 1,
          variant: 'hall',
          record: { tribeId: 1, editName: 'viking hq' },
          stageLevels: [0, 1],
        },
        { set: 'ramparts', typeId: 1, record: { tribeId: 1, editName: 'keep' }, stageLevels: [0] },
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
            logicSoundTypes: [7, 3, UNNAMED_SOUND],
            sfx: [{ file: 'static/horn.wav' }, { file: 'static/dummy.wav' }],
          },
          { name: 'Quiet', logicSoundTypes: [9], sfx: [{ file: 'static/dummy.wav' }] },
        ],
      },
    });
    const choices = contentChoices(content, NAMES, HOUSE_WORDS);
    expect(slugs(choices.species)).toEqual([
      'test_bear',
      'test_bees',
      'test_boar',
      'test_butterfly',
      'test_cow',
      'test_deer',
      'test_wolves',
    ]);
    expect(slugs(choices.ages)).toEqual(['adult', 'young']);
    expect(slugs(choices.jobs)).not.toContain('adult_animal');
    expect(choices.jobs.filter((job) => job.slug === 'carrier')).toHaveLength(1);
    // A look at each of its stages, under its set's people and name; a set every nation shares has no
    // people, and a look of one stage no stage name.
    expect(
      choices.houses.map(({ slug, setName, variant, stage, stageName, tribe }) => [
        slug,
        setName,
        variant,
        stage,
        stageName,
        tribe,
      ]),
    ).toEqual([
      ['headquarters', 'set viking', 'hall', 0, '1/2', 'viking'],
      ['headquarters', 'set viking', 'hall', 1, '2/2', 'viking'],
      ['headquarters', 'set ramparts', undefined, 0, undefined, undefined],
    ]);
    expect(choices.landscapes.map(({ slug, largest }) => [slug, largest])).toEqual([
      ['stone 01', 2],
      ['tree 01', 2],
    ]);
    // Each named sound by the label the sentences give it, its name where they give none, with the clips
    // the game plays for it: the data's silent placeholder plays nothing. A code no name stands for is none.
    expect(choices.sounds).toEqual([
      { sound: 'hammerStone', label: 'hammerStone', clips: ['static/horn.wav'] },
      { sound: 'shovelClay', label: 'shovelClay', clips: ['static/horn.wav'] },
      { sound: 'woodcutterAxe', label: 'woodcutterAxe', clips: [] },
    ]);
  });
});
