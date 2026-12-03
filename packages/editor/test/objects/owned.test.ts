import { MILITARY_ROW_SPACING } from '@open-northland/data';
import { MAX_LONG_LIST_ENTRIES, type ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  formationCells,
  joinedStart,
  type OwnedChange,
  type OwnedScope,
  type OwnedUnit,
  ownedRefusal,
  placeOwned,
  placePeople,
  restandOwned,
  setJob,
  setOwner,
  startReach,
  unitsNear,
} from '../../src/objects/owned.js';
import { START_SURROUNDINGS_HEXES } from '../../src/players/kits.js';
import type { StartGround } from '../../src/players/placing.js';
import { startOf } from '../../src/players/start-units.js';
import { PEOPLE } from '../fixtures/people.js';
import { playersScript, seatRow } from '../fixtures/players.js';
import { testGround } from '../fixtures/start-ground.js';

type Unit = ScriptDocument['units'][number];

const isHeadquarters = ({ houseType }: { readonly houseType: string }) => houseType === 'hq';
const HOLDS_ANY = { holds: () => true, takesBody: () => true, people: PEOPLE };
const SIZE = 200;
const ground = testGround(SIZE, SIZE);
const HQ: Unit = { id: 'u1', kind: 'building', hx: 100, hy: 100, seat: 0, houseType: 'hq', set: 'viking' };
const woman = (id: Unit['id'], hx: number, hy: number, seat = 0): Extract<Unit, { kind: 'person' }> => ({
  id,
  kind: 'person',
  hx,
  hy,
  seat,
  profession: 'civilian',
  sex: 'female',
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
type Node = { readonly hx: number; readonly hy: number };
const startAt = (script: ScriptDocument, at: Node, seat = 0) =>
  joinedStart(startReach(script, seat, isHeadquarters, SIZE, SIZE), at);
/** What an edit of a unit of `seat` on `at` reads: `on`, the start it joins there, the units near. */
const scopeAt = (script: ScriptDocument, at: Node, seat = 0, on: StartGround = ground): OwnedScope => ({
  ground: on,
  start: startAt(script, at, seat),
  sails,
  near: unitsNear(script.units),
});
/** A scope of no start. */
const outside = (script: ScriptDocument, on: StartGround = ground): OwnedScope => ({
  ground: on,
  start: null,
  sails,
  near: unitsNear(script.units),
});
/** A building of the test ground placed for `seat` on `at`, from the start it joins there. */
const placeHouse = (script: ScriptDocument, at: Node, seat = 0) =>
  placeOwned(
    script,
    { kind: 'building', seat, houseType: 'hq', set: 'viking' },
    at,
    scopeAt(script, at, seat),
  );

describe('placing an owned unit', () => {
  it('makes a person placed for a seat a unit of that seat on the very node, under a new id', () => {
    const script = scriptOf([HQ]);
    const at = { hx: 40, hy: 40 };
    const person = { kind: 'person', seat: 1, profession: 'civilian', sex: 'female' } as const;
    const next = done(placeOwned(script, person, at, scopeAt(script, at, 1)));
    expect(next.units).toEqual([HQ, { ...person, id: 'u2', ...at }]);
  });

  it('makes a unit placed within a start a unit of that start, and one outside it not', () => {
    const script = scriptOf([HQ]);
    const inside = { hx: 100, hy: 100 + START_SURROUNDINGS_HEXES - 1 };
    const away = { hx: 100, hy: 100 + START_SURROUNDINGS_HEXES + 2 };
    const person = { kind: 'person', seat: 0, profession: 'civilian', sex: 'female' } as const;
    const near = done(placeOwned(script, person, inside, scopeAt(script, inside)));
    expect(startOf(near, 0, isHeadquarters, SIZE, SIZE)?.units.map((unit) => unit.id)).toEqual(['u1', 'u2']);
    const far = done(placeOwned(script, person, away, scopeAt(script, away)));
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
    const person = { kind: 'person', seat: 0, profession: 'civilian', sex: 'female' } as const;
    expect(placeOwned(scriptOf([]), person, { hx: 10, hy: 10 }, outside(scriptOf([]), shut))).toEqual({
      refused: 'noRoom',
    });
    expect(placeOwned(scriptOf([]), person, { hx: SIZE, hy: 0 }, outside(scriptOf([])))).toEqual({
      refused: 'noRoom',
    });
    // A script at the format's cap of units takes no more.
    const full = Array.from({ length: MAX_LONG_LIST_ENTRIES }, (_, at) =>
      woman(`u${at + 1}`, at % SIZE, 199),
    );
    expect(placeOwned(scriptOf(full), person, { hx: 5, hy: 5 }, outside(scriptOf([])))).toEqual({
      refused: 'unitsFull',
    });
    const last = woman('u999999999', 1, 1);
    expect(placeOwned(scriptOf([last]), person, { hx: 5, hy: 5 }, outside(scriptOf([last])))).toEqual({
      refused: 'noFreeId',
    });
  });

  it("lays a squad in the game's ranks over the dragged rectangle, from the node pressed", () => {
    const from = { hx: 4, hy: 8 };
    const to = { hx: 2, hy: 8 + 2 * MILITARY_ROW_SPACING + 1 };
    expect(formationCells(from, to)).toEqual(
      [8, 8 + MILITARY_ROW_SPACING, 8 + 2 * MILITARY_ROW_SPACING].flatMap((hy) =>
        [4, 3, 2].map((hx) => ({ hx, hy })),
      ),
    );
    expect(formationCells(from, from)).toEqual([from]);
  });

  it('places a squad as one edit under new ids, every one a person stands alone on, past the cap none', () => {
    const script = scriptOf([HQ]);
    const soldier = {
      kind: 'person',
      seat: 0,
      profession: 'soldier',
      equipment: { weapon: 'sword_short', armor: 'armor_chain' },
    } as const;
    const cells = formationCells({ hx: 20, hy: 20 }, { hx: 21, hy: 22 });
    // Each node of a squad stands its person beside the ones laid before him, so one trial per node holds.
    let one = script;
    for (const at of cells) {
      expect(ownedRefusal({ ...soldier, id: 'u99', ...at }, null, outside(one))).toBeNull();
      one = done(placeOwned(one, soldier, at, outside(one)));
    }
    const laid = placePeople(script, soldier, cells);
    if ('refused' in laid) throw new Error('the squad was refused');
    expect(laid.script.units).toEqual(one.units);
    expect(laid.placed.map((unit) => unit.id)).toEqual(['u2', 'u3', 'u4', 'u5']);
    const full = Array.from({ length: MAX_LONG_LIST_ENTRIES - 1 }, (_, at) =>
      woman(`u${at + 1}`, at % SIZE, 199),
    );
    expect(placePeople(scriptOf(full), soldier, cells)).toEqual({ refused: 'unitsFull' });
  });

  it('sails a ship only on water and drives a cart only on land', () => {
    const water = [{ hx: 50, hy: 50 }];
    const wet = testGround(SIZE, SIZE, [], water);
    const ship = { kind: 'vehicle', seat: 0, vehicleType: 'ship_small' } as const;
    const cart = { ...ship, vehicleType: 'handcart' };
    const sea = { hx: 50, hy: 50 };
    const land = { hx: 52, hy: 50 };
    expect(done(placeOwned(scriptOf([]), ship, sea, outside(scriptOf([]), wet))).units).toHaveLength(1);
    expect(placeOwned(scriptOf([]), ship, land, outside(scriptOf([]), wet))).toEqual({
      refused: 'waterOnly',
    });
    expect(placeOwned(scriptOf([]), cart, sea, outside(scriptOf([]), wet))).toEqual({ refused: 'landOnly' });
    expect(done(placeOwned(scriptOf([]), cart, land, outside(scriptOf([]), wet))).units).toHaveLength(1);
  });
});

describe('editing an owned unit', () => {
  const home: Unit = { id: 'u2', kind: 'building', hx: 60, hy: 60, seat: 0, houseType: 'hq', set: 'viking' };
  const settler: Unit = {
    ...woman('u3', 40, 40),
    home: 'u2',
    experience: [{ track: 'fight', amount: 5 }],
    gathers: 'wood',
  };

  it('moves a unit with every field it holds, links by id kept', () => {
    const script = scriptOf([HQ, home, settler]);
    const moved = { ...settler, hx: 44, hy: 40 } as OwnedUnit;
    const next = done(restandOwned(script, moved, outside(script)));
    expect(next.units).toEqual([HQ, home, moved]);
    const building = { ...home, hx: 64, hy: 64 } as OwnedUnit;
    expect(done(restandOwned(script, building, outside(script))).units[1]).toEqual(building);
  });

  it('refuses a move onto another unit, naming it, and says nothing of a unit the map lacks', () => {
    const script = scriptOf([HQ, home, settler]);
    expect(restandOwned(script, { ...settler, hx: 60, hy: 60 } as OwnedUnit, outside(script))).toEqual({
      refused: 'taken',
      by: home,
    });
    expect(restandOwned(script, woman('u9', 1, 1) as OwnedUnit, outside(script))).toBeNull();
  });

  it('gives a unit another owner and a person another trade, every other field kept', () => {
    const script = scriptOf([home, settler]);
    // Seat 1 is of another people, so the settler names the one she stays of, and drops it back home.
    const given = setOwner(script, new Set(['u3'] as const), 1);
    expect(given.units[1]).toEqual({ ...settler, seat: 1, tribe: 'viking' });
    expect(setOwner(given, new Set(['u3'] as const), 0).units[1]).toEqual(settler);
    expect(setOwner(script, new Set(['u3'] as const), 0)).toBe(script);
    const { sex: _, ...man } = settler;
    expect(setJob(script, 'u3', 'woodcutter', HOLDS_ANY).units[1]).toEqual({
      ...man,
      profession: 'woodcutter',
    });
    expect(setJob(script, 'u3', 'woman', HOLDS_ANY)).toBe(script);
    expect(setJob(script, 'u2', 'woodcutter', HOLDS_ANY)).toBe(script);
    // A soldier's class is written as the weapon that gives it, and a job nobody is played as is none.
    expect(setJob(script, 'u3', 'soldier_bow_long', HOLDS_ANY).units[1]).toEqual({
      ...man,
      profession: 'soldier',
      equipment: { weapon: 'bow_long' },
    });
    expect(setJob(script, 'u3', 'adult_animal', HOLDS_ANY)).toBe(script);
    // A man of no people takes no trade: he has no people either.
    const noPeople = scriptOf([{ id: 'u3', kind: 'person', hx: 40, hy: 40, seat: 0, noPeople: true }]);
    expect(setJob(noPeople, 'u3', 'woodcutter', HOLDS_ANY)).toBe(noPeople);
  });

  it('breaks the crew ties another owner leaves across two owners, in the same edit', () => {
    const ship: Unit = {
      id: 'u5',
      kind: 'vehicle',
      hx: 10,
      hy: 10,
      seat: 0,
      vehicleType: 'ship_small',
    };
    const sailor = { ...woman('u6', 12, 10), crews: { vehicle: 'u5' as const, inside: true } };
    const stranger = { ...woman('u7', 14, 10, 1), crews: { vehicle: 'u5' as const } };
    const script = scriptOf([ship, sailor, stranger]);
    // Given to player 1, the ship keeps the crewman of player 1 and loses the one of player 0.
    const given = setOwner(script, new Set(['u5'] as const), 1);
    const viking = { tribe: 'viking' };
    expect(given.units).toEqual([{ ...ship, seat: 1, ...viking }, woman('u6', 12, 10), stranger]);
    // A crewman given to another player than the ship's leaves its place in the crew.
    expect(setOwner(script, new Set(['u6'] as const), 1).units[1]).toEqual({
      ...woman('u6', 12, 10, 1),
      ...viking,
    });
    expect(setOwner(script, new Set(['u7'] as const), 0).units[2]).toEqual({
      ...stranger,
      seat: 0,
      tribe: 'frank',
    });
    // Given to player 1 together, the ship and its crewman of player 0 stay one crew.
    expect(setOwner(script, new Set(['u5', 'u6'] as const), 1).units).toEqual([
      { ...ship, seat: 1, ...viking },
      { ...sailor, seat: 1, ...viking },
      stranger,
    ]);
  });
});

describe('the units near a node', () => {
  it('give each trial the units that can be in its way, and a trial says what the edit would', () => {
    const near = woman('u2', 41, 40);
    const far = woman('u3', 180, 180);
    const script = scriptOf([near, far]);
    const units = unitsNear(script.units);
    expect(units({ hx: 40, hy: 40 }).map((unit) => unit.id)).toEqual(['u2']);
    const house = {
      id: 'u0',
      kind: 'building',
      seat: 0,
      houseType: 'hq',
      set: 'viking',
      hx: 40,
      hy: 40,
    } as const;
    expect(ownedRefusal(house, null, outside(script))).toEqual({ refused: 'taken', by: near });
    // The unit that moves leaves its own node.
    expect(ownedRefusal({ ...near, hx: 42 }, 'u2', outside(script))).toBeNull();
    expect(
      placeOwned(
        script,
        { kind: 'building', seat: 0, houseType: 'hq', set: 'viking' },
        house,
        outside(script),
      ),
    ).toEqual({
      refused: 'taken',
      by: near,
    });
    expect(ownedRefusal({ ...house, hx: 100 }, null, outside(script))).toBeNull();
  });
});
