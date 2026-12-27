import { describe, expect, it } from 'vitest';
import { exitQuestion, rankedExit } from '../../../src/hud/ranked/exit.js';
import { rankedPlayer, rankedSession } from './session.js';

const absence = { endsAt: 42_000, claimable: false, autoClaimAt: null };

describe('giving a ranked match up', () => {
  it('costs the player’s stake, and is safe once the opponent ran out of time', () => {
    expect(rankedExit(rankedSession())).toEqual({ kind: 'loses', points: -16 });
    expect(rankedExit(rankedSession({ absence }))).toEqual({ kind: 'away', nick: 'Bjorn', points: -16 });
    const claimable = { ...absence, claimable: true };
    const spent = rankedSession({ absence: claimable });
    expect(rankedExit(spent)).toEqual({ kind: 'safe', nick: 'Bjorn' });
    // On a slow computer the opponent is there, and wins at once.
    expect(rankedExit(spent, 'Bjorn').kind).toBe('loses');
  });

  it('counts in what one of the season’s first games adds, won or lost', () => {
    const newcomer = rankedSession(
      {},
      { players: [rankedPlayer('Ania', { games: 4 }), rankedPlayer('Bjorn')] },
    );
    expect(rankedExit(newcomer)).toEqual({ kind: 'loses', points: 34 });
  });

  it('asks without a number when the relay told no stakes', () => {
    const exit = rankedExit(rankedSession({}, { stakes: null }));
    expect(exit).toEqual({ kind: 'loses', points: null });
    expect(exitQuestion(exit).message).not.toMatch(/[{}\d]/);
    expect(exitQuestion(rankedExit(rankedSession())).message).toContain('16');
  });
});
