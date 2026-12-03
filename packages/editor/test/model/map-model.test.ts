import { CHEST_TYPES, type SubMapId } from '@open-northland/data';
import { describe, expect, it, vi } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import {
  type MapModel,
  type MapScopeModel,
  type ModelChange,
  movedTerrain,
  NO_CHEST,
  NO_OBJECT,
  NO_OWNER,
  NO_SHADE_EXCEPTION,
  openMapModel,
  resizeFrame,
} from '../../src/model/index.js';
import { openedFixture, SUB_MAP, subMapDocuments } from '../fixtures/map.js';

const STROKE = { name: { key: 'groundStroke', params: {} }, stage: 'terrain' } as const;

function openFixtureModel() {
  return openMapModel(openedFixture().map);
}

function subMapOf(model: MapModel): MapScopeModel {
  const scope = model.subMaps.get(SUB_MAP);
  if (scope === undefined) throw new Error(`the fixture holds the sub-map ${SUB_MAP}`);
  return scope;
}

describe('map model', () => {
  it('undoes a terrain edit as one step restoring every lane it wrote, and redoes it', () => {
    const model = openFixtureModel();
    const { lanes } = model.main.terrain;
    const before = { groundA: [...lanes.groundA], objectType: [...lanes.objectType] };
    const history = createHistory();
    history.begin(STROKE.name);
    const edit = model.editTerrain(null);
    edit.set('groundA', 0, 1);
    edit.set('groundA', 5, 0);
    edit.set('objectType', 9, NO_OBJECT);
    const change = edit.finish(STROKE);
    if (change !== null) history.record(change);
    history.end();

    history.undo();
    expect({ groundA: [...lanes.groundA], objectType: [...lanes.objectType] }).toEqual(before);
    history.redo();
    expect([lanes.groundA[0], lanes.groundA[5], lanes.objectType[9]]).toEqual([1, 0, NO_OBJECT]);
  });

  it('tells each flushed lane with the box it changed in, and the whole edit again on undo', () => {
    const model = openFixtureModel();
    const heard: ModelChange[] = [];
    model.listen((change) => heard.push(change));
    const edit = model.editTerrain(null);
    edit.set('elevation', 1, 9);
    edit.flush();
    edit.set('elevation', 3, 9);
    // A node row holds 6 nodes: node 10 is hx 4 of row 1, node 20 hx 2 of row 3, node 15 hx 3 of row 2.
    edit.set('objectType', 10, 0);
    edit.set('objectType', 20, 0);
    edit.set('objectType', 15, 1);
    const change = edit.finish(STROKE);
    const stamps = heard.splice(0);
    change?.revert();

    const cells = (minCol: number, maxCol: number, minRow: number, maxRow: number) => ({
      kind: 'cells',
      subMap: null,
      lane: 'elevation',
      box: { minCol, maxCol, minRow, maxRow },
      parts: ['terrain'],
    });
    const objects = {
      kind: 'nodes',
      subMap: null,
      lane: 'objectType',
      box: { minHx: 2, maxHx: 4, minHy: 1, maxHy: 3 },
      parts: ['objects'],
    };
    expect(stamps).toEqual([cells(1, 1, 0, 0), cells(0, 0, 1, 1), objects]);
    expect(heard).toEqual([cells(0, 1, 0, 1), objects]);
  });

  it('refuses a value its lane does not take', () => {
    const edit = openFixtureModel().editTerrain(null);
    // Two patterns, one transition record, a shade up to 255, seats 0 to 15.
    for (const [lane, value] of [
      ['groundB', 2],
      ['transitionsA1', 7],
      ['shade', 256],
      ['objectOwner', 16],
    ] as const) {
      expect(() => edit.set(lane, 0, value)).toThrow(RangeError);
    }
    edit.set('transitionsA1', 0, 6);
    edit.set('shade', 4, NO_SHADE_EXCEPTION);
    edit.set('objectType', 2, NO_OBJECT);
  });

  it('takes a name it added to a dictionary back off with its undo and tells each change of it', () => {
    const model = openFixtureModel();
    const { names, lanes } = model.main.terrain;
    const grown: ModelChange[] = [];
    model.listen((change) => {
      if (change.kind === 'names') grown.push(change);
    });
    const edit = model.editTerrain(null);
    const sand = edit.nameIndex('patterns', 'sand 01');
    expect(edit.nameIndex('patterns', 'water 01')).toBe(1);
    edit.set('groundA', 0, sand);
    const change = edit.finish(STROKE);

    change?.revert();
    expect([names.patterns, lanes.groundA[0]]).toEqual([['meadow 01', 'water 01'], 0]);
    change?.apply();
    expect([names.patterns, lanes.groundA[0]]).toEqual([['meadow 01', 'water 01', 'sand 01'], 2]);
    // The append, the undo and the redo.
    const told = { kind: 'names', subMap: null, dictionary: 'patterns', parts: ['terrain'] };
    expect(grown).toEqual([told, told, told]);
  });

  it("clears the level, owner and chest's contents of a removed object, and refuses them where no object stands", () => {
    const model = openFixtureModel();
    const { lanes } = model.main.terrain;
    // Node 20 holds the wall of seat 1 at level 100; the lane takes the number of a chest type only.
    const edit = model.editTerrain(null);
    expect(() => edit.set('objectChest', 20, CHEST_TYPES.empty + 1)).toThrow(RangeError);
    edit.set('objectChest', 20, CHEST_TYPES.wolves);
    edit.set('objectType', 20, NO_OBJECT);
    edit.set('objectType', 20, 0);
    expect([lanes.objectLevel[20], lanes.objectOwner[20], lanes.objectChest[20]]).toEqual([
      0,
      NO_OWNER,
      NO_CHEST,
    ]);
    expect(() => edit.set('objectLevel', 0, 3)).toThrow(RangeError);
    expect(() => edit.set('objectOwner', 0, 1)).toThrow(RangeError);
    expect(() => edit.set('objectChest', 0, CHEST_TYPES.wolves)).toThrow(RangeError);
    edit.finish(STROKE)?.revert();
    expect([lanes.objectType[20], lanes.objectLevel[20], lanes.objectOwner[20]]).toEqual([2, 100, 1]);
  });

  it('undoes an edit and refuses it whose kept range holds a value its lane does not take', () => {
    const model = openFixtureModel();
    const { lanes } = model.main.terrain;
    const heard: ModelChange[] = [];
    model.listen((change) => heard.push(change));
    const edit = model.editTerrain(null);
    edit.set('elevation', 0, 9);
    // Two materials: index 2 is past the dictionary.
    edit.keep('materials', 0, 2);
    lanes.materials.set([1, 2], 0);
    expect(() => edit.finish(STROKE)).toThrow(RangeError);
    expect([lanes.elevation[0], lanes.materials[0], lanes.materials[1]]).toEqual([0, 0, 0]);
    expect(heard.map((change) => change.kind === 'cells' && change.lane)).toEqual(['elevation', 'materials']);
    model.editTerrain(null).finish(STROKE);
  });

  it('completes a change whose listener throws, and reports the failure after it', () => {
    const model = openFixtureModel();
    const reported: (() => void)[] = [];
    vi.stubGlobal('queueMicrotask', (task: () => void) => reported.push(task));
    try {
      model.listen(() => {
        throw new Error('listener');
      });
      const heard: ModelChange[] = [];
      model.listen((change) => heard.push(change));
      const edit = model.editTerrain(null);
      edit.set('elevation', 0, 9);
      const change = edit.finish(STROKE);
      change?.revert();
      expect([model.main.terrain.lanes.elevation[0], heard.length, reported.length]).toEqual([0, 2, 2]);
      expect(reported[0]).toThrow('listener');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('names the documents and terrain lanes changed after a generation', () => {
    const model = openFixtureModel();
    const opened = model.generation;
    const edit = model.editTerrain(null);
    edit.set('materials', 0, 1);
    edit.set('roads', 7, 0);
    edit.nameIndex('objects', 'bush 01');
    edit.finish(STROKE);
    model.setDocument(SUB_MAP, 'script', subMapOf(model).script, ['units']);
    const later = model.generation;
    model.setMeta({ ...model.meta, title: { pol: 'Dolina rzeki' } }, ['texts']);
    const raise = model.editTerrain(null);
    raise.set('elevation', 0, 5);
    raise.finish(STROKE);

    const noLanes = { lanes: [], dictionaries: [] };
    expect(model.edited(opened)).toEqual([
      { subMap: null, document: 'meta', ...noLanes },
      {
        subMap: null,
        document: 'terrain',
        lanes: ['materials', 'roads', 'elevation'],
        dictionaries: ['objects'],
      },
      { subMap: SUB_MAP, document: 'script', ...noLanes },
    ]);
    expect(model.edited(later)).toEqual([
      { subMap: null, document: 'meta', ...noLanes },
      { subMap: null, document: 'terrain', lanes: ['elevation'], dictionaries: [] },
    ]);
  });

  it('keeps no step and marks nothing edited for an edit that wrote back the values held', () => {
    const model = openFixtureModel();
    const heard: ModelChange[] = [];
    model.listen((change) => heard.push(change));
    const edit = model.editTerrain(null);
    edit.set('groundA', 2, 1);
    expect(edit.finish(STROKE)).toBeNull();
    expect([heard, model.edited(0)]).toEqual([[], []]);
  });

  it('opens one terrain edit at a time and runs no undo inside one, keeping the step', () => {
    const model = openFixtureModel();
    const history = createHistory();
    const first = model.editTerrain(null);
    first.set('elevation', 0, 1);
    const change = first.finish(STROKE);
    if (change !== null) history.record(change);
    const open = model.editTerrain(null);
    expect(() => model.editTerrain(SUB_MAP)).toThrow();
    expect(() => history.undo()).toThrow();
    open.finish(STROKE);
    history.undo();
    expect(model.main.terrain.lanes.elevation[0]).toBe(0);
  });

  it('adds and takes off shoals as one step, telling their nodes on the edit and on every undo', () => {
    const model = openFixtureModel();
    const { terrain } = model.main;
    const heard: ModelChange[] = [];
    model.listen((change) => heard.push(change));
    const history = createHistory();
    // The fixture holds one shoal of 4 fish on node (3, 3).
    const edit = model.editTerrain(null);
    edit.addFish({ hx: 5, hy: 1, count: 30 });
    edit.removeFish(0);
    const change = edit.finish(STROKE);
    if (change !== null) history.record(change);
    const told = heard.splice(0);

    expect(terrain.fish).toEqual([{ hx: 5, hy: 1, count: 30 }]);
    const fish = {
      kind: 'fish',
      subMap: null,
      box: { minHx: 3, maxHx: 5, minHy: 1, maxHy: 3 },
      parts: ['objects'],
    };
    expect(told).toEqual([fish]);
    history.undo();
    expect(terrain.fish).toEqual([{ hx: 3, hy: 3, count: 4 }]);
    history.redo();
    expect(terrain.fish).toEqual([{ hx: 5, hy: 1, count: 30 }]);
    expect(heard).toEqual([fish, fish]);
    expect(model.edited(0)).toEqual([{ subMap: null, document: 'terrain', lanes: [], dictionaries: [] }]);
  });

  it('refuses a shoal off the lattice, of a count the format does not take, or past the 500th', () => {
    const model = openFixtureModel();
    const edit = model.editTerrain(null);
    // The lattice is 6 x 4 nodes; a shoal holds 1 to 30 fish.
    for (const shoal of [
      { hx: 6, hy: 0, count: 1 },
      { hx: 0, hy: -1, count: 1 },
      { hx: 0, hy: 0, count: 0 },
      { hx: 0, hy: 0, count: 31 },
    ]) {
      expect(() => edit.addFish(shoal)).toThrow(RangeError);
    }
    expect(() => edit.removeFish(1)).toThrow(RangeError);
    for (let added = 1; added < 500; added++) edit.addFish({ hx: 0, hy: 0, count: 1 });
    expect(() => edit.addFish({ hx: 0, hy: 0, count: 1 })).toThrow(RangeError);
    edit.finish(STROKE)?.revert();
    expect(model.main.terrain.fish).toHaveLength(1);
  });

  it('keeps every document under its own header', () => {
    const model = openFixtureModel();
    expect(() => model.setDocument(null, 'texts', subMapOf(model).texts, ['texts'])).toThrow();
    expect(() =>
      model.setMeta({ ...model.meta, header: { ...model.meta.header, map: 'another' } }, ['texts']),
    ).toThrow();
  });

  it('replaces a terrain whole as one change, and its undo puts back the very terrain it replaced', () => {
    const model = openFixtureModel();
    const before = model.main.terrain;
    const heard: ModelChange[] = [];
    model.listen((change) => heard.push(change));
    const generation = model.generation;
    const grown = movedTerrain(before, resizeFrame(before, { width: 61, height: 62, anchor: 'nw' }));
    const change = model.replaceTerrain(null, grown, STROKE, { columns: 0, rows: 2 });

    expect([model.main.terrain.width, model.main.terrain.lanes]).toEqual([61, grown.lanes]);
    expect(heard).toEqual([
      { kind: 'terrain', subMap: null, moved: { columns: 0, rows: 2 }, parts: ['terrain', 'objects'] },
    ]);
    const [edited] = model.edited(generation);
    expect(edited?.lanes).toHaveLength(Object.keys(before.lanes).length);
    expect(edited?.dictionaries).toEqual(['materials', 'patterns', 'transitions', 'objects', 'roadKinds']);
    expect(change.bytes).toBeGreaterThan(grown.lanes.objectType.byteLength);
    change.revert();
    expect(model.main.terrain).toBe(before);
    expect(heard.at(-1)).toMatchObject({ kind: 'terrain', moved: { columns: 0, rows: -2 } });
    change.apply();
    expect(model.main.terrain.lanes.objectType).toBe(grown.lanes.objectType);
    expect(() => change.apply()).toThrow('alternate');
  });

  it('refuses to replace a terrain while an edit of it is open', () => {
    const model = openFixtureModel();
    const edit = model.editTerrain(null);
    expect(() => model.replaceTerrain(null, model.main.terrain, STROKE, { columns: 0, rows: 0 })).toThrow(
      'edit is open',
    );
    edit.finish(STROKE);
  });

  it('adds a sub-map in the order the meta lists it, its documents all new to a save, and undoes it', () => {
    const model = openFixtureModel();
    const heard: ModelChange[] = [];
    model.listen((change) => heard.push(change));
    const generation = model.generation;
    const before = model.meta;
    const listed = { ...before, subMaps: [{ id: ADDED, title: { pol: 'Wieża' } }, ...before.subMaps] };
    const step = model.addSubMap(listed, subMapDocuments(ADDED), STEP);

    expect([...model.subMaps.keys()]).toEqual([ADDED, SUB_MAP]);
    expect(model.meta).toBe(listed);
    expect(heard.map((change) => change.kind)).toEqual(['document', 'subMap']);
    expect(heard[1]).toMatchObject({ subMap: ADDED, listed: true });
    const edited = model.edited(generation);
    expect(edited.map(({ subMap, document }) => `${subMap ?? ''}/${document}`)).toEqual([
      '/meta',
      `${ADDED}/terrain`,
      `${ADDED}/script`,
      `${ADDED}/texts`,
      `${ADDED}/briefing`,
    ]);
    expect(edited[1]?.lanes).toHaveLength(Object.keys(model.main.terrain.lanes).length);
    expect(step).toMatchObject({ subMap: null, stage: 'rules' });
    expect(step.bytes).toBeGreaterThan(0);

    const added = model.subMaps.get(ADDED);
    step.revert();
    expect([...model.subMaps.keys()]).toEqual([SUB_MAP]);
    expect(model.meta).toBe(before);
    expect(heard.at(-1)).toMatchObject({ kind: 'subMap', subMap: ADDED, listed: false });
    step.apply();
    expect(model.subMaps.get(ADDED)).toBe(added);
  });

  it('takes a sub-map off and puts the very sub-map back on undo', () => {
    const model = openFixtureModel();
    const held = subMapOf(model);
    const before = model.meta;
    const step = model.removeSubMap({ ...before, subMaps: [] }, SUB_MAP, STEP);

    expect(model.subMaps.size).toBe(0);
    expect(model.meta.subMaps).toEqual([]);
    const generation = model.generation;
    step.revert();
    expect(model.subMaps.get(SUB_MAP)).toBe(held);
    expect(model.meta).toBe(before);
    // Put back, the sub-map is new to a store that dropped it meanwhile.
    expect(model.edited(generation).filter((ref) => ref.subMap === SUB_MAP)).toHaveLength(4);
  });

  it('refuses a sub-map change whose meta lists other sub-maps, documents of another map or a held id', () => {
    const model = openFixtureModel();
    const { meta } = model;
    const both = { ...meta, subMaps: [...meta.subMaps, { id: ADDED, title: { pol: 'Wieża' } }] };

    expect(() => model.addSubMap(meta, subMapDocuments(ADDED), STEP)).toThrow('lists');
    expect(() => model.addSubMap(both, subMapDocuments(SUB_MAP), STEP)).toThrow('already');
    const foreign = subMapDocuments(ADDED);
    const script = { ...foreign.script, header: { ...foreign.script.header, map: 'other' } };
    expect(() => model.addSubMap(both, { ...foreign, script }, STEP)).toThrow('map other');
    expect(() => model.removeSubMap(meta, SUB_MAP, STEP)).toThrow('lists');
    expect(() => model.removeSubMap(meta, ADDED, STEP)).toThrow('no sub-map');
    const edit = model.editTerrain(null);
    expect(() => model.addSubMap(both, subMapDocuments(ADDED), STEP)).toThrow('edit is open');
    edit.finish(STROKE);
    expect([...model.subMaps.keys()]).toEqual([SUB_MAP]);
  });
});

const ADDED: SubMapId = 's2';
const STEP = { name: { key: 'rules.steps.addSubMap', params: {} }, stage: 'rules' } as const;
