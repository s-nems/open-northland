import type { ScriptDocument } from '@open-northland/map-format';
import { nodeOfPosition, positionOfNode, type WorldSnapshot } from '@open-northland/sim';
import { positionOf } from '@open-northland/world/game/snapshot/index';
import { describe, expect, it } from 'vitest';
import { drawUnitEdits, joinUnits, type PlacedUnits } from '../../../../src/editor/view/world/unit-edits.js';

type Unit = ScriptDocument['units'][number];
type Entity = WorldSnapshot['entities'][number];

const HOME = 5;
const HUT = 7;
const HOUSE: Unit = { id: 'u1', kind: 'building', hx: 10, hy: 10, seat: 0, houseType: 'home', set: 'viking' };
const HUT_UNIT: Unit = {
  id: 'u2',
  kind: 'building',
  hx: 20,
  hy: 12,
  seat: 1,
  houseType: 'hut',
  set: 'viking',
};
const WOMAN: Unit = {
  id: 'u3',
  kind: 'person',
  hx: 14,
  hy: 11,
  seat: 0,
  profession: 'civilian',
  sex: 'female',
};
const BOAR: Unit = { id: 'u4', kind: 'animal', hx: 30, hy: 30, seat: 'wild', species: 'boars' };
/** How far a walker went in the world's first tick, in fixed-point tile units: a sixteenth of a tile. */
const FIRST_STEP = 4096;
/** A goods heap no unit places. */
const HEAP: Entity = { id: 9, components: { Position: positionOfNode(2, 2), Stockpile: { amounts: [] } } };

function building(id: number, unit: Unit, type: number): Entity {
  return {
    id,
    components: {
      Position: positionOfNode(unit.hx, unit.hy),
      Building: { buildingType: type, built: 1, level: 0 },
      Owner: { player: unit.seat },
    },
  };
}

/** The world built from {@link UNITS}: each unit on its node, as the world spawns them. */
const BUILT: WorldSnapshot = {
  tick: 1,
  events: [],
  entities: [
    building(1, HOUSE, HOME),
    building(2, HUT_UNIT, HUT),
    {
      id: 3,
      components: {
        Position: positionOfNode(WOMAN.hx, WOMAN.hy),
        Settler: { tribe: 1, jobType: 2 },
        Person: { person: true },
        Owner: { player: 0 },
      },
    },
    {
      id: 4,
      components: {
        Position: {
          x: positionOfNode(BOAR.hx, BOAR.hy).x + FIRST_STEP,
          y: positionOfNode(BOAR.hx, BOAR.hy).y,
        },
        Settler: { tribe: 30 },
        PathFollow: { towardX: positionOfNode(32, 30).x, towardY: positionOfNode(32, 30).y },
      },
    },
    HEAP,
  ],
};
const UNITS: readonly Unit[] = [HOUSE, HUT_UNIT, WOMAN, BOAR];
const SEATS: PlacedUnits['seats'] = [
  { seat: 0, control: 'human', tribe: 'viking', color: 'blue' },
  { seat: 1, control: 'computer', tribe: 'viking', color: 'red' },
];
/** The documents that place `units` for the fixture's two viking seats, or for `seats`. */
const scriptOf = (units: readonly Unit[], seats: PlacedUnits['seats'] = SEATS): PlacedUnits => ({
  units: [...units],
  seats,
});

/** The node each entity of `snapshot` stands on, by id. */
const nodes = (snapshot: WorldSnapshot) =>
  Object.fromEntries(
    snapshot.entities.map((entity) => {
      const at = positionOf(entity, snapshot.tick);
      return [entity.id, at === undefined ? null : nodeOfPosition(at.x, at.y)];
    }),
  );

const ids = (snapshot: WorldSnapshot) => snapshot.entities.map((entity) => entity.id);

