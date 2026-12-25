import type { RankedEnding } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import type { Match, MatchPlayer } from '../../../src/ranked/matches.js';
import { conclusionOf } from '../../../src/ranked/rerun/conclusion.js';
import type { PlayedAgain, SeatStanding } from '../../../src/ranked/rerun/report.js';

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
  speed: 3,
  startedAt: 1,
  endedAt: 2,
  winner,
  ending,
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
  standings: [],
  strange: null,
  memoryMb: 1,
  ...change,
});
const BEA_SEAT = 5;
/** Ann on seat 0 and Bea on hers, in this world but for the change. */
const stands = (ann: Partial<SeatStanding>, bea: Partial<SeatStanding>): readonly SeatStanding[] => {
  const well = {
    wrong: 0,
    astraySince: null,
    misledAt: null,
    differedOn: null,
    unusedCopy: null,
    fault: null,
  };
  return [
    { ...well, seat: 0, ...ann },
    { ...well, seat: BEA_SEAT, ...bea },
  ];
};
const STRAY = { wrong: 1, astraySince: 400 };
/** Never wrong until a copy of the opponent's world, and wrong since. */
const MISLED = { wrong: 1, misledAt: 500, differedOn: 520 };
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

  it('keeps to the relay when a player gave up before the first tick', () => {
    const match = { ...ended('bea', 'left'), tick: 0 };
    // A world comes built with two ticks behind it.
    const nothing = run({ tick: 2, footer: { tick: 0, hash: null } });
    expect(conclusionOf(match, nothing).verdict).toEqual({ state: 'settled', winner: 'bea', ending: 'left' });
  });

  it('doubts a walkover past the last line of a recording cut short', () => {
    const upTo = (tick: number, change: Partial<PlayedAgain> = {}) =>
      conclusionOf(ended('bea', 'left'), run({ tick, footer: null, ...change }));
    expect(upTo(TICK).verdict).toMatchObject({ winner: 'bea', ending: 'left' });
    expect(upTo(TICK - 1)).toMatchObject({ verdict: null, note: expect.stringMatching(/breaks off/) });
    expect(upTo(TICK - 1, { ending: won(0, TICK - 1) }).verdict).toMatchObject({ winner: 'ann' });
  });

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

  it('gives a match that broke off to the player whose game was in this world, whomever the relay named', () => {
    const settled = { state: 'settled', winner: 'ann', ending: null };
    const standings = stands({}, STRAY);
    for (const said of [ended(null, null), ended('ann', null), ended('bea', null), ended('bea', 'map')]) {
      expect(conclusionOf(said, run({ standings })).verdict).toEqual(settled);
    }
    const kept = { ...STRAY, fault: { what: 'worldWithheld' as const, tick: 400 } };
    const { verdict, note } = conclusionOf(ended('ann', null), run({ standings: stands({}, kept) }));
    expect(verdict).toEqual(settled);
    expect(note).toMatch(/seat 5 was not in this world from tick 400 on; seat 5 did not send .* tick 400/);
    // A false report left the relay with a state of its own.
    const lied = run({ standings, footer: { tick: TICK, hash: 'ffffffff' } });
    expect(conclusionOf(ended('bea', 'map'), lied).verdict).toEqual(settled);
  });

  it('goes by the end of this world however the players stood, and by nothing they made up for', () => {
    const settled = { state: 'settled', winner: 'bea', ending: 'map' };
    const bySeat = { ending: won(BEA_SEAT) };
    expect(conclusionOf(ended(null, null), run({ ...bySeat, standings: stands({}, STRAY) })).verdict).toEqual(
      settled,
    );
    // The false copy came after the end, or its receiver won for all that.
    const early = { ending: won(BEA_SEAT, 450), standings: stands({ misledAt: 500 }, STRAY) };
    expect(conclusionOf(ended(null, null), run(early)).verdict).toEqual(settled);
    const misled = { ...bySeat, standings: stands({}, MISLED) };
    expect(conclusionOf(ended('ann', 'map'), run(misled)).verdict).toEqual(settled);

    const back = conclusionOf(ended(null, null), run({ standings: stands({}, { wrong: 2 }) }));
    expect(back.verdict).toBeNull();
    expect(back.note).toMatch(/still open .*; seat 5 differed from this world 2 times and came back/);
  });

  it('keeps to the relay on who gave up, unless that one may have done so over a false world', () => {
    const verdictOn = (winner: string, standings: readonly SeatStanding[]) =>
      conclusionOf(ended(winner, 'resigned'), run({ standings })).verdict;
    const stood = { state: 'settled', winner: 'ann', ending: 'resigned' };
    expect(verdictOn('ann', stands({ misledAt: 500 }, STRAY))).toEqual(stood);
    expect(verdictOn('ann', stands(MISLED, STRAY))).toEqual(stood);
    expect(verdictOn('ann', stands({}, { wrong: 2 }))).toEqual(stood);
    expect(verdictOn('ann', stands(STRAY, {}))).toBeNull();
    expect(verdictOn('ann', stands({}, MISLED))).toBeNull();
    // Whoever only seems misled may have kept the copy the other one waited for.
    expect(verdictOn('ann', stands(MISLED, {}))).toBeNull();
  });

  it('leaves to the operator a loser whom the winner did not help back into the match', () => {
    const conclude = (ann: Partial<SeatStanding>, bea: Partial<SeatStanding>) =>
      conclusionOf(ended('ann', 'absent'), run({ standings: stands(ann, bea) }));
    const keptBack = (tick: number) => ({ fault: { what: 'worldWithheld' as const, tick } });
    expect(conclude(keptBack(TICK), {})).toMatchObject({
      verdict: null,
      note: expect.stringMatching(/seat 0 did not send the copy .* on tick 9000/),
    });
    // The match went on after that, and so did the loser.
    expect(conclude(keptBack(TICK - 1), {}).verdict).toMatchObject({ winner: 'ann' });
    expect(conclude({}, keptBack(TICK)).verdict).toMatchObject({ winner: 'ann' });
    expect(conclude({}, { unusedCopy: 500 })).toMatchObject({
      verdict: null,
      note: expect.stringMatching(/seat 5 never went on from the other one's copy of tick 500/),
    });
    expect(conclude({}, { ...STRAY, unusedCopy: 500 }).verdict).toMatchObject({ winner: 'ann' });
  });

  it('leaves to the operator what shows no one player at fault', () => {
    const withheld = { fault: { what: 'worldWithheld' as const, tick: 400 } };
    const doubts: [Partial<PlayedAgain>, RegExp][] = [
      [{ standings: stands(STRAY, STRAY), ending: won(0) }, /neither player's game/],
      [{ standings: stands({ misledAt: 500 }, STRAY) }, /seat 0 went on in the other one's copy/],
      [{ standings: stands({ misledAt: 500 }, STRAY), ending: won(BEA_SEAT) }, /in this world alone/],
      [{ standings: stands(withheld, STRAY) }, /seat 0 did not send the copy/],
      [{ standings: stands({}, MISLED) }, /seat 5 .* copy of tick 500 .* on tick 520/],
      [{ standings: stands({}, MISLED), ending: won(0) }, /in this world alone/],
      // The end the winner alone reported.
      [
        { standings: stands({}, MISLED), ending: won(0), footer: { tick: TICK, hash: HASH } },
        /in this world alone/,
      ],
      [{ standings: stands({}, STRAY), footer: null }, /recording breaks off/],
    ];
    for (const [change, note] of doubts) {
      const conclusion = conclusionOf(ended('ann', null), run(change));
      expect(conclusion.verdict).toBeNull();
      expect(conclusion.note).toMatch(note);
    }
    expect(conclusionOf(ended(null, 'absent'), run({ standings: stands({}, STRAY) })).verdict).toBeNull();
  });
});
