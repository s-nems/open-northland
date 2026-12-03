import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { copyStart } from '../../src/players/copy-start.js';
import { KITS, MIN_START_GAP_HEXES } from '../../src/players/kits.js';
import { nodesWithin } from '../../src/players/placing.js';
import {
  type HouseOf,
  kitOf,
  moveStart,
  placeStart,
  removeStart,
  setKit,
  setStock,
  startOf,
} from '../../src/players/start-units.js';
import { playersScript, seatRow } from '../fixtures/players.js';
import { testGround } from '../fixtures/start-ground.js';

type Unit = ScriptDocument['units'][number];

const isHeadquarters = ({ houseType }: { readonly houseType: string }) => houseType === 'hq';
const houses: HouseOf = {
  headquarters: (tribe) => ({ houseType: 'hq', set: tribe }),
  forTribe: (house, tribe) => ({ ...house, set: tribe }),
};
const SIZE = 200;
const ground = testGround(SIZE, SIZE);
const ANCHOR = { hx: 100, hy: 100 };
/** The rings round a headquarters a kit's people stand in, at most. */
const KIT_RINGS = 8;

const scriptOf = (units: readonly Unit[], fields: Readonly<Record<string, unknown>> = {}) =>
  playersScript({ seats: [seatRow(0, 'blue'), seatRow(1, 'red', { tribe: 'frank' })], units, ...fields });
const done = (change: ReturnType<typeof placeStart>): ScriptDocument => {
  if (change === null || 'refused' in change) throw new Error('the edit was refused');
  return change.script;
};
const startIn = (script: ScriptDocument, seat = 0) => startOf(script, seat, isHeadquarters, SIZE, SIZE);
const person = (id: Unit['id'], hx: number, hy: number, fields: Readonly<Record<string, unknown>> = {}) =>
  ({ id, kind: 'person', hx, hy, seat: 0, profession: 'civilian', sex: 'female', ...fields }) as Unit;
const HQ: Unit = { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, houseType: 'hq', set: 'viking' };

describe('placing a start', () => {
  it("puts the kit's headquarters on the anchor with the kit's stock and its people in rings round it", () => {
    const script = done(placeStart(scriptOf([]), 0, 'rich', houses, ANCHOR, ground));
    const [headquarters, ...people] = script.units;
    expect(headquarters).toMatchObject({
      kind: 'building',
      houseType: 'hq',
      set: 'viking',
      seat: 0,
      ...ANCHOR,
    });
    expect(headquarters?.kind === 'building' && headquarters.stock).toEqual(KITS.rich.stock);
    expect(people).toHaveLength(KITS.rich.people.length);
    const near = nodesWithin(ANCHOR, KIT_RINGS, SIZE, SIZE);
    expect(people.every((unit) => near.has(unit.hy * SIZE + unit.hx))).toBe(true);
    const nodes = people.map(({ hx, hy }) => `${hx},${hy}`);
    expect(new Set(nodes).size).toBe(nodes.length);
    const start = startIn(script);
    expect(start === null ? null : kitOf(start)).toBe('rich');
  });

  it("two starts the gap apart keep their kits' people apart", () => {
    const other = { hx: ANCHOR.hx, hy: ANCHOR.hy + MIN_START_GAP_HEXES };
    let script = done(placeStart(scriptOf([]), 0, 'rich', houses, ANCHOR, ground));
    script = done(placeStart(script, 1, 'rich', houses, other, ground));
    const half = nodesWithin(ANCHOR, MIN_START_GAP_HEXES / 2 - 1, SIZE, SIZE);
    const near = (unit: Unit) => half.has(unit.hy * SIZE + unit.hx);
    expect(script.units.filter((unit) => unit.seat === 0).every(near)).toBe(true);
    expect(script.units.filter((unit) => unit.seat === 1).some(near)).toBe(false);
  });

  it("keeps a seat's units where it has no headquarters, and refuses once the unit ids run out", () => {
    const script = done(placeStart(scriptOf([person('u3', 60, 60)]), 0, 'modest', houses, ANCHOR, ground));
    expect(script.units[0]).toEqual(person('u3', 60, 60));
    const last: Unit = { id: 'u999999999', kind: 'signpost', hx: 1, hy: 1, seat: 1 };
    expect(placeStart(scriptOf([last]), 0, 'modest', houses, ANCHOR, ground)).toEqual({
      refused: 'noFreeId',
    });
  });
});

