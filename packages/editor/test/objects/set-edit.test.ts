import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { groundTable, type ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { newMapDocuments } from '../../src/io/save-documents.js';
import { type MapModel, NO_OBJECT, NO_OWNER } from '../../src/model/index.js';
import {
  commitSetEdit,
  copyFits,
  copyObjects,
  editLandscapeObject,
  heldObjects,
  type LandscapeKind,
  type ObjectSet,
  type OwnedScope,
  ownable,
  planSetEdit,
  type SetChecks,
  type SetRequest,
  setOwners,
  setShoalFish,
  shiftBetween,
  unitsNear,
} from '../../src/objects/index.js';
import { testGround } from '../fixtures/start-ground.js';
import { openGround } from '../support/ground.js';

type Unit = ScriptDocument['units'][number];

const WIDTH = 16;
const HEIGHT = 16;
const NODE_WIDTH = WIDTH * HALF_CELLS_PER_CELL;
const NODE_HEIGHT = HEIGHT * HALF_CELLS_PER_CELL;
const STAMP = { release: '0.9.0', at: '2026-11-01T10:00:00Z' };
const STEP = { name: { key: 'test', params: {} }, stage: 'objects' } as const;
/** `meadow 01` is land, `water 01` water. */
const GROUNDS = groundTable({
  patterns: [
    { editName: 'meadow 01', logicType: 2 },
    { editName: 'water 01', logicType: 1 },
  ],
  triangleTypes: [
    { type: 1, isWater: true, humanCanWalkOn: false },
    { type: 2, isWater: false, humanCanWalkOn: true },
  ],
});
const kind = (name: string, ownableKind = false): LandscapeKind => ({
  name,
  category: ownableKind ? 'other' : 'trees',
  ground: { anywhere: false, land: true, water: false },
  ownable: ownableKind,
  highest: 3,
  states: 3,
});
const KINDS = new Map([
  ['tree', kind('tree')],
  ['wall', kind('wall', true)],
]);
/** The columns of cells that are water: the map's east. */
const WATER_FROM_COLUMN = 12;
const node = (hx: number, hy: number) => hy * NODE_WIDTH + hx;
/** Nodes of the west meadow and of the east water. */
const TREE = { hx: 4, hy: 4 };
const WALL = { hx: 6, hy: 4 };
const WATER = { hx: 28, hy: 8 };
const HOUSE: Unit = { id: 'u5', kind: 'building', hx: 8, hy: 10, seat: 1, house: 'hq', level: 0 };
const CART: Unit = { id: 'u6', kind: 'vehicle', hx: 4, hy: 12, seat: 1, tribe: 'viking', vehicle: 'cart' };
const CARRIER: Unit = {
  id: 'u7',
  kind: 'person',
  hx: 6,
  hy: 14,
  seat: 1,
  tribe: 'viking',
  job: 'carrier',
  group: 'g1',
  attachedTo: ['u5'],
  crews: { vehicle: 'u6', inside: true },
};
/** Where the copy of everything lands whole, its shoal on the water. */
const FITS = { hx: 16, hy: 20 };
const DEER: Unit = { id: 'u8', kind: 'animal', hx: 10, hy: 6, seat: 'wild', species: 'deers' };

/** A meadow with water in its east: a tree and a wall of seat 1, a shoal, a house, a cart, a carrier of
 *  group g1 who lives in the house and crews the cart, and a deer. */
function opened(): MapModel {
  const cells = WIDTH * HEIGHT;
  const water = Uint16Array.from({ length: cells }, (_, cell) => (cell % WIDTH >= WATER_FROM_COLUMN ? 1 : 0));
  const { model } = openGround({
    width: WIDTH,
    height: HEIGHT,
    materials: ['meadow'],
    patterns: ['meadow 01', 'water 01'],
    cells: new Uint16Array(cells),
    a: water,
    b: water,
  });
  const edit = model.editTerrain(null);
  edit.set('objectType', node(TREE.hx, TREE.hy), edit.nameIndex('objects', 'tree'));
  edit.set('objectLevel', node(TREE.hx, TREE.hy), 2);
  edit.set('objectType', node(WALL.hx, WALL.hy), edit.nameIndex('objects', 'wall'));
  edit.set('objectLevel', node(WALL.hx, WALL.hy), 1);
  edit.set('objectOwner', node(WALL.hx, WALL.hy), 1);
  edit.addFish({ ...WATER, count: 7 });
  edit.finish(STEP);
  const { script } = model.main;
  model.setDocument(
    null,
    'script',
    {
      ...script,
      groups: [{ id: 'g1', kind: 'people', number: 1 }],
      units: [...script.units, HOUSE, CART, CARRIER, DEER],
    },
    ['units', 'rules'],
  );
  return model;
}

const ground = testGround(NODE_WIDTH, NODE_HEIGHT);
const checksOf = (model: MapModel): SetChecks => ({
  grounds: GROUNDS,
  kinds: KINDS,
  buildingOn: () => null,
  stands: () => true,
  owned: (): OwnedScope => ({
    ground,
    start: null,
    sails: () => false,
    near: unitsNear(model.main.script.units),
  }),
});
const textsOf = (model: MapModel): string[] =>
  newMapDocuments(model, STAMP).writes.map((write) => write.text);
const everything = (): ObjectSet => ({
  nodes: new Set([node(TREE.hx, TREE.hy), node(WALL.hx, WALL.hy)]),
  shoals: new Set([node(WATER.hx, WATER.hy)]),
  units: new Set(['u5', 'u6', 'u7', 'u8'] as const),
});

function commit(model: MapModel, request: SetRequest) {
  const history = createHistory();
  const edit = planSetEdit(model, request, checksOf(model));
  if (!('script' in edit)) throw new Error(`refused: ${JSON.stringify(edit)}`);
  commitSetEdit(model, history, edit);
  return { edit, history };
}

describe('a set of objects', () => {
  it('pasted elsewhere gives its units new ids outside their groups, ties to each other kept, as one undo step back byte for byte', () => {
    const model = opened();
    const copied = copyObjects(model.main, { ...everything(), shoals: new Set() });
    if (copied === null) throw new Error('nothing copied');
    const before = textsOf(model);
    // The copy's anchor lands four rows south and two nodes east of where it was.
    const anchor = { hx: 8, hy: 12 };
    const { edit, history } = commit(model, { kind: 'paste', copied, at: anchor });
    const { script, terrain } = model.main;
    const pasted = script.units.slice(-4);
    expect(pasted.map((unit) => unit.id)).toEqual(['u9', 'u10', 'u11', 'u12']);
    const carrier = pasted.find((unit) => unit.kind === 'person');
    expect(carrier).toMatchObject({ attachedTo: ['u9'], crews: { vehicle: 'u10', inside: true } });
    expect(carrier !== undefined && 'group' in carrier).toBe(false);
    expect(edit.left).toMatchObject({ homes: 0, crews: 0, groups: 1 });
    expect(edit.landed.units).toEqual(new Set(['u9', 'u10', 'u11', 'u12']));
    // Every thing kept its shift from the others.
    const tree = [...edit.landed.nodes].find(
      (at) => terrain.names.objects[terrain.lanes.objectType[at] ?? NO_OBJECT] === 'tree',
    );
    expect(tree).toBeDefined();
    expect(terrain.lanes.objectLevel[tree ?? 0]).toBe(2);
    const after = textsOf(model);
    expect(history.undo()?.name).toEqual(edit.step);
    expect(textsOf(model)).toEqual(before);
    history.redo();
    expect(textsOf(model)).toEqual(after);
  });

  it('moved keeps its units’ ids, groups and ties and its shoal’s place in the list, as one undo step back byte for byte', () => {
    const model = opened();
    const before = textsOf(model);
    const by = shiftBetween({ hx: 4, hy: 4 }, { hx: 5, hy: 5 });
    const { history } = commit(model, { kind: 'move', set: everything(), by });
    const { script, terrain } = model.main;
    expect(script.units.find((unit) => unit.id === 'u7')).toMatchObject({ hx: 7, hy: 15, group: 'g1' });
    // A node of an even row lands half a node further east on an odd one, as every node shifts alike.
    expect(script.units.find((unit) => unit.id === 'u5')).toMatchObject({ hx: 9, hy: 11 });
    expect(terrain.lanes.objectType[node(TREE.hx, TREE.hy)]).toBe(NO_OBJECT);
    expect(terrain.lanes.objectOwner[node(WALL.hx + 1, WALL.hy + 1)]).toBe(1);
    expect(terrain.lanes.objectOwner[node(WALL.hx, WALL.hy)]).toBe(NO_OWNER);
    expect(terrain.fish).toEqual([{ hx: WATER.hx + 1, hy: WATER.hy + 1, count: 7 }]);
    history.undo();
    expect(textsOf(model)).toEqual(before);
  });

  it('moved lands on the nodes its own things leave', () => {
    const model = opened();
    const pair = {
      nodes: new Set([node(TREE.hx, TREE.hy), node(WALL.hx, WALL.hy)]),
      shoals: new Set<number>(),
      units: new Set<never>(),
    };
    commit(model, { kind: 'move', set: pair, by: shiftBetween(TREE, WALL) });
    const { lanes, names } = model.main.terrain;
    expect(names.objects[lanes.objectType[node(WALL.hx, WALL.hy)] ?? NO_OBJECT]).toBe('tree');
    expect(names.objects[lanes.objectType[node(WALL.hx + 2, WALL.hy)] ?? NO_OBJECT]).toBe('wall');
  });

  it('is refused off the map, onto another object or a unit, onto land for a shoal, and once the ids run out, naming the thing', () => {
    const model = opened();
    const checks = checksOf(model);
    const copied = copyObjects(model.main, everything());
    if (copied === null) throw new Error('nothing copied');
    expect(copyFits(copied, { hx: 0, hy: 0 }, WIDTH, HEIGHT)).toBe(false);
    expect(planSetEdit(model, { kind: 'paste', copied, at: { hx: 0, hy: 0 } }, checks)).toEqual({
      refused: 'offMap',
    });
    const tree = copyObjects(model.main, {
      nodes: new Set([node(TREE.hx, TREE.hy)]),
      shoals: new Set(),
      units: new Set(),
    });
    if (tree === null) throw new Error('nothing copied');
    expect(planSetEdit(model, { kind: 'paste', copied: tree, at: WALL }, checks)).toMatchObject({
      refused: 'stand',
      thing: { kind: 'landscape', name: 'tree' },
      why: { by: 'landscape', refused: 'taken' },
    });
    expect(planSetEdit(model, { kind: 'paste', copied: tree, at: DEER }, checks)).toMatchObject({
      why: { by: 'taker', taker: 'unit' },
    });
    const shoal = {
      nodes: new Set<number>(),
      shoals: new Set([node(WATER.hx, WATER.hy)]),
      units: new Set<never>(),
    };
    expect(
      planSetEdit(model, { kind: 'move', set: shoal, by: shiftBetween(WATER, { hx: 4, hy: 8 }) }, checks),
    ).toMatchObject({
      thing: { kind: 'shoal' },
      why: { by: 'shoal', refused: 'waterOnly' },
    });
    const { script } = model.main;
    model.setDocument(
      null,
      'script',
      { ...script, units: [...script.units, { ...DEER, id: 'u999999999', hx: 2, hy: 2 }] },
      ['units'],
    );
    expect(planSetEdit(model, { kind: 'paste', copied, at: FITS }, checks)).toEqual({
      refused: 'noFreeId',
    });
  });

  it('pasted on a map without its seat leaves that seat’s units and the owner of its wall behind, and the ties to them', () => {
    const model = opened();
    const copied = copyObjects(model.main, everything());
    if (copied === null) throw new Error('nothing copied');
    const { script } = model.main;
    model.setDocument(null, 'script', { ...script, seats: script.seats.filter((seat) => seat.seat !== 1) }, [
      'seats',
    ]);
    const { edit } = commit(model, { kind: 'paste', copied, at: FITS });
    expect(edit.left).toMatchObject({ seatless: 3, unowned: 1 });
    expect(edit.landed.units.size).toBe(1);
    const wall = [...edit.landed.nodes].find((at) => model.main.terrain.lanes.objectLevel[at] === 1);
    expect(model.main.terrain.lanes.objectOwner[wall ?? 0]).toBe(NO_OWNER);
  });

  it('is given one owner in one step, its walls too, a crew’s tie to a vehicle of another owner left out', () => {
    const model = opened();
    const history = createHistory();
    const set: ObjectSet = {
      nodes: new Set([node(WALL.hx, WALL.hy)]),
      shoals: new Set(),
      units: new Set(['u7'] as const),
    };
    expect(ownable(model, set, KINDS)).toBe(true);
    expect(ownable(model, { ...set, units: new Set(['u8'] as const) }, KINDS)).toBe(false);
    const before = textsOf(model);
    setOwners(model, history, set, 0, STEP);
    expect(model.main.terrain.lanes.objectOwner[node(WALL.hx, WALL.hy)]).toBe(0);
    const carrier = model.main.script.units.find((unit) => unit.id === 'u7');
    expect(carrier).toMatchObject({ seat: 0 });
    expect(carrier !== undefined && 'crews' in carrier).toBe(false);
    history.undo();
    expect(textsOf(model)).toEqual(before);
  });

  it('of one object takes another kind, level or owner, and a shoal other fish, each one step in place', () => {
    const model = opened();
    const history = createHistory();
    const at = node(TREE.hx, TREE.hy);
    const edit = (next: { name: string; level: number; owner: number | null }) =>
      editLandscapeObject(model, history, GROUNDS, KINDS, at, next, STEP);
    expect(edit({ name: 'tree', level: 4, owner: null })).toBe('level');
    expect(edit({ name: 'tree', level: 1, owner: 0 })).toBe('owner');
    expect(edit({ name: 'wall', level: 1, owner: 0 })).toBeNull();
    expect(model.main.terrain.lanes.objectOwner[at]).toBe(0);
    expect(setShoalFish(model, history, WATER.hx, WATER.hy, 31, STEP)).toBe('count');
    expect(setShoalFish(model, history, WATER.hx, WATER.hy, 12, STEP)).toBeNull();
    expect(model.main.terrain.fish).toEqual([{ ...WATER, count: 12 }]);
    history.undo();
    history.undo();
    expect(model.main.terrain.lanes.objectLevel[at]).toBe(2);
    expect(model.main.terrain.lanes.objectOwner[at]).toBe(NO_OWNER);
  });

  it('holds only what the map still holds', () => {
    const model = opened();
    const set = everything();
    expect(heldObjects(model.main, set)).toBe(set);
    const { script } = model.main;
    model.setDocument(null, 'script', { ...script, units: script.units.filter((unit) => unit.id !== 'u8') }, [
      'units',
    ]);
    expect(heldObjects(model.main, set).units).toEqual(new Set(['u5', 'u6', 'u7']));
  });
});
