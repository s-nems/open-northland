import { GROUND_WATER, HALF_CELLS_PER_CELL } from '@open-northland/data';
import { groundLatticeOf, groundTable } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { type MapModel, NO_OBJECT } from '../../src/model/index.js';
import {
  beginScatter,
  type LandscapeKind,
  SCATTER_PRESETS,
  type ScatterOptions,
  type ScatterPreset,
  type Sown,
  scatterEstimate,
  writeScatter,
} from '../../src/objects/index.js';
import { openGround } from '../support/ground.js';

/** The hand-built map: 20 x 20 cells, meadow in its west half, mountain in its east half, a lake of water
 *  in the middle of its north. */
const SIZE = 20;
const NODES_ACROSS = SIZE * HALF_CELLS_PER_CELL;
const MATERIALS = ['meadow green', 'mountain 3x3', 'water shallow'];
const PATTERNS = ['meadow 01', 'mountain 01', 'water 01'];
const MEADOW = 0;
const MOUNTAIN = 1;
const WATER = 2;
const LAKE = { x0: 7, x1: 12, y0: 2, y1: 6 } as const;
const GROUNDS = groundTable({
  patterns: [
    { editName: 'meadow 01', logicType: 2 },
    { editName: 'mountain 01', logicType: 3 },
    { editName: 'water 01', logicType: 1 },
  ],
  triangleTypes: [
    { type: 1, isWater: true, humanCanWalkOn: false },
    { type: 2, isWater: false, humanCanWalkOn: true },
    { type: 3, isWater: false, humanCanWalkOn: true },
  ],
});
const STEP = { name: { key: 'objects.steps.scatter', params: {} }, stage: 'objects' } as const;
/** Every node of the map, row by row, for a stroke that covers it all. */
const EVERY_NODE = Array.from({ length: NODES_ACROSS * NODES_ACROSS }, (_, node) => ({
  hx: node % NODES_ACROSS,
  hy: Math.floor(node / NODES_ACROSS),
}));
/** A brush wide enough that a stamp at every fifth node covers the map. */
const WIDE = 5;
const STAMP_EVERY = 5;
const DENSEST = 5;
/** Stamps of a stroke across the west half, a node across and two rows down each. */
const DIAGONAL_STEPS = 17;

const presetOf = (id: ScatterPreset['id']): ScatterPreset => {
  const preset = SCATTER_PRESETS.find((each) => each.id === id);
  if (preset === undefined) throw new Error(`no preset ${id}`);
  return preset;
};

/** Every graphic the presets name, as a tree that grows on land in three states. */
const KINDS = new Map<string, LandscapeKind>(
  SCATTER_PRESETS.flatMap((preset) =>
    preset.sows === 'landscape' ? preset.parts.flatMap((part) => Object.values(part.kinds).flat()) : [],
  ).map((name) => [
    name,
    {
      name,
      category: 'trees',
      ground: { anywhere: false, land: true, water: false },
      ownable: false,
      highest: 3,
      states: 3,
    },
  ]),
);

/** Numbers 0 up to 1 from `seed`, the same run for the same seed. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

/** The hand-built map, with a stand of trees already on it. */
function opened(): MapModel {
  const cells = Array.from({ length: SIZE * SIZE }, (_, cell) => {
    const x = cell % SIZE;
    const y = Math.floor(cell / SIZE);
    if (x >= LAKE.x0 && x <= LAKE.x1 && y >= LAKE.y0 && y <= LAKE.y1) return WATER;
    return x < SIZE / 2 ? MEADOW : MOUNTAIN;
  });
  const { model } = openGround({
    width: SIZE,
    height: SIZE,
    materials: MATERIALS,
    patterns: PATTERNS,
    cells,
    a: cells,
    b: cells,
  });
  const edit = model.editTerrain(null);
  const beech = edit.nameIndex('objects', 'beech 01');
  for (const node of STANDING) edit.set('objectType', node, beech);
  edit.finish(STEP);
  return model;
}
/** A stand of trees in the meadow before any stroke: every node of a square of nodes. */
const STAND = { firstRow: 20, side: 10 } as const;
const STANDING = Array.from(
  { length: STAND.side * STAND.side },
  (_, at) => (STAND.firstRow + Math.floor(at / STAND.side)) * NODES_ACROSS + (at % STAND.side),
);

