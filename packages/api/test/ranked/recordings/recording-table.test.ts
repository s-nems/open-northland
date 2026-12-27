import { expect, it } from 'vitest';
import { rankedWorld } from '../../support/ranked-fixture.js';

it('keeps the first recording of a match', () => {
  const world = rankedWorld();
  world.ranked.seasons.start('First');
  world.start('m', world.join('Ann'), world.join('Bea'));
  const { recordings } = world.ranked;
  recordings.attach('m', { sha256: 'first', bytes: 10 });
  recordings.attach('m', { sha256: 'second', bytes: 20 });
  expect(recordings.of('m')?.sha256).toBe('first');
  world.database.close();
});
