import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  copyFits,
  copyObjects,
  heldObjects,
  MOST_SELECTED,
  NO_OBJECTS,
  type ObjectSet,
  shiftBetween,
  shiftedNode,
} from '../../src/objects/index.js';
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
