import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { IN_SET, NO_OWNER, OUT_OF_SET } from '../../src/model/index.js';
import {
  CONDITION_PCT,
  conditionLevel,
  editLandscapeObject,
  type ObjectSet,
  ownable,
  setConditions,
  setInfinite,
  setOwners,
  setShoalFish,
  sharedCondition,
  sharedInfinite,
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
      editLandscapeObject(
        model,
        history,
        null,
        GROUNDS,
        KINDS,
        at,
        { ...next, chest: null, tint: null },
        STEP,
      );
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

describe('walls given a condition', () => {
  const walls = new Map([...KINDS].filter(([name]) => name === 'wall'));

  it('read and take it in percent as their nearest level, in one step, other objects left as they are', () => {
    const model = opened();
    const history = createHistory();
    const wall = node(WALL.hx, WALL.hy);
    const tree = node(TREE.hx, TREE.hy);
    const before = textsOf(model);
    // The wall stands at level 1 of 3.
    expect(sharedCondition(model.main, walls, [wall, tree])).toEqual({ kind: 'same', value: 33 });
    setConditions(model, history, null, walls, [wall, tree], 50, STEP);
    expect([model.main.terrain.lanes.objectLevel[wall], model.main.terrain.lanes.objectLevel[tree]]).toEqual([
      2, 2,
    ]);
    expect(sharedCondition(model.main, walls, [wall])).toEqual({ kind: 'same', value: 67 });
    expect(sharedCondition(model.main, walls, [tree])).toBeNull();
    history.undo();
    expect(textsOf(model)).toEqual(before);
  });

  it('keep at least the lowest level and say where they differ', () => {
    const wall = KINDS.get('wall');
    if (wall === undefined) throw new Error('no wall kind');
    expect([conditionLevel(wall, CONDITION_PCT.least), conditionLevel(wall, CONDITION_PCT.most)]).toEqual([
      1, 3,
    ]);
    const model = opened();
    const at = node(TREE.hx, TREE.hy);
    editLandscapeObject(
      model,
      createHistory(),
      null,
      GROUNDS,
      KINDS,
      at,
      { name: 'wall', level: 3, owner: 1, chest: null, tint: null },
      STEP,
    );
    expect(sharedCondition(model.main, walls, [node(WALL.hx, WALL.hy), at])).toEqual({ kind: 'mixed' });
  });
});

describe('infinite deposits', () => {
  const trees = new Map([...KINDS].filter(([name]) => name === 'tree'));

  it('toggles infinite in bulk with undo and raises level to full when enabled', () => {
    const model = opened();
    const history = createHistory();
    const at = node(TREE.hx, TREE.hy);
    const before = textsOf(model);
    expect(sharedInfinite(model.main, trees, [at])).toEqual({ kind: 'same', value: false });
    setInfinite(model, history, null, trees, [at], true, STEP);
    expect(model.main.terrain.lanes.objectInfinite[at]).toBe(IN_SET);
    expect(model.main.terrain.lanes.objectLevel[at]).toBe(KINDS.get('tree')?.highest);
    expect(sharedInfinite(model.main, trees, [at])).toEqual({ kind: 'same', value: true });
    setInfinite(model, history, null, trees, [at], false, STEP);
    expect(model.main.terrain.lanes.objectInfinite[at]).toBe(OUT_OF_SET);
    history.undo();
    history.undo();
    expect(textsOf(model)).toEqual(before);
  });
});
