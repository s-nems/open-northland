import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { NO_OWNER } from '../../src/model/index.js';
import {
  editLandscapeObject,
  type ObjectSet,
  ownable,
  setOwners,
  setShoalFish,
} from '../../src/objects/index.js';
import { GROUNDS, KINDS, node, opened, STEP, TREE, textsOf, WALL, WATER } from '../fixtures/object-set.js';

describe('objects given an owner', () => {
  it('take it in one step, the walls too, a crew’s tie to a vehicle of another owner left out', () => {
    const model = opened();
    const history = createHistory();
    const set: ObjectSet = {
      nodes: new Set([node(WALL.hx, WALL.hy)]),
      shoals: new Set(),
      units: new Set(['u7'] as const),
    };
    expect(ownable(model.main, set, KINDS)).toBe(true);
    expect(ownable(model.main, { ...set, units: new Set(['u8'] as const) }, KINDS)).toBe(false);
    const before = textsOf(model);
    setOwners(model, history, null, set, 0, STEP);
    expect(model.main.terrain.lanes.objectOwner[node(WALL.hx, WALL.hy)]).toBe(0);
    const carrier = model.main.script.units.find((unit) => unit.id === 'u7');
    expect(carrier).toMatchObject({ seat: 0 });
    expect(carrier !== undefined && 'crews' in carrier).toBe(false);
    history.undo();
    expect(textsOf(model)).toEqual(before);
  });

  it('keep a crew given away with its vehicle', () => {
    const model = opened();
    const set: ObjectSet = { nodes: new Set(), shoals: new Set(), units: new Set(['u6', 'u7'] as const) };
    setOwners(model, createHistory(), null, set, 0, STEP);
    expect(model.main.script.units.find((unit) => unit.id === 'u7')).toMatchObject({
      seat: 0,
      crews: { vehicle: 'u6', inside: true },
    });
  });
});

describe('one object', () => {
  it('takes another kind, level or owner, and a shoal other fish, each one step in place', () => {
    const model = opened();
    const history = createHistory();
    const at = node(TREE.hx, TREE.hy);
    const edit = (next: { name: string; level: number; owner: number | null }) =>
      editLandscapeObject(model, history, null, GROUNDS, KINDS, at, next, STEP);
    expect(edit({ name: 'tree', level: 4, owner: null })).toBe('level');
    expect(edit({ name: 'tree', level: 1, owner: 0 })).toBe('owner');
    expect(edit({ name: 'wall', level: 1, owner: 0 })).toBeNull();
    expect(model.main.terrain.lanes.objectOwner[at]).toBe(0);
    expect(setShoalFish(model, history, null, WATER.hx, WATER.hy, 31, STEP)).toBe('count');
    expect(setShoalFish(model, history, null, WATER.hx, WATER.hy, 12, STEP)).toBeNull();
    expect(model.main.terrain.fish).toEqual([{ ...WATER, count: 12 }]);
    history.undo();
    history.undo();
    expect(model.main.terrain.lanes.objectLevel[at]).toBe(2);
    expect(model.main.terrain.lanes.objectOwner[at]).toBe(NO_OWNER);
  });
});
