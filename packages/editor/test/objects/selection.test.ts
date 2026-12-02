import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { openMapModel } from '../../src/model/index.js';
import {
  copyFits,
  copyObjects,
  heldObjects,
  landscapeKinds,
  MOST_SELECTED,
  NO_OBJECTS,
  type ObjectSet,
  shiftBetween,
  shiftedNode,
  wallRun,
} from '../../src/objects/index.js';
import { WIDTH as MAP_WIDTH, openedFixture } from '../fixtures/map.js';
import { copiedOf, everything, HEIGHT, opened, TREE, WIDTH } from '../fixtures/object-set.js';
import { openGround } from '../support/ground.js';

/** A meadow of 300 x 300 cells, which holds more landscape objects than a selection takes. */
const LARGE = 300;
/** More things than a spread over them as arguments takes. */
const PAST_SPREAD = 130_000;

describe('a selection', () => {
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

  it('copies each thing at its shift from the node nearest the middle, with the links between its units', () => {
    const model = opened();
    const copied = copiedOf(model, everything());
    expect(copied.landscape).toHaveLength(2);
    expect(copied.units.map(({ thing }) => thing.id)).toEqual(['u5', 'u6', 'u7', 'u8']);
    // The anchor is a node: its shift from the tree is a shift between nodes, which keeps rows' halves.
    const tree = copied.landscape.find(({ thing }) => thing.name === 'tree');
    if (tree === undefined) throw new Error('no tree');
    const anchor = shiftedNode(TREE.hx, TREE.hy, { du: -tree.du, dv: -tree.dv });
    expect(shiftBetween(TREE, anchor)).toEqual({ du: -tree.du, dv: -tree.dv });
    expect(copyFits(copied, anchor, WIDTH, HEIGHT)).toBe(true);
    expect(copyObjects(model.main, NO_OBJECTS)).toBe('nothing');
  });

  it('keeps the shape of nodes on odd and even rows across a shift by an odd number of rows', () => {
    const from = { hx: 10, hy: 10 };
    const to = { hx: 20, hy: 13 };
    const shift = shiftBetween(from, to);
    expect(shiftedNode(10, 11, shift)).toEqual({ hx: 21, hy: 14 });
    expect(shiftedNode(from.hx, from.hy, shift)).toEqual(to);
  });

  it('copies up to the most a selection holds and refuses more by name, never by a crash', () => {
    const cells = LARGE * LARGE;
    const { model } = openGround({
      width: LARGE,
      height: LARGE,
      materials: ['meadow'],
      patterns: ['meadow 01'],
      cells: new Uint16Array(cells),
      a: new Uint16Array(cells),
      b: new Uint16Array(cells),
    });
    const write = model.editTerrain(null);
    const tree = write.nameIndex('objects', 'tree');
    const nodes = LARGE * HALF_CELLS_PER_CELL * LARGE * HALF_CELLS_PER_CELL;
    for (let node = 0; node < nodes; node += 2) write.set('objectType', node, tree);
    write.finish({ name: { key: 'test', params: {} }, stage: 'objects' });
    const trees = (count: number): ObjectSet => ({
      nodes: new Set(Array.from({ length: count }, (_, at) => at * 2)),
      shoals: new Set(),
      units: new Set(),
    });
    const most = copyObjects(model.main, trees(MOST_SELECTED));
    expect(typeof most === 'string' ? most : most.landscape.length).toBe(MOST_SELECTED);
    expect(copyObjects(model.main, trees(PAST_SPREAD))).toBe('tooMany');
  });
});

describe('a wall run', () => {
  it('joins the walls and gates of one owner through neighbouring nodes, and nothing else', () => {
    const model = openMapModel(openedFixture().map);
    const kinds = landscapeKinds({
      goods: [],
      landscape: [
        { typeId: 4, id: 'tree', maxValency: 5, allowedOnLand: true },
        { typeId: 82, id: 'wall', maxValency: 100, allowedOnLand: true, playerIdAllowed: true },
      ],
      landscapeGfx: [
        { editName: 'tree 01', logicType: 4, maxValency: 3, frames: [0] },
        { editName: 'wall 01', logicType: 82, maxValency: 100, frames: [0] },
      ],
    });
    // Row 3 runs from node 18; the fixture's wall of seat 1 stands on node 20.
    const row = MAP_WIDTH * HALF_CELLS_PER_CELL * 3;
    const edit = model.editTerrain(null);
    const wall = edit.nameIndex('objects', 'wall 01');
    const owners: readonly [number, number][] = [
      [row, 1],
      [row + 1, 1],
      [row + 3, 0],
      [row + 5, 1],
    ];
    for (const [node, owner] of owners) {
      edit.set('objectType', node, wall);
      edit.set('objectLevel', node, 100);
      edit.set('objectOwner', node, owner);
    }
    edit.finish({ name: { key: 'test', params: {} }, stage: 'objects' });
    expect(wallRun(model.main, row + 2, kinds).nodes).toEqual(new Set([row, row + 1, row + 2]));
    expect(wallRun(model.main, row + 3, kinds).nodes).toEqual(new Set([row + 3]));
    // The tree on node 2 is no wall.
    expect(wallRun(model.main, 2, kinds)).toBe(NO_OBJECTS);
  });
});
