import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { type MapModel, NO_OBJECT } from '../../src/model/index.js';
import {
  brushNodes,
  eraseObjects,
  eraserMarks,
  type LandscapeKind,
  type ObjectSet,
  RESIDUAL_SECTION,
  replaceObjects,
} from '../../src/objects/index.js';
import { openGround, uniformGround } from '../support/ground.js';

const WIDTH = 12;
const HEIGHT = 12;
const NODE_WIDTH = WIDTH * HALF_CELLS_PER_CELL;
const STEP = { name: { key: 'objects.steps.erase', params: {} }, stage: 'objects' } as const;
const node = (hx: number, hy: number) => hy * NODE_WIDTH + hx;
const kind = (name: string, section: LandscapeKind['section']): LandscapeKind => ({
  name,
  section,
  part: null,
  ground: { anywhere: false, land: true, water: false },
  ownable: false,
  grows: section === 'plants',
  chest: false,
  highest: 1,
  states: 1,
});
const KINDS = new Map([
  ['tree', kind('tree', 'plants')],
  ['rock', kind('rock', 'rocks')],
]);
/** No building stands on a node of the world. */
const NO_BUILDING = () => null;

/** A meadow with a tree on (10, 10), a rock on (11, 10), a shoal and a deer on (10, 11), and a person. */
function opened(): MapModel {
  const { model } = openGround(uniformGround(WIDTH, HEIGHT, 'meadow green', 'meadow 01'));
  const edit = model.editTerrain(null);
  edit.set('objectType', node(10, 10), edit.nameIndex('objects', 'tree'));
  edit.set('objectType', node(11, 10), edit.nameIndex('objects', 'rock'));
  edit.addFish({ hx: 10, hy: 11, count: 3 });
  edit.finish(STEP);
  const { script } = model.main;
  const deer = { id: 'u9', kind: 'animal', hx: 10, hy: 11, seat: 'wild', species: 'deer' } as const;
  const person = {
    id: 'u10',
    kind: 'person',
    hx: 11,
    hy: 10,
    seat: 0,
    profession: 'carrier',
  } as const;
  model.setDocument(null, 'script', { ...script, units: [...script.units, deer, person] }, ['units']);
  return model;
}