const options = (overrides: Partial<ScatterOptions> = {}): ScatterOptions => ({
  size: WIDE,
  density: DENSEST,
  onlyWhereItGrows: true,
  mixedAges: false,
  parts: new Set([0, 1, 2, 3, 4, 5, 6]),
  ...overrides,
});

/** One stroke of `preset` stamped across the whole map, ended. */
function sowAll(model: MapModel, preset: ScatterPreset, with_: ScatterOptions, seed = 1): readonly Sown[] {
  const stroke = beginScatter(
    model.main,
    { grounds: GROUNDS, kinds: KINDS, stands: () => true },
    preset,
    with_,
    seeded(seed),
  );
  for (const at of EVERY_NODE) if (at.hx % STAMP_EVERY === 0 && at.hy % STAMP_EVERY === 0) stroke.stamp(at);
  return stroke.end();
}

/** The ground kind of every node and the material of every cell of the map. */
function groundOf(model: MapModel) {
  const { terrain } = model.main;
  const { kinds } = groundLatticeOf(
    SIZE,
    SIZE,
    { patterns: terrain.names.patterns, a: terrain.lanes.groundA, b: terrain.lanes.groundB },
    GROUNDS,
  );
  return { kinds, materials: terrain.lanes.materials };
}

describe('a stroke of „Rozsiej”', () => {
  it('never sows a kind on ground its preset leaves out, nor two things on one node', () => {
    const model = opened();
    const sown = sowAll(model, presetOf('forest'), options());
    expect(sown.length).toBeGreaterThan(0);
    const nodes = sown.map(({ hx, hy }) => hy * NODES_ACROSS + hx);
    expect(new Set(nodes).size).toBe(nodes.length);
    expect(nodes.filter((node) => STANDING.includes(node))).toEqual([]);
    // Only the meadow in the west half takes a forest: a node whose triangles reach a mountain or water
    // vertex takes none.
    expect(sown.filter(({ hx }) => hx >= NODES_ACROSS / 2)).toEqual([]);
    const { materials } = groundOf(model);
    for (const { hx, hy } of sown) {
      const row = Math.floor(hy / HALF_CELLS_PER_CELL);
      // The node's vertex, or the nearest one inside the map at its west edge.
      const cell = row * SIZE + Math.max(0, Math.floor((hx - (row & 1)) / HALF_CELLS_PER_CELL));
      expect(materials[cell]).toBe(MEADOW);
    }
  });

  it('with „Tylko tam, gdzie to rośnie” off sows the mountain too, and still never a land thing on water', () => {
    const model = opened();
    const sown = sowAll(model, presetOf('forest'), options({ onlyWhereItGrows: false }));
    const { kinds } = groundOf(model);
    expect(sown.filter(({ hx, hy }) => kinds[hy * NODES_ACROSS + hx] === GROUND_WATER)).toEqual([]);
    expect(sown.some(({ hx }) => hx > NODES_ACROSS / 2 + 2)).toBe(true);
  });

  it('draws each plant’s growth with „Różny wiek”, and sows them full grown without it', () => {
    const levels = (mixedAges: boolean) =>
      new Set(
        sowAll(opened(), presetOf('conifers'), options({ mixedAges })).map((thing) =>
          thing.thing === 'landscape' ? thing.level : 0,
        ),
      );
    expect([...levels(false)]).toEqual([3]);
    expect([...levels(true)].sort()).toEqual([1, 2, 3]);
  });

  it('sows more at a higher density', () => {
    const at = (density: number) => sowAll(opened(), presetOf('forest'), options({ density })).length;
    expect(at(1)).toBeLessThan(at(3));
    expect(at(3)).toBeLessThan(at(DENSEST));
  });

  it('sows the parts left on in „Skład” only', () => {
    const forest = presetOf('forest');
    if (forest.sows !== 'landscape') throw new Error('the forest sows landscape');
    const firs = new Set(Object.values(forest.parts[2]?.kinds ?? {}).flat());
    const sown = sowAll(opened(), forest, options({ parts: new Set([2]) }));
    expect(sown.length).toBeGreaterThan(0);
    expect(sown.every((thing) => thing.thing === 'landscape' && firs.has(thing.kind.name))).toBe(true);
  });

  it('sows one thing for a click of a narrow brush that its chance passed over, where the node takes it', () => {
    const stroke = beginScatter(
      opened().main,
      { grounds: GROUNDS, kinds: KINDS, stands: () => true },
      presetOf('forest'),
      options({ size: 1, density: 1 }),
      () => 1 - Number.EPSILON,
    );
    stroke.stamp({ hx: 2, hy: 30 });
    expect(stroke.count).toBe(0);
    expect(stroke.end()).toHaveLength(1);
  });

  it('says water rather than taken for a node of the lake that something stands on', () => {
    const model = opened();
    const lake = { hx: ((LAKE.x0 + LAKE.x1) * HALF_CELLS_PER_CELL) / 2, hy: LAKE.y0 + LAKE.y1 };
    const edit = model.editTerrain(null);
    edit.set('objectType', lake.hy * NODES_ACROSS + lake.hx, edit.nameIndex('objects', 'beech 01'));
    edit.finish(STEP);
    const content = { grounds: GROUNDS, kinds: KINDS, stands: () => true };
    const stroke = beginScatter(model.main, content, presetOf('forest'), options({ size: 1 }), seeded(5));
    stroke.stamp(lake);
    expect(stroke.refusal()).toEqual({ reason: 'water' });
  });

  it('says why a stroke on the mountain sows nothing, and estimates a click on the meadow', () => {
    const model = opened();
    const content = { grounds: GROUNDS, kinds: KINDS, stands: () => true };
    const stroke = beginScatter(model.main, content, presetOf('palms'), options({ size: 1 }), seeded(2));
    stroke.stamp({ hx: 34, hy: 30 });
    expect([stroke.end(), stroke.refusal()]).toEqual([[], { reason: 'ground', ground: 'mountain' }]);
    expect(
      scatterEstimate(model.main, content, presetOf('forest'), options({ density: 3 }), { hx: 8, hy: 30 })
        .count,
    ).toBeGreaterThan(1);
    expect(
      scatterEstimate(model.main, content, presetOf('palms'), options(), { hx: 34, hy: 30 }).refusal,
    ).toEqual({ reason: 'ground', ground: 'mountain' });
  });

  it('writes what it sowed as one undo step that takes all of it back', () => {
    const model = opened();
    const history = createHistory();
    const sown = sowAll(model, presetOf('forest'), options());
    expect(writeScatter(model, history, null, sown, STEP)).toBeNull();
    const { objectType } = model.main.terrain.lanes;
    expect(sown.every(({ hx, hy }) => objectType[hy * NODES_ACROSS + hx] !== NO_OBJECT)).toBe(true);
    history.undo();
    expect(sown.every(({ hx, hy }) => objectType[hy * NODES_ACROSS + hx] === NO_OBJECT)).toBe(true);
    expect(history.nextUndo).toBeNull();
  });

  it('sows herds apart on the ground animals walk, as one step of the script', () => {
    const model = opened();
    const history = createHistory();
    const walks = (hx: number) => hx < NODES_ACROSS / 2;
    const stroke = beginScatter(
      model.main,
      { grounds: GROUNDS, kinds: KINDS, stands: walks },
      presetOf('game'),
      options({ density: DENSEST }),
      seeded(3),
    );
    // Across the west half from its north-west corner to its south-east one, then once on the east half.
    for (let step = 0; step <= DIAGONAL_STEPS; step++) stroke.stamp({ hx: 2 + step, hy: 2 + 2 * step });
    stroke.stamp({ hx: 30, hy: 30 });
    const sown = stroke.end();
    expect(stroke.count).toBeGreaterThan(1);
    expect(sown.every((thing) => thing.thing === 'animal' && walks(thing.hx))).toBe(true);
    const units = model.main.script.units.length;
    expect(writeScatter(model, history, null, sown, STEP)).toBeNull();
    expect(model.main.script.units.length).toBe(units + sown.length);
    history.undo();
    expect(model.main.script.units.length).toBe(units);
  });

  it('sows shoals on water only', () => {
    const model = opened();
    const content = { grounds: GROUNDS, kinds: KINDS, stands: () => true };
    const stroke = beginScatter(
      model.main,
      content,
      presetOf('fishing'),
      options({ density: DENSEST }),
      seeded(4),
    );
    for (const at of EVERY_NODE) stroke.stamp(at);
    const { kinds } = groundOf(model);
    const sown = stroke.end();
    expect(sown.length).toBeGreaterThan(0);
    expect(sown.every(({ hx, hy }) => kinds[hy * NODES_ACROSS + hx] === GROUND_WATER)).toBe(true);
  });
});
