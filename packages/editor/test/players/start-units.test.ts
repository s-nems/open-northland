import type { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { KITS } from '../../src/players/kits.js';
import { offsetNode } from '../../src/players/placing.js';
import {
  type HouseOf,
  kitOf,
  moveStart,
  placeStart,
  setKit,
  setPeople,
  setStock,
} from '../../src/players/start-units.js';
import { playersScript, seatRow } from '../fixtures/players.js';
import { testGround } from '../fixtures/start-ground.js';

type Unit = ScriptDocument['units'][number];

const isHeadquarters = (house: string) => house === 'hq' || house === 'frank hq';
const houses: HouseOf = {
  headquarters: (tribe) => ({ house: tribe === 'frank' ? 'frank hq' : 'hq', level: 0 }),
  forTribe: (house, level, tribe) =>
    house === 'barracks' && tribe === 'frank'
      ? undefined
      : { house: tribe === 'frank' ? `frank ${house}` : house, level },
};
/** A map wide enough for the rich kit's farthest people, open everywhere. */
const ground = testGround(200, 200);
const ANCHOR = { hx: 100, hy: 100 };

const scriptOf = (units: readonly Unit[], fields: Readonly<Record<string, unknown>> = {}) =>
  playersScript({ seats: [seatRow(0, 'blue'), seatRow(1, 'red', { tribe: 'frank' })], units, ...fields });
const placedScript = (change: ReturnType<typeof placeStart>): ScriptDocument => {
  if (change === null || 'refused' in change) throw new Error('the start was placed');
  return change.script;
};
const nodesOf = (units: readonly Unit[]) => units.map(({ hx, hy }) => ({ hx, hy }));

describe('placing a start', () => {
  it("puts the kit's headquarters on the anchor with the kit's stock and each person at its offset", () => {
    const script = placedScript(placeStart(scriptOf([]), 0, 'usual', houses, ANCHOR, ground));
    const [headquarters, ...people] = script.units;
    expect(headquarters).toMatchObject({ kind: 'building', house: 'hq', seat: 0, ...ANCHOR });
    expect(headquarters?.kind === 'building' && headquarters.stock).toEqual(KITS.usual.stock);
    expect(nodesOf(people)).toEqual(KITS.usual.people.map(({ at }) => offsetNode(ANCHOR, at)));
    expect(kitOf(script, 0, isHeadquarters)).toBe('usual');
  });

  it('a person whose node another of the kit took stands on the nearest free node', () => {
    // The rich kit stands several soldiers on one node: each but the first moves off it.
    const script = placedScript(placeStart(scriptOf([]), 0, 'rich', houses, ANCHOR, ground));
    const nodes = nodesOf(script.units).map(({ hx, hy }) => `${hx},${hy}`);
    expect(new Set(nodes).size).toBe(nodes.length);
  });

  it('a start is refused once the unit ids run out', () => {
    const last: Unit = { id: 'u999999999', kind: 'signpost', hx: 1, hy: 1, seat: 1 };
    expect(placeStart(scriptOf([last]), 0, 'modest', houses, ANCHOR, ground)).toEqual({
      refused: 'noFreeId',
    });
  });
});

describe('moving a start', () => {
  it("moves a people-only start's units together, each by the start's offset", () => {
    const units: Unit[] = [
      { id: 'u1', kind: 'person', hx: 10, hy: 10, seat: 0, tribe: 'viking', job: 'woman' },
      { id: 'u2', kind: 'person', hx: 11, hy: 11, seat: 0, tribe: 'viking', job: 'scout' },
      { id: 'u3', kind: 'person', hx: 12, hy: 10, seat: 1, tribe: 'frank', job: 'woman' },
    ];
    const change = moveStart(scriptOf(units), 0, { hx: 30, hy: 21 }, ground, isHeadquarters);
    if ('refused' in change) throw new Error('the start moves');
    expect(nodesOf(change.script.units)).toEqual([
      { hx: 30, hy: 21 },
      { hx: 32, hy: 22 },
      { hx: 12, hy: 10 },
    ]);
    expect(change.placed.map((unit) => unit.id)).toEqual(['u1', 'u2']);
  });
});

describe("a start's kit and contents", () => {
  const start = (): ScriptDocument => {
    const placed = placedScript(placeStart(scriptOf([]), 0, 'modest', houses, ANCHOR, ground));
    const cart: Unit = {
      id: 'u90',
      kind: 'vehicle',
      hx: 90,
      hy: 90,
      seat: 0,
      tribe: 'viking',
      vehicle: 'oxcart',
    };
    return { ...placed, units: [...placed.units, cart] };
  };

  it("another kit replaces the people and the stock, keeps the headquarters and the seat's vehicles", () => {
    const script = start();
    const change = setKit(script, 0, 'usual', houses, ground, isHeadquarters);
    if (change === null || 'refused' in change) throw new Error('the kit changes');
    expect(kitOf(change.script, 0, isHeadquarters)).toBe('usual');
    expect(change.script.units.find((unit) => unit.id === 'u1')).toMatchObject({
      kind: 'building',
      ...ANCHOR,
    });
    expect(change.script.units.some((unit) => unit.id === 'u90')).toBe(true);
    expect(change.script.units.filter((unit) => unit.kind === 'person')).toHaveLength(
      KITS.usual.people.length,
    );
  });

  it('people of a trade come and go by count, and a stock row leaves at 0; then the start reads changed by hand', () => {
    const script = start();
    const more = setPeople(script, 0, 'builder', 2, ground, isHeadquarters);
    if ('refused' in more) throw new Error('builders join');
    const builders = more.script.units.filter((unit) => unit.kind === 'person' && unit.job === 'builder');
    expect(builders).toHaveLength(2);
    expect(kitOf(more.script, 0, isHeadquarters)).toBeNull();
    const fewer = setPeople(more.script, 0, 'woman', 1, ground, isHeadquarters);
    if ('refused' in fewer) throw new Error('women leave');
    expect(fewer.script.units.filter((unit) => unit.kind === 'person' && unit.job === 'woman')).toHaveLength(
      1,
    );
    const stocked = setStock(setStock(script, 'u1', 'wood', 0), 'u1', 'iron', 5);
    const stock = stocked.units.find((unit) => unit.id === 'u1');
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
