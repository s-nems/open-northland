import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { copyStart } from '../../src/players/copy-start.js';
import { KITS } from '../../src/players/kits.js';
import { type HouseOf, placeStart } from '../../src/players/start-units.js';
import { playersScript, seatRow } from '../fixtures/players.js';
import { testGround } from '../fixtures/start-ground.js';

type Unit = ScriptDocument['units'][number];

const isHeadquarters = ({ house }: { readonly house: string }) => house === 'hq' || house === 'frank hq';
const houses: HouseOf = {
  headquarters: (tribe) => ({ house: tribe === 'frank' ? 'frank hq' : 'hq', level: 0 }),
  forTribe: ({ house, level }, tribe) =>
    house === 'barracks' && tribe === 'frank'
      ? undefined
      : { house: tribe === 'frank' ? `frank ${house}` : house, level },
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
      house: 'frank hq',
      level: 0,
    };
    const barracks: Unit = {
      id: 'u501',
      kind: 'building',
      hx: 110,
      hy: 100,
      seat: 0,
      house: 'barracks',
      level: 0,
    };
    const script: ScriptDocument = {
      ...placed,
      units: [...placed.units, barracks, other],
      seats: [...placed.seats, seatRow(2, 'green')] as ScriptDocument['seats'],
      start: {
        ...placed.start,
        papers: [{ seat: 0, kind: 'placeAny' }],
        bans: [{ seat: 0, tribe: 'viking', kind: 'job', job: 'scout' }],
      },
    };
    const change = copyStart(script, 0, houses, () => ground, isHeadquarters);
    if ('refused' in change) throw new Error('the start copies');
    expect(change.unplaced).toEqual([2]);
    // The frank tribe raises no barracks.
    expect(change.skipped).toBe(1);
    const frank = change.script.units.filter((unit) => unit.seat === 1);
    expect(frank.filter((unit) => unit.kind === 'person')).toHaveLength(KITS.modest.people.length);
    expect(frank.every((unit) => unit.kind !== 'person' || unit.tribe === 'frank')).toBe(true);
    const headquarters = frank.find((unit) => unit.id === 'u500');
    expect(headquarters?.kind === 'building' && headquarters.stock).toEqual(KITS.modest.stock);
    expect(change.script.start.papers).toEqual([
      { seat: 0, kind: 'placeAny' },
      { seat: 1, kind: 'placeAny' },
      { seat: 2, kind: 'placeAny' },
    ]);
    expect(change.script.start.bans.map((row) => [row.seat, row.tribe])).toEqual([
      [0, 'viking'],
      [1, 'frank'],
      [2, 'viking'],
    ]);
  });

  it("each seat's copy takes its ground before the next seat's is placed", () => {
    const building = (id: Unit['id'], seat: number, hx: number, hy: number): Unit => ({
      id,
      kind: 'building',
      hx,
      hy,
      seat,
      house: 'hq',
      level: 0,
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
      { id: 'u1', kind: 'building', hx: 40, hy: 40, seat: 0, house: 'hq', level: 0 },
      {
        id: 'u2',
        kind: 'person',
        hx: 42,
        hy: 40,
        seat: 0,
        tribe: 'viking',
        job: 'carrier',
        home: 'u1',
        behavior: ['passive'],
        gathers: 'wood',
        experience: [{ track: 'fight', amount: 30 }],
      },
      { id: 'u3', kind: 'building', hx: 120, hy: 120, seat: 1, house: 'hq', level: 0 },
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
});
