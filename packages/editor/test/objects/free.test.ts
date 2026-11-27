import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { IN_SET } from '../../src/model/index.js';
import { freeNodes } from '../../src/objects/index.js';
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
  });
});
