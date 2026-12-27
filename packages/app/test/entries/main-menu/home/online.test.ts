// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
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

it('takes the number away while the server does not answer, and asks on', async () => {
  const { shown } = watched([{ players: 3 }, undefined, { players: 5 }]);
  await vi.advanceTimersByTimeAsync(2 * ONLINE_REFRESH_MS);
  expect(shown).toEqual([3, null, 5]);
});

it('asks nothing for a hidden window, and at once when it shows', async () => {
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  onTestFinished(() => hidden.mockRestore());
  const { shown, asked } = watched([{ players: 4 }]);
  await vi.advanceTimersByTimeAsync(2 * ONLINE_REFRESH_MS);
  expect(asked).toEqual([]);
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(0);
  expect(shown).toEqual([4]);
});
