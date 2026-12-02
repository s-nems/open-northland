import { describe, expect, it } from 'vitest';
import { changedWords } from '../../../src/rules/sentences/line-fields.js';

describe('the fields of a line as its sentence reads them', () => {
  it('finds the words a flip changes between two readings of a line', () => {
    expect(
      changedWords('ustaw pogodę: deszcz, natężenie 20 %', 'ustaw pogodę: śnieg, natężenie 20 %'),
    ).toEqual({
      from: 'deszcz',
      to: 'śnieg',
    });
    expect(changedWords('pokaż odprawę „Wstęp”', 'pokaż odprawę „Wstęp” (księga się otworzy)')).toEqual({
      from: '',
      to: 'księga się otworzy',
    });
  });
});
