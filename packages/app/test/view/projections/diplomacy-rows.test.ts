import { PLAYER_SWATCH_COLORS } from '@open-northland/content/catalog/roster';
import type { OpenTribute, TradeOffer } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  type DiplomacySimView,
  diplomacyMapNations,
  diplomacyPanelRows,
  harshestStance,
} from '../../../src/view/projections/diplomacy-rows.js';

/** A sim stub over explicit met pairs, stances and locked pairs; unset pairs read the sim's `enemy`
 *  default. */
function simView(
  met: readonly [number, number][],
  stances: readonly [number, number, 'friend' | 'neutral' | 'enemy'][],
  owed: readonly OpenTribute[] = [],
  locked: readonly [number, number][] = [],
  traded: readonly [number, number, number][] = [],
  offers: ReadonlyMap<number, readonly TradeOffer[]> = new Map(),
): DiplomacySimView {
  const metSet = new Set(met.map(([v, o]) => `${v}:${o}`));
  const stanceMap = new Map(stances.map(([f, t, s]) => [`${f}:${t}`, s]));
  return {
    hasMetPlayer: (viewer, other) => viewer === other || metSet.has(`${viewer}:${other}`),
    diplomacyStance: (from, to) => stanceMap.get(`${from}:${to}`) ?? 'enemy',
    diplomacyLocked: (a, b) => locked.some(([x, y]) => (x === a && y === b) || (x === b && y === a)),
    openTributes: () => owed,
    goodsTradedWith: (player, partner) =>
      traded.find(([from, to]) => from === player && to === partner)?.[2] ?? 0,
    tradeOffersOf: (partner) => offers.get(partner) ?? [],
  };
}