describe('the eraser', () => {
  it('takes off what the filter marks in one undo step, people too, and leaves the ground', () => {
    const model = opened();
    const history = createHistory();
    const { terrain } = model.main;
    const ground = [...terrain.lanes.groundA];
    const units = model.main.script.units;
    const marks = eraserMarks(model.main, KINDS, 'all', NO_BUILDING);
    marks.mark(brushNodes(terrain, { hx: 10, hy: 10 }, 3));
    expect(marks.count).toBe(5);
    expect([...marks.where].sort((a, b) => a - b)).toEqual([node(10, 10), node(11, 10), node(10, 11)]);
    eraseObjects(model, history, null, marks.marked, STEP);

    expect([terrain.lanes.objectType[node(10, 10)], terrain.lanes.objectType[node(11, 10)]]).toEqual([
      NO_OBJECT,
      NO_OBJECT,
    ]);
    expect(terrain.fish).toEqual([]);
    expect(model.main.script.units.map((unit) => unit.id)).toEqual(['u1', 'u2']);
    expect([...terrain.lanes.groundA]).toEqual(ground);
    expect(history.undo()?.name).toEqual(STEP.name);
    expect(terrain.lanes.objectType[node(10, 10)]).not.toBe(NO_OBJECT);
    expect(terrain.fish).toHaveLength(1);
    expect(model.main.script.units).toBe(units);
    expect(history.nextUndo).toBeNull();
  });

  it('takes off the shoal it marked, also when the list of shoals changed meanwhile', () => {
    const model = opened();
    const history = createHistory();
    const { terrain } = model.main;
    const marked = terrain.fish[0];
    if (marked === undefined) throw new Error('the fixture holds a shoal');
    const change = (edited: (edit: ReturnType<MapModel['editTerrain']>) => void) => {
      const edit = model.editTerrain(null);
      edited(edit);
      edit.finish(STEP);
    };
    change((edit) => {
      edit.removeFish(0);
      edit.addFish({ hx: 1, hy: 1, count: 2 });
      edit.addFish(marked);
    });
    const marks = eraserMarks(model.main, KINDS, 'fish', NO_BUILDING);
    marks.mark([node(marked.hx, marked.hy)]);
    // As an undo under the stroke or its question takes one back.
    change((edit) => {
      edit.removeFish(0);
      edit.addFish({ hx: 3, hy: 1, count: 2 });
    });
    eraseObjects(model, history, null, marks.marked, STEP);
    expect(terrain.fish).toEqual([{ hx: 3, hy: 1, count: 2 }]);
  });

  it('replaces: places and takes off what stands in the way as one undo step, and nothing where it places nothing', () => {
    const model = opened();
    const history = createHistory();
    const { terrain } = model.main;
    const units = model.main.script.units;
    const erased: ObjectSet = {
      nodes: new Set([node(11, 10)]),
      shoals: new Set(),
      units: new Set(['u10']),
    };
    expect(replaceObjects(model, history, null, erased, STEP, () => false)).toBe(false);
    expect([terrain.lanes.objectType[node(11, 10)], history.nextUndo]).toEqual([1, null]);
    const placed = replaceObjects(model, history, null, erased, STEP, () => {
      const edit = model.editTerrain(null);
      edit.set('objectType', node(0, 0), edit.nameIndex('objects', 'tree'));
      const change = edit.finish(STEP);
      if (change !== null) history.record(change);
      return true;
    });
    expect(placed).toBe(true);
    expect([terrain.lanes.objectType[node(0, 0)], terrain.lanes.objectType[node(11, 10)]]).toEqual([
      0,
      NO_OBJECT,
    ]);
    expect(model.main.script.units.map((unit) => unit.id)).toEqual(['u1', 'u2', 'u9']);
    expect(history.undo()?.name).toEqual(STEP.name);
    expect([terrain.lanes.objectType[node(0, 0)], terrain.lanes.objectType[node(11, 10)]]).toEqual([
      NO_OBJECT,
      1,
    ]);
    expect(model.main.script.units).toBe(units);
    expect(history.nextUndo).toBeNull();
  });

  it('marks only the section or the department the filter names, and leaves no step for a stroke that marked nothing', () => {
    const model = opened();
    const history = createHistory();
    const covered = brushNodes(model.main.terrain, { hx: 10, hy: 10 }, 3);
    const trees = eraserMarks(model.main, KINDS, 'plants', NO_BUILDING);
    trees.mark(covered);
    expect([[...trees.marked.nodes], trees.marked.shoals.size, trees.marked.units.size]).toEqual([
      [node(10, 10)],
      0,
      0,
    ]);
    const animals = eraserMarks(model.main, KINDS, 'animals', NO_BUILDING);
    animals.mark(covered);
    expect([...animals.marked.units]).toEqual(['u9']);
    // A department takes every section of it: the tree, the rock, the shoal and the deer.
    const nature = eraserMarks(model.main, KINDS, 'nature', NO_BUILDING);
    nature.mark(covered);
    expect([nature.marked.nodes.size, nature.marked.shoals.size, [...nature.marked.units]]).toEqual([
      2,
      1,
      ['u9'],
    ]);
    const people = eraserMarks(model.main, KINDS, 'people', NO_BUILDING);
    people.mark(covered);
    expect([...people.marked.units]).toEqual(['u10']);
    // A person is no building, so the buildings' filter leaves it.
    const buildings = eraserMarks(model.main, KINDS, 'buildings', NO_BUILDING);
    buildings.mark(covered);
    expect(buildings.marked.units.size).toBe(0);
    const effects = eraserMarks(model.main, KINDS, 'effects', NO_BUILDING);
    effects.mark(covered);
    eraseObjects(model, history, null, effects.marked, STEP);
    expect(history.nextUndo).toBeNull();
    // A kind the content lacks is taken under the section the census files it in.
    const edit = model.editTerrain(null);
    edit.set('objectType', node(9, 10), edit.nameIndex('objects', 'gone'));
    edit.finish(STEP);
    const residual = eraserMarks(model.main, KINDS, RESIDUAL_SECTION, NO_BUILDING);
    residual.mark(covered);
    expect([...residual.marked.nodes]).toEqual([node(9, 10)]);
  });

  it("takes a building by its walls with the links to it and its group's offers, never a closed seat's unit", () => {
    const model = opened();
    const history = createHistory();
    const { script } = model.main;
    const house = {
      id: 'u11',
      kind: 'building',
      hx: 4,
      hy: 4,
      seat: 0,
      houseType: 'home',
      set: 'viking',
      group: 'gb1',
    } as const;
    const lodger = {
      id: 'u12' as const,
      kind: 'person' as const,
      hx: 2,
      hy: 2,
      seat: 0,
      profession: 'carrier',
      home: 'u11' as const,
    };
    const hidden = {
      id: 'u13',
      kind: 'person',
      hx: 5,
      hy: 4,
      seat: 1,
      profession: 'carrier',
    } as const;
    const offer = { give: { good: 'wood', amount: 1 }, take: { good: 'iron', amount: 1 } };
    model.setDocument(
      null,
      'script',
      {
        ...script,
        seats: script.seats.map((entry) => (entry.seat === 1 ? { ...entry, control: 'none' } : entry)),
        groups: [{ id: 'gb1', kind: 'buildings', trades: [offer] }],
        units: [...script.units, house, lodger, hidden],
      },
      ['units', 'seats'],
    );
    // The building's walls stand on the node east of its anchor in the world.
    const marks = eraserMarks(model.main, KINDS, 'buildings', (at) => (at === node(5, 4) ? 'u11' : null));
    marks.mark([node(5, 4)]);
    expect([...marks.marked.units]).toEqual(['u11']);
    eraseObjects(model, history, null, marks.marked, STEP);
    const after = model.main.script;
    expect(after.units.map((unit) => unit.id)).toEqual(['u1', 'u2', 'u9', 'u10', 'u12', 'u13']);
    expect(after.units.find((unit) => unit.id === 'u12')).not.toHaveProperty('home');
    expect(after.groups).toEqual([{ id: 'gb1', kind: 'buildings' }]);
  });
});
