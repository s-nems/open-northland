// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { forgetStartedGame, keepStartedGame, startedGames } from '../../src/net/started-game.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const ania = { relay: 'wss://eu.test', token: 'token-of-ania' };
const bartek = { relay: 'wss://na.test', token: 'token-of-bartek' };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  window.localStorage.clear();
});

it('keeps the game of each player of the browser, the one heard of last first', () => {
  keepStartedGame(ania);
  vi.advanceTimersByTime(1000);
  keepStartedGame(bartek);
  expect(startedGames()).toEqual([bartek, ania]);
  vi.advanceTimersByTime(1000);
  keepStartedGame(ania);
  expect(startedGames()).toEqual([ania, bartek]);
  forgetStartedGame(ania);
  expect(startedGames()).toEqual([bartek]);
});

it('drops a game nothing was heard of for longer than any room waits', () => {
  keepStartedGame(ania);
  vi.advanceTimersByTime(DAY_MS / 2);
  keepStartedGame(bartek);
  expect(startedGames()).toEqual([bartek, ania]);
  vi.advanceTimersByTime(DAY_MS / 2);
  expect(startedGames()).toEqual([bartek]);
  // A clock that was set back makes no game last forever.
  vi.setSystemTime(Date.now() - 10 * DAY_MS);
  expect(startedGames()).toEqual([]);
});

it('takes nothing from a storage that holds something else', () => {
  for (const kept of ['{', '3', '[null, 4, {}]', '[{"relay": "wss://eu.test", "token": 4, "at": 0}]']) {
    window.localStorage.setItem('open-northland.started-games', kept);
    expect(startedGames()).toEqual([]);
  }
});
