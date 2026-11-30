import { GROUND_WATER, HALF_CELLS_PER_CELL } from '@open-northland/data';
import { groundLatticeOf, groundTable } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import type { MapModel } from '../../src/model/index.js';
import { placeShoal, shoalRefusal } from '../../src/objects/index.js';
import { openGround } from '../support/ground.js';

const WIDTH = 8;
const HEIGHT = 6;
const NODE_WIDTH = WIDTH * HALF_CELLS_PER_CELL;
/** The western half of the map is meadow, the eastern half water. */
const MEADOW = 0;
const WATER = 1;
const GROUNDS = groundTable({
  patterns: [
    { editName: 'meadow 01', logicType: 2 },
    { editName: 'water 01', logicType: 1 },
  ],
  triangleTypes: [
    { type: 1, isWater: true, humanCanWalkOn: false },
    { type: 2, isWater: false, humanCanWalkOn: true },
  ],
});
const STEP = { name: { key: 'objects.steps.shoal', params: {} }, stage: 'objects' } as const;

function opened(): MapModel {
  const cells = Uint16Array.from({ length: WIDTH * HEIGHT }, (_, cell) =>
    cell % WIDTH < WIDTH / 2 ? MEADOW : WATER,
  );
  return openGround({
    width: WIDTH,
    height: HEIGHT,
    materials: ['meadow green', 'water shallow'],
    patterns: ['meadow 01', 'water 01'],
    cells,
    a: cells,
    b: cells,
  }).model;
}

/** Every node the ground lattice reads as water, or as anything else. */
function nodes(model: MapModel, water: boolean): { hx: number; hy: number }[] {
  const { terrain } = model.main;
  const ground = { patterns: terrain.names.patterns, a: terrain.lanes.groundA, b: terrain.lanes.groundB };
  const { kinds } = groundLatticeOf(WIDTH, HEIGHT, ground, GROUNDS);
  return [...kinds.keys()]
    .filter((node) => (kinds[node] === GROUND_WATER) === water)
    .map((node) => ({ hx: node % NODE_WIDTH, hy: Math.floor(node / NODE_WIDTH) }));
}

describe('placing a shoal', () => {
  it('places a shoal on water as one undo step', () => {
    const model = opened();
    const history = createHistory();
    const [at] = nodes(model, true);
    if (at === undefined) throw new Error('the map holds water');
    expect(placeShoal(model, history, null, GROUNDS, { ...at, count: 10 }, STEP)).toBeNull();
    expect(model.main.terrain.fish).toEqual([{ ...at, count: 10 }]);
    expect(history.undo()?.name).toEqual(STEP.name);
    expect(model.main.terrain.fish).toEqual([]);
  });

  it('refuses a shoal off water, off the map, of a count a shoal does not hold, and a second on its node', () => {
    const model = opened();
    const history = createHistory();
    const [land] = nodes(model, false);
    const [water] = nodes(model, true);
    if (land === undefined || water === undefined) throw new Error('the map holds land and water');
    const { terrain } = model.main;
    expect(shoalRefusal(terrain, GROUNDS, { ...land, count: 10 })).toBe('waterOnly');
    expect(shoalRefusal(terrain, GROUNDS, { hx: NODE_WIDTH, hy: 0, count: 10 })).toBe('outsideMap');
    expect(shoalRefusal(terrain, GROUNDS, { ...water, count: 31 })).toBe('count');
    placeShoal(model, history, null, GROUNDS, { ...water, count: 1 }, STEP);
    expect(placeShoal(model, history, null, GROUNDS, { ...water, count: 5 }, STEP)).toBe('taken');
    expect(terrain.fish).toHaveLength(1);
    // Over the shoal standing there, it takes that one's place in one step.
    expect(placeShoal(model, history, null, GROUNDS, { ...water, count: 5 }, STEP, true)).toBeNull();
    expect(terrain.fish).toEqual([{ ...water, count: 5 }]);
    history.undo();
    expect(terrain.fish).toEqual([{ ...water, count: 1 }]);
  });

  it('refuses the 501st shoal wherever it would stand, and places nothing', () => {
    const model = opened();
    const history = createHistory();
    const [first, other] = nodes(model, true);
    if (first === undefined || other === undefined) throw new Error('the map holds water');
    const edit = model.editTerrain(null);
    for (let shoal = 0; shoal < 500; shoal++) edit.addFish({ ...first, count: 1 });
    edit.finish(STEP);
    expect(placeShoal(model, history, null, GROUNDS, { ...other, count: 1 }, STEP)).toBe('shoalsFull');
    expect(model.main.terrain.fish).toHaveLength(500);
    expect(history.nextUndo).toBeNull();
  });
});
