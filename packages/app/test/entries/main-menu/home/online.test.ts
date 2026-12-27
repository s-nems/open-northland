// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ONLINE_REFRESH_MS, watchOnlinePlayers } from '../../../../src/entries/main-menu/home/online.js';
import type { MenuSourceEnv } from '../../../../src/entries/main-menu/news/source.js';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** The numbers shown and the addresses asked, with one server answer per request. */
function watched(answers: readonly unknown[]) {
  const shown: (number | null)[] = [];
  const asked: string[] = [];
  const env: MenuSourceEnv = {
    search: '?api=http://api.test',
    automated: true,
    fetch: async (input) => {
      const answer = answers[asked.push(String(input)) - 1];
      if (answer === undefined) throw new TypeError('offline');
      return Response.json(answer);
    },
  };
  const scope = new AbortController();
  watchOnlinePlayers((players) => shown.push(players), scope.signal, env);
  return { shown, asked, scope };
}

it('shows the players and refreshes them, with nothing to show for none or an unknown count', async () => {
  const { shown, asked, scope } = watched([{ players: 8 }, { players: 0 }, { players: null }]);
  await vi.advanceTimersByTimeAsync(2 * ONLINE_REFRESH_MS);
  expect(asked[0]).toBe('http://api.test/v1/online');
  expect(shown).toEqual([8, null, null]);
  scope.abort();
  await vi.advanceTimersByTimeAsync(ONLINE_REFRESH_MS);
  expect(asked).toHaveLength(3);
});

it('takes the number away when the server stops answering, and asks no more', async () => {
  const { shown, asked } = watched([{ players: 3 }]);
  await vi.advanceTimersByTimeAsync(3 * ONLINE_REFRESH_MS);
  expect(shown).toEqual([3, null]);
  expect(asked).toHaveLength(2);
});
