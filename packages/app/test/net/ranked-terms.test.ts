import { RANKED_PEACE_MINUTES } from '@open-northland/data';
import { PEACE_MINUTES } from '@open-northland/lockstep';
import { expect, it } from 'vitest';

it('lets the ranked settings choose exactly the peaces a session can play', () => {
  expect(RANKED_PEACE_MINUTES).toEqual(PEACE_MINUTES);
});