describe("a start's reach", () => {
  const far = person('u2', 100, 100 + 2 * 30 + 2);
  const units: Unit[] = [
    HQ,
    person('u3', 103, 100),
    person('u4', 104, 100, { group: 'gp1' }),
    person('u5', 105, 100),
    person('u6', 106, 100),
    far,
    { ...person('u7', 107, 100), seat: 1 },
  ];
  const script = scriptOf(units, { families: [{ kind: 'couple', woman: 'u5', man: 'u6' }] });

  it('is the headquarters and the units round it that no group holds and no line names', () => {
    const start = startIn(script);
    expect(start?.units.map((unit) => unit.id)).toEqual(['u1', 'u3']);
    expect(start?.outside).toBe(4);
    expect(startIn(scriptOf([person('u3', 1, 1)]))).toBeNull();
  });

  it("„Przestaw” moves the start's units by the headquarters' offset and leaves the rest", () => {
    const moved = done(moveStart(script, 0, { hx: 50, hy: 51 }, ground, isHeadquarters));
    const at = (id: string) => moved.units.find((unit) => unit.id === id);
    expect([at('u1'), at('u3')].map((unit) => unit && [unit.hx, unit.hy])).toEqual([
      [50, 51],
      [53, 51],
    ]);
    expect(moved.units.filter((unit) => !['u1', 'u3'].includes(unit.id))).toEqual(
      units.filter((unit) => !['u1', 'u3'].includes(unit.id)),
    );
    expect(moveStart(scriptOf([person('u3', 1, 1)]), 0, ANCHOR, ground, isHeadquarters)).toBeNull();
    // The person three nodes east of the headquarters would stand past the map's east edge.
    expect(moveStart(script, 0, { hx: SIZE - 3, hy: 51 }, ground, isHeadquarters)).toEqual({
      refused: 'edge',
    });
  });

  it("another kit replaces the start's people and stock, keeps the headquarters and leaves the rest", () => {
    const kitted = done(setKit(script, 0, 'usual', ground, isHeadquarters));
    const start = startIn(kitted);
    expect(start === null ? null : kitOf(start)).toBe('usual');
    expect(kitted.units.find((unit) => unit.id === 'u1')).toMatchObject({ hx: 100, hy: 100 });
    expect(kitted.units.some((unit) => unit.id === 'u3')).toBe(false);
    for (const kept of ['u2', 'u4', 'u5', 'u6', 'u7'])
      expect(kitted.units.some((unit) => unit.id === kept)).toBe(true);
  });

  it('„Sama kwatera” leaves the headquarters alone, without people or stock, and reads back as itself', () => {
    const placed = done(placeStart(scriptOf([]), 0, 'bare', houses, ANCHOR, ground));
    expect(placed.units).toEqual([
      { id: 'u1', kind: 'building', seat: 0, houseType: 'hq', set: 'viking', ...ANCHOR },
    ]);
    const bared = done(
      setKit(
        done(placeStart(scriptOf([]), 0, 'rich', houses, ANCHOR, ground)),
        0,
        'bare',
        ground,
        isHeadquarters,
      ),
    );
    expect(bared.units).toEqual(placed.units);
    const start = startIn(bared);
    expect(start === null ? null : kitOf(start)).toBe('bare');
  });

  it("„Brak” takes away every headquarters of the seat with its stock and keeps the seat's other units", () => {
    const second: Unit = { ...HQ, id: 'u8', hx: 150, stock: [{ good: 'wood', amount: 5 }] };
    const marriedTo = person('u9', 101, 100, { home: 'u1' });
    const none = removeStart(scriptOf([HQ, second, marriedTo, ...units.slice(1)]), 0, isHeadquarters);
    expect(none.units.map((unit) => unit.id)).toEqual(['u9', 'u3', 'u4', 'u5', 'u6', 'u2', 'u7']);
    // The person's home in the headquarters goes with it.
    expect(none.units[0]).toEqual(person('u9', 101, 100));
    expect(startIn(none)).toBeNull();
  });
});

describe('a unit no start holds', () => {
  it('stays as it is through a placed, a moved and a copied start: the first two name it in their refusal', () => {
    const grouped = person('u9', 51, 51, { group: 'gp1' });
    // A start of seat 0 whose headquarters would move onto the grouped person's node.
    const script = scriptOf([HQ, grouped]);
    expect(moveStart(script, 0, { hx: 50, hy: 51 }, ground, isHeadquarters)).toEqual({
      refused: 'taken',
      by: grouped,
    });
    const empty = scriptOf([grouped]);
    expect(placeStart(empty, 0, 'modest', houses, { hx: 50, hy: 51 }, ground)).toEqual({
      refused: 'taken',
      by: grouped,
    });
    // Seat 1's start takes a copy of seat 0's second hall onto its own grouped person.
    const hall: Unit = { ...HQ, id: 'u2', hx: 110 };
    const theirs = { ...person('u8', 160, 150, { group: 'gp2' }), seat: 1 } as Unit;
    const other: Unit = { ...HQ, id: 'u3', hx: 150, hy: 150, seat: 1 };
    const vikings = playersScript({
      seats: [seatRow(0, 'blue'), seatRow(1, 'red')],
      units: [HQ, hall, other, theirs],
    });
    const copied = copyStart(vikings, 0, houses, () => ground, isHeadquarters);
    // The copied hall stands beside it instead.
    if ('refused' in copied) throw new Error('the copy is refused');
    expect(copied.script.units.find((unit) => unit.id === 'u8')).toEqual(theirs);
    const copiedHall = copied.placed.find((unit) => unit.seat === 1 && unit.kind === 'building');
    expect(copiedHall === undefined ? null : [copiedHall.hx, copiedHall.hy]).not.toEqual([160, 150]);
  });
});

describe("a start's stock", () => {
  it('sets a good by count, and a row leaves at 0', () => {
    const script = done(placeStart(scriptOf([]), 0, 'modest', houses, ANCHOR, ground));
    const id = script.units[0]?.id ?? 'u0';
    const stocked = setStock(setStock(script, id, 'wood', 0), id, 'iron', 5);
    const stock = stocked.units[0];
    expect(stock?.kind === 'building' && stock.stock?.map((row) => row.good)).toEqual([
      'food_simple',
      'mud',
      'stone',
      'wheat',
      'holy_oil',
      'iron',
    ]);
  });
});
