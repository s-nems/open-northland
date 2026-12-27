import type { ApiResult } from '@open-northland/client-shell/api/client';
import type { RankedMatch, RankedMatchAnswer } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { describe, expect, it, vi } from 'vitest';
import { CHECK_EVERY_MS, rankedCheck } from '../../../src/entries/relay/ranked-check.js';
import { rankedResult } from '../../../src/hud/ranked/result.js';
import { isolated } from '../../../src/hud/ranked/words.js';
import { rankedSession } from '../../hud/ranked/session.js';

const inReview = rankedSession(
  { decided: { matchId: 'm1', winner: 'Ania', reason: 'map' }, result: { matchId: 'm1', state: 'review' } },
  { phase: 'decided' },
);

const player = (nick: string, seat: number, before: number | null, after: number | null) => ({
  id: `account-${nick}`,
  name: nick,
  banned: false,
  seat,
  nation: 1,
  before,
  after,
  bonus: after === null ? null : 0,
});
const match = (change: Partial<RankedMatch>): ApiResult<RankedMatchAnswer> => ({
  ok: true,
  value: {
    match: {
      id: 'm1',
      season: 1,
      state: 'settled',
      map: 'wyspa',
      speed: 3,
      relay: 'eu',
      startedAt: '2026-12-24T12:00:00.000Z',
      endedAt: '2026-12-24T12:30:00.000Z',
      tick: 100,
      winner: 'account-Bjorn',
      ending: 'map',
      weight: 1,
      players: [player('Ania', 0, 1500, 1487), player('Bjorn', 1, 1500, 1514)],
      ...change,
    },
  },
});

function stage(answers: ApiResult<RankedMatchAnswer>[]) {
  const at = { now: 0 };
  const ask = vi.fn(async () => answers.shift() ?? match({}));
  return { at, ask, read: rankedCheck({ ask, now: () => at.now }) };
}
const answered = () => new Promise((resolve) => setTimeout(resolve));

describe('a match the server checks', () => {
  it('reads as the server settled it, whoever the relay named', async () => {
    const checking = match({ state: 'review' });
    const { at, ask, read } = stage([checking, { ok: false, error: { error: 'unreachable' } }, match({})]);
    for (let asked = 1; asked <= 3; asked++) {
      expect([read(inReview), read(inReview)]).toEqual([inReview, inReview]);
      expect(ask).toHaveBeenCalledTimes(asked);
      await answered();
      at.now += CHECK_EVERY_MS;
    }
    const settled = read(inReview);
    expect(rankedResult(settled, 'Ania')).toMatchObject({
      verdict: 'lost',
      note: null,
      rows: [
        { nick: 'Ania', after: { points: 1487, place: null } },
        { nick: 'Bjorn', after: { points: 1514 } },
      ],
    });
    // The window redraws on a new object alone, and nobody is asked again.
    expect(read(inReview)).toBe(settled);
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it('reads as one without a result when the check found none or the operator took it back', async () => {
    const { said } = messages().ranking.match;
    for (const [state, sentence] of [
      ['noResult', said.nobody],
      ['voided', said.voided],
    ] as const) {
      const { at, ask, read } = stage([match({ state, winner: null, ending: null })]);
      read(inReview);
      await answered();
      at.now += CHECK_EVERY_MS;
      expect(rankedResult(read(inReview), 'Ania')).toMatchObject({ verdict: 'noResult', sentence });
      expect(ask).toHaveBeenCalledOnce();
    }
  });

  it('says why the server gave the win, and calls it no more than it is', async () => {
    const { said } = messages().ranking.match;
    const named = { winner: isolated('Bjorn'), loser: isolated('Ania') };
    for (const [ending, sentence] of [
      [null, said.differed],
      [undefined, said.won],
      ['operator', said.operator],
    ] as const) {
      const { read } = stage([match({ ending })]);
      read(inReview);
      await answered();
      expect(rankedResult(read(inReview), 'Ania')?.sentence).toBe(formatMessage(sentence, named));
    }
  });

  it('asks about no other match', () => {
    const { ask, read } = stage([]);
    const rated = { ...inReview, result: { matchId: 'm1', state: 'pending' as const } };
    expect([read(rated), read(rankedSession())]).toEqual([rated, rankedSession()]);
    const over = { matchId: 'm1', winner: null, reason: 'aborted' } as const;
    const unplayed = rankedSession({ decided: over, result: { matchId: 'm1', state: 'unrated' } });
    expect(read(unplayed)).toBe(unplayed);
    expect(ask).not.toHaveBeenCalled();
  });
});
