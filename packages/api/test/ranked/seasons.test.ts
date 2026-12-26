import { afterEach, beforeEach, expect, it } from 'vitest';
import { Seasons, seasonState } from '../../src/ranked/seasons.js';
import {
  DAY_MS,
  HOUR_MS,
  type RankedWorld,
  rankedWorld,
  SETTINGS,
  START,
  won,
} from '../support/ranked-fixture.js';

let world: RankedWorld;
beforeEach(() => {
  world = rankedWorld();
});
afterEach(() => world.database.close());

const states = (): (readonly [string, string])[] =>
  world.ranked.seasons.list().map((season) => [season.name, seasonState(season, world.now)]);

it('ends a season when the next one starts, at once or at its hour', () => {
  const { seasons } = world.ranked;
  seasons.start('First');
  world.now += DAY_MS;
  seasons.start('Second');
  seasons.start('Third', world.now + DAY_MS);
  expect(states()).toEqual([
    ['Third', 'upcoming'],
    ['Second', 'running'],
    ['First', 'final'],
  ]);
  expect(seasons.current()?.name).toBe('Second');
  world.now += DAY_MS;
  expect(seasons.current()?.name).toBe('Third');
  expect(states()[1]).toEqual(['Second', 'final']);
});

it('replaces a season that still waits for its start only when told to', () => {
  const { seasons } = world.ranked;
  seasons.start('First');
  seasons.start('Mistyped', world.now + 100 * DAY_MS);
  expect(() => seasons.start('Second', world.now + DAY_MS)).toThrow(/Mistyped/);
  seasons.start('Second', world.now + DAY_MS, true);
  expect(states()).toEqual([
    ['Second', 'upcoming'],
    ['First', 'running'],
  ]);
});

it('takes a running season back while it has no match, and the one before it goes on', () => {
  const { seasons, players } = world.ranked;
  const [ann, bea] = [world.join('Ann'), world.join('Bea')];
  seasons.start('First');
  world.play('m', ann, bea, 0);
  world.now += DAY_MS;
  const mistyped = seasons.start('Secnod');
  players.setRegion(mistyped.id, ann, 'eu');
  world.now += HOUR_MS;
  seasons.start('Second', world.now + DAY_MS, true);
  expect(states()).toEqual([
    ['Second', 'upcoming'],
    ['First', 'running'],
  ]);
  world.start('n', bea, ann);
  expect(world.end('n', won(bea))?.season).toBe(seasons.byId(1)?.id);
  expect(players.standing(1, ann)).toMatchObject({ won: 1, lost: 1 });
  world.now += DAY_MS;
  world.start('o', bea, ann);
  world.end('o', { state: 'aborted' });
  expect(() => seasons.start('Other', null, true)).toThrow(/"Second" has matches/);
  expect(states()).toEqual([
    ['Second', 'running'],
    ['First', 'final'],
  ]);
});

it('gives a season that began to one look, whoever looks after a restart', () => {
  const { seasons } = world.ranked;
  const looks = () => {
    const begun = new Seasons(world.database, () => world.now).takeBegun();
    return begun && [begun.season.name, begun.before?.name];
  };
  expect(looks()).toBeNull();
  seasons.start('First');
  seasons.start('Second', world.now + DAY_MS);
  expect(looks()).toEqual(['First', undefined]);
  expect(looks()).toBeNull();
  world.now += DAY_MS;
  expect(looks()).toEqual(['Second', 'First']);
  expect(looks()).toBeNull();
});

it('starts no season in the past, nor before the running one when the clock went back', () => {
  const { seasons } = world.ranked;
  expect(() => seasons.start('Early', START - DAY_MS)).toThrow(/after now/);
  seasons.start('First');
  expect(() => seasons.start('Same moment')).toThrow(/after the one before/);
  world.now -= DAY_MS;
  expect(() => seasons.start('Before the first')).toThrow(/still waits/);
});

it('takes new matches only with settings, a season and an open door', async () => {
  const { ranked } = world;
  expect(await ranked.open()).toBeNull();
  ranked.seasons.start('First');
  expect(await ranked.open()).toMatchObject({ season: { name: 'First' }, settings: SETTINGS });
  world.settings = { ...SETTINGS, accepting: false };
  expect(await ranked.open()).toBeNull();
  world.settings = { ...SETTINGS, closesAt: '2030-01-02T01:00+01:00' };
  expect(await ranked.open()).not.toBeNull();
  world.now += DAY_MS;
  expect(await ranked.open()).toBeNull();
  world.settings = null;
  expect(await ranked.open()).toBeNull();
});
