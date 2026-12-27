import type { RankedSession } from '@open-northland/net-client';
import { describe, expect, it } from 'vitest';
import { ordersWait, rankedHold, shortTime } from '../../../src/hud/ranked/hold.js';
import { rankedPlayer, rankedSession } from './session.js';

const NOW = 1000;
const RUNNING = { paused: false, by: null };
const absence = { endsAt: 42_000, claimable: false, autoClaimAt: null };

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
    expect(at({})).toMatchObject({ kind: 'away', nick: 'Bjorn', seconds: 41 });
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

it('writes a short time in minutes and seconds', () => {
  expect([41, 60, 299].map(shortTime)).toEqual(['0:41', '1:00', '4:59']);
});
