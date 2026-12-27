import { describe, expect, it } from 'vitest';
import { rankedOutcome, rankedResult } from '../../../src/hud/ranked/result.js';
import { rankedSession } from './session.js';

describe('the result of a ranked match', () => {
  const decided = { matchId: 'm1', winner: 'Bjorn', reason: 'resigned' } as const;
  const change = {
    nick: 'Ania',
    account: 'account-Ania',
    before: 1500,
    after: 1484,
    place: 4,
    bonus: 0,
    placeBefore: 3,
  };

  it('shows the player first, with the old points until the new ones come', () => {
    const pending = rankedResult(rankedSession({ decided }, { phase: 'decided' }), 'Ania');
    expect(pending).toMatchObject({
      verdict: 'lost',
      rows: [
        { nick: 'Ania', self: true, before: { points: 1500 }, after: null },
        { nick: 'Bjorn', self: false, after: null },
      ],
    });
    expect(pending?.note).not.toBeNull();
    const changes = [{ ...change, nick: 'Bjorn', account: 'account-Bjorn', after: 1516 }, change];
    const rated = rankedSession({ decided, result: { matchId: 'm1', state: 'rated', changes } });
    expect(rankedResult(rated, 'Ania')).toMatchObject({
      note: null,
      rows: [{ nick: 'Ania', after: { points: 1484, place: 4 } }, { nick: 'Bjorn' }],
    });
    // The room of the match is gone, its result is not.
    expect(rankedResult({ ...rated, room: null, self: null, opponent: null }, 'Ania')?.rows).toHaveLength(2);
  });

  it('is nobody’s without a winner, and open while the recording is checked', () => {
    const of = (reason: 'aborted' | 'review', state: 'unrated' | 'review') =>
      rankedResult(
        rankedSession({ decided: { ...decided, winner: null, reason }, result: { matchId: 'm1', state } }),
        'Ania',
      );
    expect(of('aborted', 'unrated')?.verdict).toBe('noResult');
    // Its sentence tells of the check, so no note repeats it.
    expect(of('review', 'review')).toMatchObject({ verdict: 'checking', note: null });
    expect(rankedResult(rankedSession(), 'Ania')).toBeNull();
  });
});

it('ends the match for both seats as the relay decided it', () => {
  const ending = (winner: string | null, reason: 'resigned' | 'review') => {
    const session = rankedSession({ decided: { matchId: 'm1', winner, reason } });
    return [0, 1, 5].map((seat) => rankedOutcome(session, seat));
  };
  expect(ending('Ania', 'resigned')).toEqual(['victory', 'defeat', null]);
  expect(ending(null, 'review')).toEqual([null, null, null]);
});
