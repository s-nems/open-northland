import { afterEach, beforeEach, expect, it } from 'vitest';
import { shownRating } from '../../src/ranked/players.js';
import { DAY_MS, type RankedWorld, rankedWorld, won } from '../support/ranked-fixture.js';

let world: RankedWorld;
beforeEach(() => {
  world = rankedWorld();
});
afterEach(() => world.database.close());

it('names the stakes the match then moves, repeats and idle days included', () => {
  const { players, matches, seasons } = world.ranked;
  const [ann, bea] = [world.join('Ann'), world.join('Bea')];
  expect(players.stakes(ann, bea)).toBeNull();
  seasons.start('First');
  world.play('1', ann, bea, 1);
  world.play('2', ann, bea, 2);
  world.play('3', bea, ann, 3);
  world.now += 2 * DAY_MS;
  const stakes = players.stakes(ann, bea);
  world.start('4', ann, bea);
  const moved = (account: string): number => {
    const change = matches.byId('4')?.players.find((player) => player.account === account)?.change;
    if (change === null || change === undefined) throw new Error('unrated');
    return shownRating(change.after) - shownRating(change.before) - change.bonus;
  };
  world.end('4', won(ann));
  expect(matches.byId('4')?.weight).toBe(0.5);
  expect([moved(ann), -moved(bea)]).toEqual([stakes?.[ann]?.win, stakes?.[bea]?.loss]);
  matches.decide('4', won(bea), 'operator');
  expect([-moved(ann), moved(bea)]).toEqual([stakes?.[ann]?.loss, stakes?.[bea]?.win]);
});

it('bans an account from new matches and leaves it its place', () => {
  const { players, ladder, seasons } = world.ranked;
  seasons.start('First');
  const [ann, bea] = [world.join('Ann'), world.join('Bea')];
  world.play('1', ann, bea, 1);
  expect(players.setBanned(ann, true)).toBe(true);
  expect(players.setBanned(ann, true)).toBe(false);
  expect(players.isBanned(ann)).toBe(true);
  expect(ladder.page(1, { region: null, nameKey: '' }, 0).rows[0]).toMatchObject({
    account: ann,
    banned: true,
  });
  players.setBanned(ann, false);
  expect(players.isBanned(ann)).toBe(false);
});