describe('the unit edits drawn over a built world', () => {
  it('draws a building at the hit points the condition the documents gave it starts with', () => {
    const pool = 3000;
    const healthy: WorldSnapshot = {
      ...BUILT,
      entities: BUILT.entities.map((entity) =>
        entity.id === 1
          ? { ...entity, components: { ...entity.components, Health: { hitpoints: pool, max: pool } } }
          : entity,
      ),
    };
    const join = joinUnits(healthy, scriptOf(UNITS));
    const hurt = [{ ...HOUSE, conditionPct: 40 }, HUT_UNIT, WOMAN, BOAR];
    const { snapshot, edited } = drawUnitEdits(join, scriptOf(hurt));
    expect(snapshot.entities.find((entity) => entity.id === 1)?.components.Health).toEqual({
      hitpoints: 1200,
      max: pool,
    });
    expect([...edited]).toEqual(['u1']);
    expect(drawUnitEdits(join, scriptOf(UNITS)).snapshot).toBe(healthy);
  });

  it('stands a moved unit on its new node under its id, walking the same way, and nothing else', () => {
    const join = joinUnits(BUILT, scriptOf(UNITS));
    const moved = [{ ...HOUSE, hx: 12, hy: 11 }, HUT_UNIT, WOMAN, { ...BOAR, hx: 34 }];
    const { snapshot, edited } = drawUnitEdits(join, scriptOf(moved));
    expect(nodes(snapshot)).toMatchObject({
      1: { hx: 12, hy: 11 },
      2: { hx: 20, hy: 12 },
      4: { hx: 34, hy: 30 },
    });
    const boar = snapshot.entities.find((entity) => entity.id === 4);
    expect(boar?.components.Position).toEqual({
      x: positionOfNode(34, 30).x + FIRST_STEP,
      y: positionOfNode(34, 30).y,
    });
    expect(boar?.components.PathFollow).toEqual({
      towardX: positionOfNode(36, 30).x,
      towardY: positionOfNode(36, 30).y,
    });
    expect([...edited]).toEqual(['u1', 'u4']);
    expect(snapshot.entities[1]).toBe(BUILT.entities[1]);
    expect(snapshot.entities.at(-1)).toBe(HEAP);
  });

  it('takes a deleted unit away and gives a unit its new owner', () => {
    const join = joinUnits(BUILT, scriptOf(UNITS));
    const { snapshot, edited } = drawUnitEdits(join, scriptOf([{ ...HOUSE, seat: 3 }, WOMAN, BOAR]));
    expect(ids(snapshot)).toEqual([1, 3, 4, 9]);
    expect(snapshot.entities[0]?.components.Owner).toEqual({ player: 3 });
    expect([...edited]).toEqual(['u1']);
  });

  it('stands a person who names no people as one of her seat’s new people the world placed', () => {
    const frankTribe = 2;
    // A Frankish woman of the other seat, who names her people since her seat is a viking's.
    const frank: Unit = { ...WOMAN, id: 'u5', hx: 40, hy: 40, seat: 1, tribe: 'frank' };
    const built: WorldSnapshot = {
      ...BUILT,
      entities: [
        ...BUILT.entities.filter((entity) => entity !== HEAP),
        {
          id: 5,
          components: {
            Position: positionOfNode(frank.hx, frank.hy),
            Settler: { tribe: frankTribe, jobType: 2 },
            Person: { person: true },
            Owner: { player: 1 },
          },
        },
        HEAP,
      ],
    };
    const units = [...UNITS, frank];
    const join = joinUnits(built, scriptOf(units));
    const [first, second] = SEATS;
    if (first === undefined || second === undefined) throw new Error('the fixture has two seats');
    const { snapshot, edited } = drawUnitEdits(join, scriptOf(units, [{ ...first, tribe: 'frank' }, second]));
    expect([...edited]).toEqual(['u3']);
    const woman = snapshot.entities.find((entity) => entity.id === 3);
    expect(woman?.components.Settler).toEqual({ tribe: frankTribe, jobType: 2 });
    expect(woman?.components.Owner).toEqual({ player: 0 });
    expect(nodes(snapshot)[3]).toEqual({ hx: WOMAN.hx, hy: WOMAN.hy });
    expect(drawUnitEdits(join, scriptOf(units)).snapshot).toBe(built);
  });

  it('stands an added unit as one of its look the world placed, under an id above all, with its own owner', () => {
    const join = joinUnits(BUILT, scriptOf(UNITS));
    const copy: Unit = { ...HOUSE, id: 'u9', hx: 40, hy: 40, seat: 2 };
    const { snapshot, edited } = drawUnitEdits(join, scriptOf([...UNITS, copy]));
    expect(ids(snapshot)).toEqual([1, 2, 3, 4, 9, 10]);
    const added = snapshot.entities.at(-1);
    expect(added?.components.Building).toEqual(BUILT.entities[0]?.components.Building);
    expect(added?.components.Owner).toEqual({ player: 2 });
    expect(nodes(snapshot)[10]).toEqual({ hx: 40, hy: 40 });
    expect(edited.has('u9')).toBe(true);
  });

  it('draws no added unit whose look the world holds none of, and keeps a changed one’s look where it moved', () => {
    const join = joinUnits(BUILT, scriptOf(UNITS));
    const stranger: Unit = { ...HOUSE, id: 'u9', houseType: 'tower' };
    const upgraded: Unit = { ...HOUSE, stage: 1, hx: 16 };
    const { snapshot, edited } = drawUnitEdits(join, scriptOf([upgraded, HUT_UNIT, WOMAN, BOAR, stranger]));
    expect(ids(snapshot)).toEqual(ids(BUILT));
    expect(snapshot.entities[0]?.components.Building).toEqual(BUILT.entities[0]?.components.Building);
    expect(nodes(snapshot)[1]).toEqual({ hx: 16, hy: 10 });
    expect([...edited]).toEqual(['u1']);
  });

  it('gives a unit whose look changed to one the world holds that look, under its own id', () => {
    const join = joinUnits(BUILT, scriptOf(UNITS));
    const rebuilt: Unit = { ...HUT_UNIT, houseType: 'home', seat: 0 };
    const { snapshot } = drawUnitEdits(join, scriptOf([HOUSE, rebuilt, WOMAN, BOAR]));
    expect(snapshot.entities[1]).toMatchObject({ id: 2, components: { Building: { buildingType: HOME } } });
    expect(nodes(snapshot)[2]).toEqual({ hx: 20, hy: 12 });
  });

  it('draws the very built world again once an undo puts the units back, and the edit again on a redo', () => {
    const join = joinUnits(BUILT, scriptOf(UNITS));
    const moved = [{ ...HOUSE, hx: 12 }, HUT_UNIT, WOMAN, BOAR];
    const once = drawUnitEdits(join, scriptOf(moved));
    expect(drawUnitEdits(join, scriptOf(UNITS))).toEqual({ snapshot: BUILT, edited: new Set() });
    expect(drawUnitEdits(join, scriptOf(moved)).snapshot).toEqual(once.snapshot);
  });

  it('draws several edits made before the world is rebuilt, over the world built from the first of them', () => {
    const first: Unit[] = [{ ...HOUSE, hx: 12 }, HUT_UNIT, WOMAN, BOAR];
    const later: Unit[] = [{ ...HOUSE, hx: 14 }, WOMAN, BOAR, { ...WOMAN, id: 'u9', hx: 50 }];
    const before = drawUnitEdits(joinUnits(BUILT, scriptOf(UNITS)), scriptOf(later));
    // The world of the first edit, which moved the house.
    const rebuilt: WorldSnapshot = {
      ...BUILT,
      entities: BUILT.entities.map((entity) =>
        entity.id === 1 ? building(1, { ...HOUSE, hx: 12 }, HOME) : entity,
      ),
    };
    const after = drawUnitEdits(joinUnits(rebuilt, scriptOf(first)), scriptOf(later));
    expect(nodes(after.snapshot)).toEqual(nodes(before.snapshot));
    expect(ids(after.snapshot)).toEqual([1, 3, 4, 9, 10]);
  });

  it('lets a rebuilt world that refused a unit win: the unit is neither drawn nor edited', () => {
    const placed: Unit[] = [...UNITS, { ...HOUSE, id: 'u9', hx: 40 }];
    expect(drawUnitEdits(joinUnits(BUILT, scriptOf(UNITS)), scriptOf(placed)).edited.has('u9')).toBe(true);
    // The world built from those units has no entity on the new house's node.
    const { snapshot, edited } = drawUnitEdits(joinUnits(BUILT, scriptOf(placed)), scriptOf(placed));
    expect(snapshot).toBe(BUILT);
    expect(edited.size).toBe(0);
  });

  it('joins none of the units of one kind on a node that stands as another count of entities', () => {
    const twin: Unit = { ...WOMAN, id: 'u8' };
    const join = joinUnits(BUILT, scriptOf([...UNITS, twin]));
    expect(join.entities.has('u3')).toBe(false);
    expect(drawUnitEdits(join, scriptOf([HOUSE, HUT_UNIT, BOAR])).snapshot.entities).toHaveLength(
      BUILT.entities.length,
    );
  });

  it('draws a paste of many units and an erase of many at once, in ascending ids', () => {
    const PASTED = 500;
    const pasted = Array.from(
      { length: PASTED },
      (_, at): Unit => ({ ...BOAR, id: `u${100 + at}`, hx: at, hy: 60 }),
    );
    const join = joinUnits(BUILT, scriptOf(UNITS));
    const drawn = drawUnitEdits(join, scriptOf([...UNITS, ...pasted]));
    expect(drawn.edited.size).toBe(PASTED);
    const builtAfter: WorldSnapshot = drawn.snapshot;
    const erased = drawUnitEdits(joinUnits(builtAfter, scriptOf([...UNITS, ...pasted])), scriptOf(UNITS));
    expect(ids(erased.snapshot)).toEqual(ids(BUILT));
    const all = ids(drawn.snapshot);
    expect(all).toEqual([...all].sort((a, b) => a - b));
  });
});
