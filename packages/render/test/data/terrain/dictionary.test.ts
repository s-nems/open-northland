import { describe, expect, it } from 'vitest';
import { appendedNames } from '../../../src/data/terrain/index.js';

describe('appendedNames', () => {
  it('hands over the names a dictionary gained at its end, and refuses one that lost or changed a name', () => {
    const known = ['block meadow 00', 'block water 01'];
    expect(appendedNames(known, ['block meadow 00', 'block water 01', 'block sand 03'])).toEqual([
      'block sand 03',
    ]);
    expect(known).toEqual(['block meadow 00', 'block water 01', 'block sand 03']);
    expect(appendedNames(known, [...known])).toEqual([]);
    expect(() => appendedNames(known, ['block meadow 00', 'block water 01'])).toThrow();
    expect(() => appendedNames(known, ['block meadow 00', 'block sand 03', 'block water 01'])).toThrow();
  });
});
