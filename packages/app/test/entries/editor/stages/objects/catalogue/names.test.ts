import { describe, expect, it } from 'vitest';
import {
  familyLabels,
  familyOf,
} from '../../../../../../src/entries/editor/stages/objects/catalogue/names.js';

const WORDS = {
  numbered: '{name} {number}',
  snowy: '{name} w śniegu',
  remains: '{name}, resztki',
  synonyms: {},
  families: {
    beech: 'Buk',
    'stones grey': 'Skała szara',
    'wonder 8th blue': 'Kryształ niebieski',
    king: 'Król',
  },
};

describe('the family names', () => {
  it('takes a family as the name without the numbers that end its words', () => {
    expect(['beech 01', 'basic_wall_h_01', 'norne fat00', 'wonder 8th blue'].map(familyOf)).toEqual([
      'beech',
      'basic wall h',
      'norne fat',
      'wonder 8th blue',
    ]);
  });

  it('names a family of one by its word alone, its snowy and left-over variants by forms', () => {
    expect(
      familyLabels(
        ['beech 01', 'snow beech 02', 'stones grey rest 01', 'wonder 8th blue', 'king03', 'fern 01'],
        WORDS,
      ),
    ).toEqual(['Buk', 'Buk w śniegu', 'Skała szara, resztki', 'Kryształ niebieski', 'Król', null]);
  });

  it('numbers a family from one, variant by variant, whatever numbers its graphics carry', () => {
    expect(
      familyLabels(
        ['grass flower_2 01', 'grass flower 02', 'stones 05 grey', 'grass flower 01', 'stones 02 grey'],
        {
          ...WORDS,
          families: { ...WORDS.families, 'grass flower': 'Kwiaty' },
        },
      ),
    ).toEqual(['Kwiaty 3', 'Kwiaty 2', 'Skała szara 2', 'Kwiaty 1', 'Skała szara 1']);
  });
});
