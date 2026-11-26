import { describe, expect, it } from 'vitest';
import { familyLabel, familyOf } from '../../../../../src/entries/editor/stages/objects/names.js';

const WORDS = {
  numbered: '{name} {number}',
  snowy: '{name} w śniegu',
  remains: '{name}, resztki',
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

  it('names a graphic by its family’s word and last number, its snowy and left-over variants by forms', () => {
    expect(
      ['beech 01', 'snow beech 02', 'stones grey rest 01', 'wonder 8th blue', 'king03', 'fern 01'].map(
        (graphic) => familyLabel(graphic, WORDS),
      ),
    ).toEqual(['Buk 1', 'Buk w śniegu 2', 'Skała szara, resztki 1', 'Kryształ niebieski', 'Król 3', null]);
  });
});
