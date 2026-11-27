import { MAX_LONG_LIST_ENTRIES, type ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import {
  joinedStart,
  type OwnedChange,
  type OwnedUnit,
  placeOwned,
  restandOwned,
  setJob,
  setOwner,
} from '../../src/objects/owned.js';
import { START_SURROUNDINGS_HEXES } from '../../src/players/kits.js';
import { startOf } from '../../src/players/start-units.js';
import { playersScript, seatRow } from '../fixtures/players.js';
import { testGround } from '../fixtures/start-ground.js';

type Unit = ScriptDocument['units'][number];

const isHeadquarters = (house: string) => house === 'hq';
const SIZE = 200;
const ground = testGround(SIZE, SIZE);
const HQ: Unit = { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, house: 'hq', level: 0 };
const woman = (
  id: Unit['id'],
  hx: number,
  hy: number,
  seat: Unit['seat'] = 0,
): Extract<Unit, { kind: 'person' }> => ({
  id,
  kind: 'person',
  hx,
  hy,
  seat,
  tribe: 'viking',
  job: 'woman',
});
const scriptOf = (units: readonly Unit[]) =>
  playersScript({ seats: [seatRow(0, 'blue'), seatRow(1, 'red', { tribe: 'frank' })], units });
const done = (change: OwnedChange | null): ScriptDocument => {
  if (change === null || 'refused' in change)
    throw new Error(`the edit was refused: ${JSON.stringify(change)}`);
  return change.script;
};
/** The test's ships are those of type `ship_small`. */
const sails = (vehicle: string) => vehicle === 'ship_small';
const startAt = (script: ScriptDocument, at: { readonly hx: number; readonly hy: number }, seat = 0) =>
  joinedStart(script, seat, at, isHeadquarters, SIZE, SIZE);
/** A building of the test ground placed for `seat` on `at`, from the start it joins there. */
const placeHouse = (script: ScriptDocument, at: { readonly hx: number; readonly hy: number }, seat = 0) =>
  placeOwned(
    script,
    { kind: 'building', seat, house: 'hq', level: 0 },
    at,
    ground,
    startAt(script, at, seat),
    sails,
  );

describe('placing an owned unit', () => {
  it('makes a person placed for a seat a unit of that seat on the very node, under a new id', () => {
    const script = scriptOf([HQ]);
    const at = { hx: 40, hy: 40 };
    const person = { kind: 'person', seat: 1, tribe: 'frank', job: 'woman' } as const;
    const next = done(placeOwned(script, person, at, ground, startAt(script, at, 1), sails));
    expect(next.units).toEqual([HQ, { ...person, id: 'u2', ...at }]);
  });

  it('makes a unit placed within a start a unit of that start, and one outside it not', () => {
    const script = scriptOf([HQ]);
    const inside = { hx: 100, hy: 100 + START_SURROUNDINGS_HEXES - 1 };
    const outside = { hx: 100, hy: 100 + START_SURROUNDINGS_HEXES + 2 };
    const person = { kind: 'person', seat: 0, tribe: 'viking', job: 'woman' } as const;
    const near = done(placeOwned(script, person, inside, ground, startAt(script, inside), sails));
    expect(startOf(near, 0, isHeadquarters, SIZE, SIZE)?.units.map((unit) => unit.id)).toEqual(['u1', 'u2']);
    const far = done(placeOwned(script, person, outside, ground, startAt(script, outside), sails));
    expect(startOf(far, 0, isHeadquarters, SIZE, SIZE)).toMatchObject({ units: [HQ], outside: 1 });
    // Another seat's start takes no unit of this seat.
    expect(startAt(script, inside, 1)).toBeNull();
  });

  it("pushes a unit of the start it joins from under a building's walls, and refuses over any other, named", () => {
    const own = woman('u2', 121, 100);
    const stranger = woman('u3', 61, 60, 1);
    const outsider = woman('u4', 31, 20);
    const script = scriptOf([HQ, own, stranger, outsider]);
    const pushed = placeHouse(script, { hx: 120, hy: 100 });
    if (!('script' in pushed)) throw new Error('the building was refused');
    const [building, moved] = pushed.placed;
    expect(building).toMatchObject({ kind: 'building', hx: 120, hy: 100, id: 'u5' });
    expect(moved).toMatchObject({ id: 'u2' });
    expect(moved?.hx === own.hx && moved.hy === own.hy).toBe(false);
    expect(placeHouse(script, { hx: 60, hy: 60 })).toEqual({ refused: 'taken', by: stranger });
    // The seat's own unit outside its start stands as any other.
    expect(placeHouse(script, { hx: 30, hy: 20 })).toEqual({ refused: 'taken', by: outsider });
  });

  it('refuses a node the ground does not take, and refuses once the ids or the list run out', () => {
    const shut = testGround(SIZE, SIZE, [{ hx: 10, hy: 10 }]);
    const person = { kind: 'person', seat: 0, tribe: 'viking', job: 'woman' } as const;
    expect(placeOwned(scriptOf([]), person, { hx: 10, hy: 10 }, shut, null, sails)).toEqual({
      refused: 'noRoom',
    });
    expect(placeOwned(scriptOf([]), person, { hx: SIZE, hy: 0 }, ground, null, sails)).toEqual({
      refused: 'noRoom',
    });
    // A script at the format's cap of units takes no more.
    const full = Array.from({ length: MAX_LONG_LIST_ENTRIES }, (_, at) =>
      woman(`u${at + 1}`, at % SIZE, 199),
    );
    expect(placeOwned(scriptOf(full), person, { hx: 5, hy: 5 }, ground, null, sails)).toEqual({
      refused: 'unitsFull',
    });
    const last = woman('u999999999', 1, 1);
    expect(placeOwned(scriptOf([last]), person, { hx: 5, hy: 5 }, ground, null, sails)).toEqual({
      refused: 'noFreeId',
    });
  });

  it('sails a ship only on water and drives a cart only on land', () => {
    const water = [{ hx: 50, hy: 50 }];
    const wet = testGround(SIZE, SIZE, [], water);
    const ship = { kind: 'vehicle', seat: 0, tribe: 'viking', vehicle: 'ship_small' } as const;
    const cart = { ...ship, vehicle: 'handcart' };
    const sea = { hx: 50, hy: 50 };
    const land = { hx: 52, hy: 50 };
    expect(done(placeOwned(scriptOf([]), ship, sea, wet, null, sails)).units).toHaveLength(1);
    expect(placeOwned(scriptOf([]), ship, land, wet, null, sails)).toEqual({ refused: 'waterOnly' });
    expect(placeOwned(scriptOf([]), cart, sea, wet, null, sails)).toEqual({ refused: 'landOnly' });
    expect(done(placeOwned(scriptOf([]), cart, land, wet, null, sails)).units).toHaveLength(1);
  });
});

describe('editing an owned unit', () => {
  const home: Unit = { id: 'u2', kind: 'building', hx: 60, hy: 60, seat: 0, house: 'hq', level: 0 };
  const settler: Unit = {
    ...woman('u3', 40, 40),
    attachedTo: ['u2'],
    experience: [{ track: 72, amount: 5 }],
    gathers: 'wood',
  };

  it('moves a unit with every field it holds, links by id kept', () => {
    const script = scriptOf([HQ, home, settler]);
    const moved = { ...settler, hx: 44, hy: 40 } as OwnedUnit;
    const next = done(restandOwned(script, moved, ground, null, sails));
    expect(next.units).toEqual([HQ, home, moved]);
    const building = { ...home, hx: 64, hy: 64 } as OwnedUnit;
    expect(done(restandOwned(script, building, ground, null, sails)).units[1]).toEqual(building);
  });

  it('refuses a move onto another unit, naming it, and says nothing of a unit the map lacks', () => {
    const script = scriptOf([HQ, home, settler]);
    expect(restandOwned(script, { ...settler, hx: 60, hy: 60 } as OwnedUnit, ground, null, sails)).toEqual({
      refused: 'taken',
      by: home,
    });
    expect(restandOwned(script, woman('u9', 1, 1) as OwnedUnit, ground, null, sails)).toBeNull();
  });

  it('gives a unit another owner and a person another trade, every other field kept', () => {
    const script = scriptOf([home, settler]);
    expect(setOwner(script, 'u3', 1).units[1]).toEqual({ ...settler, seat: 1 });
    expect(setOwner(script, 'u3', 0)).toBe(script);
    expect(setJob(script, 'u3', 'woodcutter').units[1]).toEqual({ ...settler, job: 'woodcutter' });
    expect(setJob(script, 'u2', 'woodcutter')).toBe(script);
    const wild: Unit = { ...home, seat: 'wild' };
    expect(setOwner(scriptOf([wild]), 'u2', 0).units[0]).toEqual({ ...home, seat: 0 });
  });
});
