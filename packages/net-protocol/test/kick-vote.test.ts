import { expect, it } from 'vitest';
import { kickVotesNeeded } from '../src/index.js';

it.each([
  [1, 1],
  [4, 3],
  [5, 3],
])('needs a strict majority of %i other connected members: %i', (others, needed) => {
  expect(kickVotesNeeded(others)).toBe(needed);
});
