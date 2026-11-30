import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { IN_SET, movedTerrain } from '../../src/model/index.js';
import { freeNodes, freeOver } from '../../src/objects/index.js';
import { openGround, uniformGround } from '../support/ground.js';

const SIZE = 8;
const NODES_ACROSS = SIZE * HALF_CELLS_PER_CELL;
const STEP = { name: { key: 'test', params: {} }, stage: 'objects' } as const;
/** The nodes the test puts an object, a unit, a building's walls and the road on. */
const AT = { object: [1, 1], unit: [2, 1], building: [3, 1], road: [4, 1], free: [5, 1] } as const;

describe('the nodes free for a landscape object', () => {
  it('names what takes a node: an object, a unit, a building’s walls or the road', () => {
    const { model } = openGround(uniformGround(SIZE, SIZE, 'meadow green', 'meadow 01'));
    const edit = model.editTerrain(null);
    edit.set('objectType', AT.object[1] * NODES_ACROSS + AT.object[0], edit.nameIndex('objects', 'tree'));
    edit.set('roads', AT.road[1] * NODES_ACROSS + AT.road[0], IN_SET);
    edit.finish(STEP);
    const [hx, hy] = AT.unit;
    model.setDocument(
      null,
      'script',
      {
        ...model.main.script,
        units: [{ id: 'u100', kind: 'animal', hx, hy, seat: 'wild', species: 'deers' }],
      },
      ['units'],
    );
    const free = freeNodes(model.main, (x, y) => x === AT.building[0] && y === AT.building[1]);
    expect(Object.values(AT).map(([x, y]) => free.takerAt(x, y))).toEqual([
      'object',
      'unit',
      'building',
      'road',
      null,
    ]);
    // An object that replaces the tree finds its node free; a unit, the walls and the road stay.
    const over = freeOver(free, model.main, new Set(['tree']));
    expect(Object.values(AT).map(([x, y]) => over.takerAt(x, y))).toEqual([
      null,
      'unit',
      'building',
      'road',
      null,
    ]);
  });

  it('answers for the terrain a resize put in place', () => {
    const { model } = openGround(uniformGround(SIZE, SIZE, 'meadow green', 'meadow 01'));
    const edit = model.editTerrain(null);
    edit.set('objectType', AT.object[1] * NODES_ACROSS + AT.object[0], edit.nameIndex('objects', 'tree'));
    edit.finish(STEP);
    const free = freeNodes(model.main, () => false);
    const [hx, hy] = AT.object;
    // Two cells more in the west move every node four half-cells east.
    const movedHx = hx + 2 * HALF_CELLS_PER_CELL;
    expect(free.takerAt(movedHx, hy)).toBeNull();
    const frame = { width: SIZE + 2, height: SIZE, west: 2, north: 0 };
    model.replaceTerrain(null, movedTerrain(model.main.terrain, frame), STEP, { columns: 2, rows: 0 });
    expect(free.takerAt(movedHx, hy)).toBe('object');
  });
});