describe('diplomacyPanelRows', () => {
  it('lists only discovered roster players, viewer excluded, with both directed stances', () => {
    const sim = simView(
      [[0, 2]],
      [
        [2, 0, 'friend'],
        [0, 2, 'neutral'],
      ],
    );
    const rows = diplomacyPanelRows(sim, {
      localPlayer: 0,
      rosterPlayers: [0, 1, 2],
      observer: false,
      seatNameOf: (p) => (p === 2 ? 'Mieszkańcy Lasu' : undefined),
    });
    expect(rows).toEqual([
      {
        player: 2,
        name: 'Mieszkańcy Lasu',
        colour: PLAYER_SWATCH_COLORS[2],
        towardYou: 'friend',
        yourStance: 'neutral',
        canDeclare: true,
        tributes: [],
        tradeOffers: [],
      },
    ]);
  });

  it('carries the traded-goods tally only for a player both sides hold as friend', () => {
    const met: [number, number][] = [
      [0, 1],
      [0, 2],
    ];
    const sim = simView(
      met,
      [
        [0, 1, 'friend'],
        [1, 0, 'friend'],
        [0, 2, 'friend'],
        [2, 0, 'neutral'],
      ],
      [],
      [],
      [
        [0, 1, 12],
        [0, 2, 5],
      ],
    );
    const rows = diplomacyPanelRows(sim, { localPlayer: 0, rosterPlayers: [0, 1, 2], observer: false });
    expect(rows.map((r) => [r.player, r.goodsTraded])).toEqual([
      [1, 12],
      [2, undefined],
    ]);
  });

  it('drops a pair the map hides and takes the stance buttons off a locked pair or a page it closes', () => {
    const met: [number, number][] = [1, 2, 3, 4].map((p) => [0, p]);
    const sim = simView(met, [], [], [[2, 0]]);
    const rows = diplomacyPanelRows(sim, {
      localPlayer: 0,
      rosterPlayers: [0, 1, 2, 3, 4],
      observer: false,
      relationFlags: [
        { kind: 'hide', a: 1, b: 0 },
        { kind: 'hideDetails', a: 0, b: 3 },
        { kind: 'hide', a: 2, b: 4 }, // a pair the viewer is not part of
      ],
    });
    expect(rows.map((r) => [r.player, r.canDeclare])).toEqual([
      [2, false],
      [3, false],
      [4, true],
    ]);
    const spectator = diplomacyPanelRows(sim, {
      localPlayer: 0,
      rosterPlayers: [0, 4],
      observer: false,
      canDeclare: false,
    });
    expect(spectator.map((r) => r.canDeclare)).toEqual([false]);
  });

  it('hands each row the tributes owed to its player with the demanded good labels', () => {
    const owed: OpenTribute[] = [
      { slot: 3, receiver: 2, stringId: 930, demands: [{ good: 5, amount: 6, onHand: 8 }], payable: true },
      { slot: 1, receiver: 1, stringId: 931, demands: [{ good: 8, amount: 20, onHand: 5 }], payable: false },
    ];
    const sim = simView(
      [
        [0, 1],
        [0, 2],
      ],
      [],
      owed,
    );
    const rows = diplomacyPanelRows(sim, {
      localPlayer: 0,
      rosterPlayers: [0, 1, 2],
      observer: false,
      goodLabelOf: (good) => (good === 5 ? 'Drewno' : undefined),
    });
    expect(rows.map((r) => r.tributes)).toEqual([
      [{ slot: 1, demands: [{ goodType: 8, label: '8', amount: 20, onHand: 5 }], payable: false }],
      [
        {
          slot: 3,
          demands: [{ goodType: 5, label: 'Drewno', amount: 6, onHand: 8 }],
          payable: true,
        },
      ],
    ]);
  });

  it('projects the sim`s payable flag and deadens every button for a seat that may not pay', () => {
    const owed: OpenTribute[] = [
      { slot: 2, receiver: 1, stringId: 1, demands: [{ good: 3, amount: 5, onHand: 4 }], payable: false },
      { slot: 5, receiver: 1, stringId: 2, demands: [{ good: 5, amount: 2, onHand: 4 }], payable: true },
    ];
    const sim = simView([[0, 1]], [], owed);
    const roster = { localPlayer: 0, rosterPlayers: [0, 1], observer: false };
    expect(diplomacyPanelRows(sim, roster)[0]?.tributes.map((t) => t.payable)).toEqual([false, true]);
    expect(diplomacyPanelRows(sim, { ...roster, canPay: false })[0]?.tributes.map((t) => t.payable)).toEqual([
      false,
      false,
    ]);
  });

  it('resolves tribute titles from map strings and omits missing or empty labels', () => {
    const owed: OpenTribute[] = [39, 40, 41].map((stringId, slot) => ({
      slot,
      stringId,
      receiver: 1,
      demands: [],
      payable: true,
    }));
    const sim = simView([[0, 1]], [], owed);
    const roster = { localPlayer: 0, rosterPlayers: [0, 1], observer: false };
    const rows = diplomacyPanelRows(sim, {
      ...roster,
      mapText: (id) => (id === 39 ? ' Castle reinforcements ' : id === 40 ? '  ' : undefined),
    });
    expect(rows[0]?.tributes).toEqual([
      { slot: 0, title: 'Castle reinforcements', demands: [], payable: true },
      { slot: 1, demands: [], payable: true },
      { slot: 2, demands: [], payable: true },
    ]);
    expect(diplomacyPanelRows(sim, roster)[0]?.tributes.every((row) => row.title === undefined)).toBe(true);
  });
});

describe('diplomacyMapNations', () => {
  it('puts the own nation first with no relation and keeps each direction of a met stance', () => {
    const sim = simView(
      [[0, 2]],
      [
        [2, 0, 'friend'],
        [0, 2, 'enemy'],
      ],
    );
    const nations = diplomacyMapNations(sim, {
      localPlayer: 0,
      rosterPlayers: [2, 0],
      observer: false,
      seatNameOf: (p) => (p === 2 ? 'Mieszkańcy Lasu' : undefined),
    });
    expect(nations).toEqual([
      { player: 0, colour: PLAYER_SWATCH_COLORS[0], own: true, hasPage: false },
      {
        player: 2,
        name: 'Mieszkańcy Lasu',
        colour: PLAYER_SWATCH_COLORS[2],
        own: false,
        hasPage: true,
        relation: { towardYou: 'friend', yourStance: 'enemy' },
      },
    ]);
  });
});

describe('harshestStance', () => {
  const roster = { localPlayer: 0, rosterPlayers: [0, 1, 2], observer: false };
  const both = (a: number, b: number, state: 'friend' | 'neutral' | 'enemy') =>
    [
      [a, b, state],
      [b, a, state],
    ] as [number, number, 'friend' | 'neutral' | 'enemy'][];

  it('reads enemy when either direction of any met pair is hostile', () => {
    const sim = simView(
      [
        [0, 1],
        [0, 2],
      ],
      [...both(0, 1, 'friend'), [0, 2, 'friend'], [2, 0, 'enemy']],
    );
    expect(harshestStance(sim, roster)).toBe('enemy');
  });
});
