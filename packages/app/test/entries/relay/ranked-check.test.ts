import type { ApiResult } from '@open-northland/client-shell/api/client';
import type { RankedMatch, RankedMatchAnswer } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { describe, expect, it, vi } from 'vitest';
import { CHECK_EVERY_MS, rankedCheck } from '../../../src/entries/relay/ranked-check.js';
import { isolated, rankedResult } from '../../../src/hud/ranked/model.js';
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
});
const match = (change: Partial<RankedMatch>): ApiResult<RankedMatchAnswer> => ({
  ok: true,
  value: {
    match: {
      id: 'm1',
      season: 1,
      state: 'settled',
      map: 'wyspa',
      relay: 'eu',
      startedAt: '2026-12-24T12:00:00.000Z',
      endedAt: '2026-12-24T12:30:00.000Z',
      tick: 100,
      winner: 'account-Bjorn',
      ending: 'map',
      leftBy: null,
      weight: 1,
      recorded: true,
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

  it('reads as one without a result when the check found none', async () => {
    const { read } = stage([match({ state: 'noResult', winner: null, ending: null })]);
    read(inReview);
    await answered();
    expect(rankedResult(read(inReview), 'Ania')).toMatchObject({ verdict: 'noResult' });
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

  it('names the player who left in the first minutes once the server knows the match', async () => {
    const { said } = messages().ranking.match;
    const left = match({ state: 'aborted', winner: null, ending: null, leftBy: 'account-Bjorn' });
    const { ask, read } = stage([left]);
    const over = { matchId: 'm1', winner: null, reason: 'aborted' } as const;
    const told = rankedSession({ decided: over });
    expect(rankedResult(read(told), 'Ania')?.sentence).toBe(said.aborted);
    expect(ask).not.toHaveBeenCalled();
    const taken = rankedSession({ decided: over, result: { matchId: 'm1', state: 'unrated' } });
    read(taken);
    await answered();
    expect(rankedResult(read(taken), 'Ania')).toMatchObject({
      verdict: 'noResult',
      sentence: formatMessage(said.leftEarly, { player: isolated('Bjorn') }),
    });
  });

  it('asks about no other match', () => {
    const { ask, read } = stage([]);
    const rated = { ...inReview, result: { matchId: 'm1', state: 'pending' as const } };
    expect([read(rated), read(rankedSession())]).toEqual([rated, rankedSession()]);
    expect(ask).not.toHaveBeenCalled();
  });
});
