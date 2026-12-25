import { peopleIndex, peopleTable } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { testContent } from '../../../sim/test/fixtures/content.js';
import { contentChoices, type HouseWords } from '../../src/reading/choices.js';
import type { ContentNames } from '../../src/reading/content-names.js';
import { STORED_NAMES } from '../support/rules-stage.js';

const NAMES: ContentNames = { ...STORED_NAMES, people: peopleIndex(peopleTable(testContent())) };
const HOUSE_WORDS: HouseWords = {
  setName: (set) => `set ${set}`,
  stageName: (wonder, stages, stage) => `${wonder ? 'wonder ' : ''}${stage + 1}/${stages}`,
};

describe('content choices of the rule forms', () => {
  it('offers only animals the objects catalogue places, leaving out decor and species without a look', () => {
    const species = contentChoices(testContent(), NAMES, HOUSE_WORDS).species.map(({ slug }) => slug);
    expect(species).not.toContain('test_butterfly');
    expect(species).not.toContain('test_monster');
    expect(species).toContain('test_wolves');
    expect(species).toContain('test_bear');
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
});
