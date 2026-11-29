import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { type MapModel, NO_OBJECT, NO_OWNER, scopeOf } from '../../src/model/index.js';
import {
  commitSetEdit,
  copyFits,
  type ObjectSet,
  planSetEdit,
  type SetRequest,
  shiftBetween,
} from '../../src/objects/index.js';
import { SUB_MAP } from '../fixtures/map.js';
import {
  CART,
  checksOf,
  copiedOf,
  DEER,
  everything,
  FITS,
  HEIGHT,
  HOUSE,
  node,
  opened,
  STEP,
  TREE,
  textsOf,
  WALL,
  WATER,
  WIDTH,
} from '../fixtures/object-set.js';

/** A meadow node of the fixture's sub-map, which is three by two cells. */
const IN_SUB_MAP = { hx: 0, hy: 0 };

function commit(model: MapModel, request: SetRequest) {
  const history = createHistory();
  const edit = planSetEdit(model, null, request, checksOf(model));
  if (!('script' in edit)) throw new Error(`refused: ${JSON.stringify(edit)}`);
  commitSetEdit(model, history, edit);
  return { edit, history };
}

describe('a set of objects', () => {
  it('pasted elsewhere gives its units new ids outside their groups, ties to each other and goods kept, as one undo step back byte for byte', () => {
    const model = opened();
    const copied = copiedOf(model, { ...everything(), shoals: new Set() });
    const before = textsOf(model);
    // The copy's anchor lands four rows south and two nodes east of where it was.
    const anchor = { hx: 8, hy: 12 };
    const { edit, history } = commit(model, { kind: 'paste', copied, at: anchor });
    const { script, terrain } = model.main;
    const pasted = script.units.slice(-4);
    expect(pasted.map((unit) => unit.id)).toEqual(['u9', 'u10', 'u11', 'u12']);
    const carrier = pasted.find((unit) => unit.kind === 'person');
    expect(carrier).toMatchObject({
      attachedTo: ['u9'],
      crews: { vehicle: 'u10', inside: true },
      equipment: { misc: ['mead'] },
    });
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

  it('pasted and moved whole where its objects and units shared nodes as the map held them', () => {
    const model = opened();
    const onCart = node(CART.hx, CART.hy);
    const edit = model.editTerrain(null);
    edit.set('objectType', onCart, edit.nameIndex('objects', 'tree'));
    edit.set('objectLevel', onCart, 1);
    edit.finish(STEP);
    const { script } = model.main;
    // The carrier stands on the house's node and a second deer on the first one's, as maps hold them.
    const units = script.units.map((unit) =>
      unit.id === 'u7' ? { ...unit, hx: HOUSE.hx, hy: HOUSE.hy } : unit,
    );
    model.setDocument(null, 'script', { ...script, units: [...units, { ...DEER, id: 'u9' }] }, ['units']);
    const set: ObjectSet = {
      nodes: new Set([...everything().nodes, onCart]),
      shoals: everything().shoals,
      units: new Set(['u5', 'u6', 'u7', 'u8', 'u9'] as const),
    };
    const copied = copiedOf(model, set);
    expect(commit(model, { kind: 'paste', copied, at: FITS }).edit.landed.units.size).toBe(5);
    const by = shiftBetween(TREE, { hx: 5, hy: 5 });
    expect(commit(model, { kind: 'move', set, by }).edit.landed.nodes.size).toBe(3);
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
    const copied = copiedOf(model, everything());
    expect(copyFits(copied, { hx: 0, hy: 0 }, WIDTH, HEIGHT)).toBe(false);
    expect(planSetEdit(model, null, { kind: 'paste', copied, at: { hx: 0, hy: 0 } }, checks)).toEqual({
      refused: 'offMap',
    });
    const tree = copiedOf(model, {
      nodes: new Set([node(TREE.hx, TREE.hy)]),
      shoals: new Set(),
      units: new Set(),
    });
    expect(planSetEdit(model, null, { kind: 'paste', copied: tree, at: WALL }, checks)).toMatchObject({
      refused: 'stand',
      thing: { kind: 'landscape', name: 'tree' },
      why: { by: 'landscape', refused: 'taken' },
    });
    expect(planSetEdit(model, null, { kind: 'paste', copied: tree, at: DEER }, checks)).toMatchObject({
      why: { by: 'taker', taker: 'unit' },
    });
    const shoal = {
      nodes: new Set<number>(),
      shoals: new Set([node(WATER.hx, WATER.hy)]),
      units: new Set<never>(),
    };
    expect(
      planSetEdit(
        model,
        null,
        { kind: 'move', set: shoal, by: shiftBetween(WATER, { hx: 4, hy: 8 }) },
        checks,
      ),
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
    expect(planSetEdit(model, null, { kind: 'paste', copied, at: FITS }, checks)).toEqual({
      refused: 'noFreeId',
    });
  });

  it('pasted on a map without its seat leaves that seat’s units and the owner of its wall behind, and the ties to them', () => {
    const model = opened();
    const copied = copiedOf(model, everything());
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

  it('pasted into a sub-map lands there and leaves the main map alone, as one undo step', () => {
    const model = opened();
    const history = createHistory();
    const tree = copiedOf(model, {
      nodes: new Set([node(TREE.hx, TREE.hy)]),
      shoals: new Set(),
      units: new Set(),
    });
    const mainObjects = model.main.terrain.lanes.objectType.slice();
    const edit = planSetEdit(
      model,
      SUB_MAP,
      { kind: 'paste', copied: tree, at: IN_SUB_MAP },
      checksOf(model),
    );
    if (!('script' in edit)) throw new Error(`refused: ${JSON.stringify(edit)}`);
    commitSetEdit(model, history, edit);
    const { lanes, names, width } = scopeOf(model, SUB_MAP).terrain;
    const at = IN_SUB_MAP.hy * width * HALF_CELLS_PER_CELL + IN_SUB_MAP.hx;
    expect(names.objects[lanes.objectType[at] ?? NO_OBJECT]).toBe('tree');
    expect(model.main.terrain.lanes.objectType).toEqual(mainObjects);
    history.undo();
    expect(scopeOf(model, SUB_MAP).terrain.lanes.objectType[at]).toBe(NO_OBJECT);
  });
});
