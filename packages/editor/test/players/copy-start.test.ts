import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { copyStart } from '../../src/players/copy-start.js';
import { KITS } from '../../src/players/kits.js';
import { type HouseOf, placeStart } from '../../src/players/start-units.js';
import { playersScript, seatRow } from '../fixtures/players.js';
import { testGround } from '../fixtures/start-ground.js';

type Unit = ScriptDocument['units'][number];

const isHeadquarters = ({ houseType }: { readonly houseType: string }) => houseType === 'hq';
const houses: HouseOf = {
  headquarters: (tribe) => ({ houseType: 'hq', set: tribe }),
  forTribe: (house, tribe) =>
    house.houseType === 'barracks' && tribe === 'frank' ? undefined : { ...house, set: tribe },
};
const ground = testGround(200, 200);
const ANCHOR = { hx: 100, hy: 100 };

describe('copying a start', () => {
  it('gives every other seat the people, buildings, stock, papers and bans round its own start', () => {
    const start = placeStart(
      playersScript({ seats: [seatRow(0, 'blue'), seatRow(1, 'red', { tribe: 'frank' })] }),
      0,
      'modest',
      houses,
      ANCHOR,
      ground,
    );
    if (start === null || 'refused' in start) throw new Error('the start was placed');
    const placed = start.script;
    const other: Unit = {
      id: 'u500',
      kind: 'building',
      hx: 40,
      hy: 40,
      seat: 1,
      houseType: 'hq',
      set: 'frank',
    };
    const barracks: Unit = {
      id: 'u501',
      kind: 'building',
      hx: 110,
      hy: 100,
      seat: 0,
      houseType: 'barracks',
      set: 'viking',
    };
    const script: ScriptDocument = {
      ...placed,
      units: [...placed.units, barracks, other],
      seats: [...placed.seats, seatRow(2, 'green')] as ScriptDocument['seats'],
      start: {
        ...placed.start,
        papers: [{ seat: 0, kind: 'placeAny' }],
        bans: [{ seat: 0, kind: 'profession', profession: 'scout' }],
      },
    };
    const change = copyStart(script, 0, houses, () => ground, isHeadquarters);
    if ('refused' in change) throw new Error('the start copies');
    expect(change.unplaced).toEqual([2]);
    // The frank tribe raises no barracks.
    expect(change.skipped).toBe(1);
    const frank = change.script.units.filter((unit) => unit.seat === 1);
    expect(frank.filter((unit) => unit.kind === 'person')).toHaveLength(KITS.modest.people.length);
    // Each copy is of its own seat's people, which it leaves out.
    expect(frank.every((unit) => unit.kind !== 'person' || unit.tribe === undefined)).toBe(true);
    const headquarters = frank.find((unit) => unit.id === 'u500');
    expect(headquarters?.kind === 'building' && headquarters.stock).toEqual(KITS.modest.stock);
    expect(change.script.start.papers).toEqual([
      { seat: 0, kind: 'placeAny' },
      { seat: 1, kind: 'placeAny' },
      { seat: 2, kind: 'placeAny' },
    ]);
    expect(change.script.start.bans).toEqual(
      [0, 1, 2].map((seat) => ({ seat, kind: 'profession', profession: 'scout' })),
    );
  });

  it("each seat's copy takes its ground before the next seat's is placed", () => {
    const building = (id: Unit['id'], seat: number, hx: number, hy: number): Unit => ({
      id,
      kind: 'building',
      hx,
      hy,
      seat,
      houseType: 'hq',
      set: 'viking',
    });
    // Two seats whose starts lie two nodes apart: the second building copied for each would stand on
    // ground the other's keeps.
    const script = playersScript({
      seats: [seatRow(0, 'blue'), seatRow(1, 'red'), seatRow(2, 'green')],
      units: [
        building('u1', 0, 0, 40),
        building('u2', 0, 10, 30),
        building('u3', 1, 20, 40),
        building('u4', 2, 22, 40),
      ],
    });
    const change = copyStart(script, 0, houses, () => testGround(60, 60), isHeadquarters);
    if ('refused' in change) throw new Error('the start copies');
    const kept = change.placed.flatMap((unit) => [-1, 0, 1, 2].map((dx) => `${unit.hx + dx},${unit.hy}`));
    expect(change.placed).toHaveLength(2);
    expect(new Set(kept).size).toBe(kept.length);
  });

  it("a copied person keeps the fields it carries, and a home in the source's headquarters becomes one in the target's", () => {
    const units: Unit[] = [
      { id: 'u1', kind: 'building', hx: 40, hy: 40, seat: 0, houseType: 'hq', set: 'viking' },
      {
        id: 'u2',
        kind: 'person',
        hx: 42,
        hy: 40,
        seat: 0,
        profession: 'carrier',
        home: 'u1',
        behavior: ['passive'],
        gathers: 'wood',
        experience: [{ track: 'fight', amount: 30 }],
      },
      { id: 'u3', kind: 'building', hx: 120, hy: 120, seat: 1, houseType: 'hq', set: 'viking' },
    ];
    const script = playersScript({ seats: [seatRow(0, 'blue'), seatRow(1, 'red')], units });
    const change = copyStart(script, 0, houses, () => ground, isHeadquarters);
    if ('refused' in change) throw new Error('the start copies');
    const [copied] = change.placed;
    expect(copied).toMatchObject({
      kind: 'person',
      seat: 1,
      home: 'u3',
      behavior: ['passive'],
      gathers: 'wood',
      experience: [{ track: 'fight', amount: 30 }],
    });
  });

  it("a copied hero names the target's people, a foreign person becomes one of its own, and a monster stays of its species", () => {
    const at = { hy: 40, seat: 0 } as const;
    const units: Unit[] = [
      { id: 'u1', kind: 'building', hx: 40, ...at, houseType: 'hq', set: 'viking' },
      { id: 'u2', kind: 'person', hx: 42, ...at, tribe: 'viking', profession: 'hero', hero: 'bjarni' },
      { id: 'u3', kind: 'person', hx: 44, ...at, tribe: 'frank', profession: 'carrier' },
      { id: 'u4', kind: 'monster', hx: 46, ...at, species: 'werewolf', behavior: ['passive'] },
      { id: 'u5', kind: 'building', hx: 120, hy: 120, seat: 1, houseType: 'hq', set: 'frank' },
    ];
    const seats = [seatRow(0, 'blue'), seatRow(1, 'red', { tribe: 'frank' })];
    const change = copyStart(playersScript({ seats, units }), 0, houses, () => ground, isHeadquarters);
    if ('refused' in change) throw new Error('the start copies');
    const [heroCopy, carrier, monster] = change.placed;
    expect(heroCopy).toMatchObject({ seat: 1, tribe: 'frank', profession: 'hero', hero: 'bjarni' });
    expect(carrier).toMatchObject({ seat: 1, profession: 'carrier' });
    expect(carrier).not.toHaveProperty('tribe');
    expect(monster).toMatchObject({ kind: 'monster', seat: 1, species: 'werewolf', behavior: ['passive'] });
  });
});
