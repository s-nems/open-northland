import { describe, expect, it } from 'vitest';
import { blankGoal } from '../../../src/rules/script/blank.js';

describe('a new condition', () => {
  it('starts with the choice its sentence already reads, so it stores no empty one', () => {
    expect(blankGoal('casualtyCount')).toMatchObject({ tally: 'peopleLost' });
    expect(blankGoal('counterIs')).toMatchObject({ comparison: 'atLeast' });
  });
});
