import type { RankedEnding } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import type { Match, MatchPlayer } from '../../../src/ranked/matches.js';
import { conclusionOf } from '../../../src/ranked/rerun/conclusion.js';
import type { PlayedAgain } from '../../../src/ranked/rerun/report.js';

const TICK = 9000;
const HASH = '0123abcd';

const player = (account: string, seat: number): MatchPlayer => ({
  account,
  seat,
  nation: 1,
  name: account,
  banned: false,
  change: null,
});
/** The match as its relay ended it. */
const ended = (winner: string | null, ending: RankedEnding | null): Match => ({
  id: 'm',
  season: 1,
  state: 'review',
  relay: 'eu',
  map: 'first',
  startedAt: 1,
  endedAt: 2,
  winner,
  ending,
  leftBy: null,
  tick: TICK,
  weight: null,
  recording: null,
  chatHidden: false,
  players: [player('ann', 0), player('bea', 5)],
});
const run = (change: Partial<PlayedAgain> = {}): PlayedAgain => ({
  kind: 'played',
  tick: TICK,
  hash: HASH,
  ending: null,
  failure: null,
  footer: { tick: TICK, hash: null },
  strange: null,
  memoryMb: 1,
  ...change,
});
const won = (winner: number | null, tick = TICK) => ({ tick, winner, cause: 'map' as const });

describe('conclusionOf', () => {
  it('goes by the end this world reached, whomever the relay saw win', () => {
    const agreed = { ending: won(0), footer: { tick: TICK, hash: HASH } };
    const settled = { state: 'settled', winner: 'ann', ending: 'map' };
    expect(conclusionOf(ended('ann', 'map'), run(agreed)).verdict).toEqual(settled);
    expect(conclusionOf(ended('bea', 'defeat'), run(agreed)).verdict).toEqual(settled);
    expect(conclusionOf(ended(null, null), run({ ending: won(0) })).verdict).toEqual(settled);
    // Whoever left after the end had won or lost already.
    expect(conclusionOf(ended('bea', 'left'), run({ ending: won(0, TICK - 40) })).verdict).toEqual(settled);
    expect(conclusionOf(ended('ann', 'map'), run({ ending: won(null) })).verdict).toEqual({
      state: 'noResult',
      ending: 'map',
    });
  });

  it.each<RankedEnding>(['resigned', 'left', 'absent'])(
    'keeps to the relay when a player was %s and the match was open until then',
    (ending) => {
      expect(conclusionOf(ended('bea', ending), run()).verdict).toEqual({
        state: 'settled',
        winner: 'bea',
        ending,
      });
      expect(conclusionOf(ended('bea', ending), run({ hash: null, failure: 'broken' })).verdict).toBeNull();
    },
  );

  it('vouches for nothing it could not follow to the end', () => {
    const match = ended('ann', 'map');
    const doubts: [Partial<PlayedAgain>, RegExp][] = [
      [{ hash: null, failure: 'no such unit' }, /broke on tick 9001: no such unit/],
      [{ ending: won(0), footer: { tick: TICK, hash: 'ffffffff' } }, /not the one the players reported/],
      [{ ending: won(0), footer: { tick: TICK - 1, hash: HASH } }, /ends on tick 8999, .* 9000/],
      [{}, /still open on tick 9000/],
      [{ footer: null }, /recording breaks off/],
      [{ ending: won(3) }, /seat 3 won/],
    ];
    for (const [change, note] of doubts) {
      const conclusion = conclusionOf(match, run(change));
      expect(conclusion.verdict).toBeNull();
      expect(conclusion.note).toMatch(note);
    }
  });

  it('tells of orders the game never sends', () => {
    const strange = { count: 3, seat: 5, tick: 40 };
    expect(conclusionOf(ended('ann', 'left'), run({ strange })).note).toMatch(
      /3 orders .* seat 5 on tick 40/,
    );
  });
});
