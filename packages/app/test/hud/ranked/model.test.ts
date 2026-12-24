import type { RankedSession } from '@open-northland/net-client';
import { describe, expect, it } from 'vitest';
import {
  exitQuestion,
  ordersWait,
  rankedExit,
  rankedHold,
  rankedOutcome,
  rankedRematch,
  rankedResult,
  shortTime,
} from '../../../src/hud/ranked/model.js';
import { rankedPlayer, rankedSession } from './session.js';

const NOW = 1000;
const RUNNING = { paused: false, by: null };
const absence = { endsAt: 42_000, claimable: false, autoClaimAt: null, early: false };

describe('what holds a ranked match up', () => {
  it('names the player who paused and which of the pauses it is', () => {
    const players = [rankedPlayer('Ania'), rankedPlayer('Bjorn', { pausesLeft: 1 })];
    const session = rankedSession({}, { players });
    expect(rankedHold(session, { paused: true, by: 'Bjorn' }, NOW)).toEqual({
      kind: 'paused',
      by: { nick: 'Bjorn', used: 2 },
    });
    expect(rankedHold(session, { paused: true, by: null }, NOW)).toEqual({ kind: 'paused', by: null });
  });

  it('counts down to the last moment, and then holds nothing', () => {
    const session = rankedSession({ countdown: { cause: 'resume', endsAt: 5500 } });
    expect(rankedHold(session, RUNNING, NOW)).toEqual({ kind: 'countdown', cause: 'resume', seconds: 5 });
    expect(rankedHold(session, RUNNING, 5500)).toBeNull();
  });

  it('waits for the opponent, then offers the win until the player chooses to wait', () => {
    const at = (change: object) =>
      rankedHold(rankedSession({ absence: { ...absence, ...change } }), RUNNING, NOW);
    expect(at({})).toMatchObject({ kind: 'away', nick: 'Bjorn', seconds: 41, early: false });
    expect(at({ claimable: true, autoClaimAt: 61_000 })).toMatchObject({ kind: 'claim', seconds: 60 });
    expect(at({ claimable: true })).toMatchObject({ kind: 'claim', nick: 'Bjorn', seconds: null });
  });

  it('knows a slow computer from a player who is gone, on both sides', () => {
    const holds = (slowNick: string | null) => [
      rankedHold(rankedSession({ absence }), RUNNING, NOW, { slowNick }),
      rankedHold(rankedSession({ ownAbsence: { ...absence, claimable: true } }), RUNNING, NOW, { slowNick }),
    ];
    expect(holds('Bjorn')[0]).toMatchObject({ kind: 'away', slow: true });
    expect(holds('Ania')[1]).toMatchObject({ kind: 'awaited', slow: true, over: true });
    expect(holds(null)).toMatchObject([{ slow: false }, { slow: false }]);
    // He is there, so leaving him now is losing to him, however long he has been slow.
    const claimable = rankedSession({ absence: { ...absence, claimable: true } });
    expect([rankedExit(claimable, NOW).kind, rankedExit(claimable, NOW, 'Bjorn').kind]).toEqual([
      'safe',
      'loses',
    ]);
  });

  it('takes no order while its clock stands, and orders again while it only crawls for a slow computer', () => {
    const refused = (change: Partial<RankedSession>, { clock = RUNNING, held = false, now = NOW } = {}) =>
      ordersWait(rankedSession(change), clock, held, now);
    expect([refused({}), refused({ absence }), refused({ absence }, { held: true })]).toEqual([
      false,
      false,
      true,
    ]);
    expect(refused({}, { clock: { paused: true, by: null } })).toBe(true);
    const counting = { countdownOwed: 'resume', countdown: { cause: 'resume', endsAt: 5000 } } as const;
    expect([refused(counting), refused(counting, { now: 5000 })]).toEqual([true, false]);
  });
});

describe('giving a ranked match up', () => {
  it('costs the player’s stake, nothing in the first minutes, and is safe once the opponent ran out of time', () => {
    expect(rankedExit(rankedSession(), NOW)).toEqual({ kind: 'loses', points: -16 });
    expect(rankedExit(rankedSession({ earlyExitUntil: 2000 }), NOW)).toEqual({ kind: 'early' });
    expect(rankedExit(rankedSession({ absence }), NOW)).toEqual({ kind: 'away', nick: 'Bjorn', points: -16 });
    const claimable = { ...absence, claimable: true };
    expect(rankedExit(rankedSession({ absence: claimable }), NOW)).toEqual({ kind: 'safe', nick: 'Bjorn' });
  });

  it('asks without a number when the relay told no stakes', () => {
    const exit = rankedExit(rankedSession({}, { stakes: null }), NOW);
    expect(exit).toEqual({ kind: 'loses', points: null });
    expect(exitQuestion(exit).message).not.toMatch(/[{}\d]/);
    expect(exitQuestion(rankedExit(rankedSession(), NOW)).message).toContain('16');
  });
});

describe('the result of a ranked match', () => {
  const decided = { matchId: 'm1', winner: 'Bjorn', reason: 'resigned' } as const;
  const change = {
    nick: 'Ania',
    account: 'account-Ania',
    before: 1500,
    after: 1484,
    place: 4,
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

describe('another match', () => {
  const room = (bjorn: object) => ({
    phase: 'decided' as const,
    players: [rankedPlayer('Ania'), rankedPlayer('Bjorn', bjorn)],
  });

  it('is open while both are in the room, and says who wants it', () => {
    const open = rankedSession({ phaseEndsAt: 61_000 }, room({ ready: true }));
    expect(rankedRematch(open, NOW)).toEqual({ kind: 'open', asked: false, wanted: 'Bjorn', seconds: 60 });
    expect(rankedRematch(rankedSession({}, room({ inside: false })), NOW)).toEqual({
      kind: 'gone',
      nick: 'Bjorn',
    });
    expect(rankedRematch(rankedSession({ room: null }), NOW)).toEqual({ kind: 'closed' });
  });
});

it('writes a short time in minutes and seconds', () => {
  expect([41, 60, 299].map(shortTime)).toEqual(['0:41', '1:00', '4:59']);
});
