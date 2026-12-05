import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { NO_OBJECT, NO_OBJECT_TINT } from '../../src/model/index.js';
import { beginObjectTintStroke, eraseObjects } from '../../src/objects/index.js';
import { node, opened, STEP, TREE, textsOf, WALL } from '../fixtures/object-set.js';

const TINT = 17;
const OTHER_TINT = 42;
const TREE_NODE = node(TREE.hx, TREE.hy);
const WALL_NODE = node(WALL.hx, WALL.hy);
/** A node of the fixture's map that holds no object. */
const BARE_NODE = node(TREE.hx + 1, TREE.hy);

describe('a stroke of „Barwa” on objects', () => {
  it('tints the objects it passes in one step, passing bare nodes over, and saves the tint', () => {
    const model = opened();
    const history = createHistory();
    const before = textsOf(model);
    const stroke = beginObjectTintStroke(model, history, null, TINT, STEP.name);
    stroke.stamp([TREE_NODE, BARE_NODE]);
    stroke.stamp([WALL_NODE]);
    stroke.end();
    const { objectTint, objectType } = model.main.terrain.lanes;
    expect(objectType[BARE_NODE]).toBe(NO_OBJECT);
    expect([objectTint[TREE_NODE], objectTint[WALL_NODE], objectTint[BARE_NODE]]).toEqual([
      TINT,
      TINT,
      NO_OBJECT_TINT,
    ]);
    expect(textsOf(model)).not.toEqual(before);
    history.undo();
    expect(textsOf(model)).toEqual(before);
  });

  it('takes a tint off with „Bez barwy”, and a cancelled stroke leaves nothing', () => {
    const model = opened();
    const history = createHistory();
    const tinted = beginObjectTintStroke(model, history, null, TINT, STEP.name);
    tinted.stamp([TREE_NODE]);
    tinted.end();
    const cancelled = beginObjectTintStroke(model, history, null, OTHER_TINT, STEP.name);
    cancelled.stamp([TREE_NODE]);
    cancelled.cancel();
    expect(model.main.terrain.lanes.objectTint[TREE_NODE]).toBe(TINT);
    const untinted = beginObjectTintStroke(model, history, null, NO_OBJECT_TINT, STEP.name);
    untinted.stamp([TREE_NODE]);
    untinted.end();
    expect(model.main.terrain.lanes.objectTint[TREE_NODE]).toBe(NO_OBJECT_TINT);
  });

  it('refuses an entry the colour table does not hold', () => {
    expect(() => beginObjectTintStroke(opened(), createHistory(), null, 256, STEP.name)).toThrow(RangeError);
  });
});

describe('a tinted object', () => {
  it('takes its tint with it when it is erased, so the next object on its node stands untinted', () => {
    const model = opened();
    const history = createHistory();
    const stroke = beginObjectTintStroke(model, history, null, TINT, STEP.name);
    stroke.stamp([TREE_NODE]);
    stroke.end();
    eraseObjects(
      model,
      history,
      null,
      { nodes: new Set([TREE_NODE]), shoals: new Set(), units: new Set() },
      STEP,
    );
    expect(model.main.terrain.lanes.objectTint[TREE_NODE]).toBe(NO_OBJECT_TINT);
  });
});
