import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { scopeOf } from '@open-northland/editor/model';
import { NO_OBJECTS } from '@open-northland/editor/objects';
import { halfCellToScreenX, halfCellToScreenY } from '@open-northland/render';
import { describe, expect, it } from 'vitest';
import { openGround, uniformGround } from '../../../../../../editor/test/support/ground.js';
import {
  categoryCounts,
  ofCategory,
  selectionCategories,
  thingsIn,
} from '../../../../../src/editor/stages/objects/select/hit.js';

const SIZE = 8;
const TREE = { hx: 5, hy: 9 } as const;
/** The ground from this node row down stands raised by {@link RAISE}. */
const RAISED_FROM_ROW = 6;
/** Four node rows up the screen. */
const RAISE = halfCellToScreenY(4);
/** World px round a point that a drag of a few pixels covers. */
const REACH = 2;

const lift = {
  maxLift: RAISE,
  liftAtNode: (_hx: number, hy: number): number => (hy >= RAISED_FROM_ROW ? RAISE : 0),
};

/** A meadow with one tree on raised ground. */
function treeOnRaisedGround() {
  const { model } = openGround(uniformGround(SIZE, SIZE, 'meadow green', 'meadow 01'));
  const edit = model.editTerrain(null);
  edit.set(
    'objectType',
    TREE.hy * SIZE * HALF_CELLS_PER_CELL + TREE.hx,
    edit.nameIndex('objects', 'tree 01'),
  );
  edit.finish({ name: { key: 'test', params: {} }, stage: 'objects' });
  return scopeOf(model, null);
}

/** A world box of {@link REACH} round `(x, y)`. */
const round = (x: number, y: number) => ({
  minX: x - REACH,
  maxX: x + REACH,
  minY: y - REACH,
  maxY: y + REACH,
});

describe('a rectangle of „Zaznacz”', () => {
  it('takes the tree the raised ground shows inside it, not one whose flat place it covers', () => {
    const scope = treeOnRaisedGround();
    const x = halfCellToScreenX(TREE.hx, TREE.hy);
    const drawn = thingsIn(
      scope,
      new Map(),
      round(x, halfCellToScreenY(TREE.hy) - RAISE),
      lift,
      'all',
      NO_OBJECTS,
    );
    const flat = thingsIn(scope, new Map(), round(x, halfCellToScreenY(TREE.hy)), lift, 'all', NO_OBJECTS);
    const node = TREE.hy * SIZE * HALF_CELLS_PER_CELL + TREE.hx;
    expect('nodes' in drawn && [...drawn.nodes]).toEqual([node]);
    expect('nodes' in flat && [...flat.nodes]).toEqual([]);
  });
});

describe('the categories of a selection of several', () => {
  const scope = treeOnRaisedGround();
  const tree = TREE.hy * SIZE * HALF_CELLS_PER_CELL + TREE.hx;
  const shoal = tree + 1;
  const set = { nodes: new Set([tree]), shoals: new Set([shoal]), units: new Set<never>() };

  it('counts each category and colours each node by what stands there', () => {
    expect(Object.fromEntries(categoryCounts(scope, new Map(), set))).toEqual({ other: 1, fish: 1 });
    expect(selectionCategories(scope, new Map(), set).get(shoal)).toBe('fish');
  });

  it('narrows to the things of one category', () => {
    const narrowed = ofCategory(scope, new Map(), set, 'fish');
    expect([...narrowed.nodes]).toEqual([]);
    expect([...narrowed.shoals]).toEqual([shoal]);
  });
});
