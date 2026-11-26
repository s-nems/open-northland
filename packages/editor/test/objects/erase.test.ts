import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { type MapModel, NO_OBJECT } from '../../src/model/index.js';
import { eraseObjects, eraserMarks, eraserNodes, type LandscapeKind } from '../../src/objects/index.js';
import { openGround, uniformGround } from '../support/ground.js';

const WIDTH = 12;
const HEIGHT = 12;
const NODE_WIDTH = WIDTH * HALF_CELLS_PER_CELL;
const STEP = { name: { key: 'objects.steps.erase', params: {} }, stage: 'objects' } as const;
const node = (hx: number, hy: number) => hy * NODE_WIDTH + hx;
const kind = (name: string, category: LandscapeKind['category']): LandscapeKind => ({
  name,
  category,
  ground: { anywhere: false, land: true, water: false },
  ownable: false,
  highest: 1,
  states: 1,
});
const KINDS = new Map([
  ['tree', kind('tree', 'trees')],
  ['rock', kind('rock', 'rocks')],
]);

/** A meadow with a tree on (10, 10), a rock on (11, 10), a shoal and a deer on (10, 11), and a person. */
function opened(): MapModel {
  const { model } = openGround(uniformGround(WIDTH, HEIGHT, 'meadow green', 'meadow 01'));
  const edit = model.editTerrain(null);
  edit.set('objectType', node(10, 10), edit.nameIndex('objects', 'tree'));
  edit.set('objectType', node(11, 10), edit.nameIndex('objects', 'rock'));
  edit.addFish({ hx: 10, hy: 11, count: 3 });
  edit.finish(STEP);
  const { script } = model.main;
  const deer = { id: 'u9', kind: 'animal', hx: 10, hy: 11, seat: 'wild', species: 'deers' } as const;
  const person = {
    id: 'u10',
    kind: 'person',
    hx: 11,
    hy: 10,
    seat: 0,
    tribe: 'viking',
    job: 'carrier',
  } as const;
  model.setDocument(null, 'script', { ...script, units: [...script.units, deer, person] }, ['units']);
  return model;
}

describe('the eraser', () => {
  it('covers its node alone at one cell wide, the six neighbours at three, and stops at the map', () => {
    const { terrain } = opened().main;
    const sorted = (nodes: number[]) => nodes.sort((a, b) => a - b);
    expect(eraserNodes(terrain, { hx: 6, hy: 6 }, 1)).toEqual([node(6, 6)]);
    // An odd node row lies a quarter cell east, so the neighbours above and below are hx 5 and 6.
    const six = [node(5, 5), node(6, 5), node(5, 6), node(6, 6), node(7, 6), node(5, 7), node(6, 7)];
    expect(sorted(eraserNodes(terrain, { hx: 6, hy: 6 }, 3))).toEqual(expect.arrayContaining(six));
    expect(eraserNodes(terrain, { hx: 6, hy: 6 }, 3)).not.toContain(node(6, 10));
    expect(eraserNodes(terrain, { hx: 0, hy: 0 }, 1)).toEqual([0]);
  });

  it('takes off what the filter marks in one undo step, and leaves the ground and the people', () => {
    const model = opened();
    const history = createHistory();
    const { terrain } = model.main;
    const ground = [...terrain.lanes.groundA];
    const units = model.main.script.units;
    const marks = eraserMarks(model.main, KINDS, 'all');
    marks.mark(eraserNodes(terrain, { hx: 10, hy: 10 }, 3));
    expect(marks.count).toBe(4);
    expect([...marks.where].sort((a, b) => a - b)).toEqual([node(10, 10), node(11, 10), node(10, 11)]);
    eraseObjects(model, history, null, marks.marked, STEP);

    expect([terrain.lanes.objectType[node(10, 10)], terrain.lanes.objectType[node(11, 10)]]).toEqual([
      NO_OBJECT,
      NO_OBJECT,
    ]);
    expect(terrain.fish).toEqual([]);
    expect(model.main.script.units.map((unit) => unit.id)).toEqual(['u1', 'u2', 'u10']);
    expect([...terrain.lanes.groundA]).toEqual(ground);
    expect(history.undo()?.name).toEqual(STEP.name);
    expect(terrain.lanes.objectType[node(10, 10)]).not.toBe(NO_OBJECT);
    expect(terrain.fish).toHaveLength(1);
    expect(model.main.script.units).toBe(units);
    expect(history.nextUndo).toBeNull();
  });

  it('marks only the category the filter names, and leaves no step for a stroke that marked nothing', () => {
    const model = opened();
    const history = createHistory();
    const covered = eraserNodes(model.main.terrain, { hx: 10, hy: 10 }, 3);
    const trees = eraserMarks(model.main, KINDS, 'trees');
    trees.mark(covered);
    expect([[...trees.marked.nodes], trees.marked.shoals.size, trees.marked.animals.size]).toEqual([
      [node(10, 10)],
      0,
      0,
    ]);
    const animals = eraserMarks(model.main, KINDS, 'animals');
    animals.mark(covered);
    expect([...animals.marked.animals]).toEqual(['u9']);
    const effects = eraserMarks(model.main, KINDS, 'effects');
    effects.mark(covered);
    eraseObjects(model, history, null, effects.marked, STEP);
    expect(history.nextUndo).toBeNull();
  });
});
