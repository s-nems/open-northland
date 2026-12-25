// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  forgetStartedGame,
  keepStartedGame,
  type StartedGame,
  startedGames,
} from '../../src/net/started-game.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const first = { relay: 'wss://eu.test', account: 'ania', token: 'token-a' };
const second = { relay: 'wss://na.test', account: 'ania', token: 'token-b' };
const nameless = { ...first, account: null, token: 'token-c' };
const kept = (game: StartedGame) => expect.objectContaining(game);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
});

it('keeps the games of each player of the browser, the last one first', () => {
  keepStartedGame(first);
  vi.advanceTimersByTime(1000);
  keepStartedGame(second);
  keepStartedGame(nameless);
  expect(startedGames('ania')).toEqual([kept(second), kept(first)]);
  expect(startedGames(null)).toEqual([kept(nameless)]);
  expect(startedGames('bartek')).toEqual([]);
  keepStartedGame(first);
  expect(startedGames('ania')).toEqual([kept(first), kept(second)]);
  forgetStartedGame(first.token);
  expect(startedGames('ania')).toEqual([kept(second)]);
});

it('drops a game that began longer ago than any room waits', () => {
  keepStartedGame(first);
  vi.advanceTimersByTime(DAY_MS / 2);
  keepStartedGame(second);
  expect(startedGames('ania')).toHaveLength(2);
  vi.advanceTimersByTime(DAY_MS / 2);
  expect(startedGames('ania')).toEqual([kept(second)]);
  // A clock that was set back makes no game last forever.
  vi.setSystemTime(Date.now() - 10 * DAY_MS);
  expect(startedGames('ania')).toEqual([]);
});

it('takes nothing from a storage that holds something else', () => {
  const odd = '[{"relay": "wss://eu.test", "account": "ania", "token": 4, "at": 0}]';
  for (const kept of ['{', '3', '[null, 4, {}]', odd]) {
    window.localStorage.setItem('open-northland.started-games', kept);
    expect(startedGames('ania')).toEqual([]);
  }
});
