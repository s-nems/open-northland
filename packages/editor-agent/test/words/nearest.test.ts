import { describe, expect, it } from 'vitest';
import { nearestIds, nearestThings, nearestWords } from '../../src/words/index.js';

const THINGS = 500;

const things = Array.from({ length: THINGS }, (_, at) => ({ id: `r${at}`, label: `Rule ${at}` }));

describe('the nearest names', () => {
  it('orders ids of one prefix by number and others by their letters, label included', () => {
    expect(nearestThings('r7', things)).toEqual(['r7 "Rule 7"', 'r6 "Rule 6"', 'r8 "Rule 8"']);
    expect(nearestThings('Rule 42', things)[0]).toBe('r42 "Rule 42"');
    expect(nearestWords('patc', ['create', 'patch', 'delete'], 1)).toEqual(['patch']);
    expect(nearestIds('p3', ['r1', 'p1', 'p4'])).toEqual(['p4', 'p1', 'r1']);
  });
});
