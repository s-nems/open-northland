import type { RankedMatch } from '@open-northland/data';
import { afterEach, expect, it, vi } from 'vitest';
import { ANSWER_WAIT_MS, replayedMatch } from '../../../src/entries/map/replayed-match.js';
import { MATCH } from '../main-menu/ranked/server.js';

afterEach(() => void vi.useRealTimers());

const ended = (change: Partial<RankedMatch> = {}) =>
  replayedMatch(MATCH.id, MATCH.speed, async () => ({
    ok: true,
    value: { match: { ...MATCH, ...change } },
  })).ending();

it('tells who won the match and how, seat by seat', async () => {
  const ending = await ended();
  expect(ending?.sentence).toMatch(/Ogar.*Astrid/);
  expect([0, 1].map((seat) => ending?.outcomeOf(seat))).toEqual(['defeat', 'victory']);
});

it('names no winner while the server checks the match, nor of one without a result', async () => {
  for (const change of [
    { state: 'review' },
    { state: 'voided' },
    { state: 'noResult', winner: null, ending: 'absent' },
  ] as const) {
    const ending = await ended(change);
    expect(ending?.sentence).not.toContain('Ogar');
    expect([0, 1].map((seat) => ending?.outcomeOf(seat))).toEqual(['undecided', 'undecided']);
  }
});

it('leaves the end untold when the server has not heard of it, fails or takes too long', async () => {
  expect(await ended({ state: 'running', winner: null, ending: null })).toBeNull();
  const failing = replayedMatch(MATCH.id, MATCH.speed, async () => ({
    ok: false,
    error: { error: 'unreachable' },
  }));
  expect(await failing.ending()).toBeNull();
  vi.useFakeTimers();
  const silent = replayedMatch(MATCH.id, MATCH.speed, () => new Promise(() => undefined)).ending();
  await vi.advanceTimersByTimeAsync(ANSWER_WAIT_MS);
  expect(await silent).toBeNull();
});
