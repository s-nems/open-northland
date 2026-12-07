import { NEUTRAL_TINT, TINT_COLOUR_MAX } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { NO_OBJECT } from '../../src/model/index.js';
import {
  beginObjectTintStroke,
  commitSetEdit,
  eraseObjects,
  planSetEdit,
  type SetRequest,
  shiftBetween,
} from '../../src/objects/index.js';
import { checksOf, copiedOf, FITS, node, opened, STEP, TREE, textsOf, WALL } from '../fixtures/object-set.js';

/** The colours the objects are tinted with. */
const TINT = 0x675e57;
const OTHER_TINT = 0x968a79;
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
      NEUTRAL_TINT,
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
    const untinted = beginObjectTintStroke(model, history, null, NEUTRAL_TINT, STEP.name);
    untinted.stamp([TREE_NODE]);
    untinted.end();
    expect(model.main.terrain.lanes.objectTint[TREE_NODE]).toBe(NEUTRAL_TINT);
  });

  it('refuses a value that is no colour', () => {
    const tooLarge = TINT_COLOUR_MAX + 1;
    expect(() => beginObjectTintStroke(opened(), createHistory(), null, tooLarge, STEP.name)).toThrow(
      RangeError,
    );
  });
});

/** The tree tinted with `TINT`, then copied, moved or pasted by `request`: the tint at each tree. */
function treeTintsAfter(request: (model: ReturnType<typeof opened>) => SetRequest): number[] {
  const model = opened();
  const history = createHistory();
  const stroke = beginObjectTintStroke(model, history, null, TINT, STEP.name);
  stroke.stamp([TREE_NODE]);
  stroke.end();
  const edit = planSetEdit(model, null, request(model), checksOf(model));
  if (!('script' in edit)) throw new Error(`refused: ${JSON.stringify(edit)}`);
  commitSetEdit(model, history, edit);
  const { lanes, names } = model.main.terrain;
  return [...lanes.objectType].flatMap((type, at) =>
    names.objects[type] === 'tree' ? [lanes.objectTint[at] ?? NEUTRAL_TINT] : [],
  );
}

describe('a tinted object', () => {
  it('keeps its tint pasted as a copy and moved', () => {
    const tree = { nodes: new Set([TREE_NODE]), shoals: new Set<number>(), units: new Set<never>() };
    expect(treeTintsAfter((model) => ({ kind: 'paste', copied: copiedOf(model, tree), at: FITS }))).toEqual([
      TINT,
      TINT,
    ]);
    expect(
      treeTintsAfter(() => ({
        kind: 'move',
        set: tree,
        by: shiftBetween(TREE, { hx: TREE.hx, hy: TREE.hy + 4 }),
      })),
    ).toEqual([TINT]);
  });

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
    expect(model.main.terrain.lanes.objectTint[TREE_NODE]).toBe(NEUTRAL_TINT);
  });
});
