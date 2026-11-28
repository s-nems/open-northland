import assert from 'node:assert/strict';
import test from 'node:test';
import {
  diagonalPath,
  mirrorTerrain,
  mirrorUnits,
  parseMapSize,
  parseParts,
  parseWindows,
  strokePath,
  strokeSummary,
  unitEditSummary,
  WINDOWS,
} from '../../bench/browser/editor-plan.mjs';

/** A 2 x 1 cell map's decoded terrain: its node lattice is 4 x 2, with one owned object, one fish
 *  swarm, one shade exception and one road node. */
const SOURCE = {
  header: { document: 'terrain', format: 1, map: 'wyspa' },
  width: 2,
  height: 1,
  materials: { names: ['meadow green'], cells: Uint16Array.of(0, 0) },
  ground: { patterns: ['meadow 01', 'snow 01'], a: Uint16Array.of(0, 1), b: Uint16Array.of(1, 0) },
  transitions: {
    records: [],
    a1: new Uint16Array(2),
    b1: new Uint16Array(2),
    a2: new Uint16Array(2),
    b2: new Uint16Array(2),
  },
  elevation: Uint8Array.of(10, 20),
  shade: { cells: Uint32Array.of(1), values: Uint8Array.of(90) },
  roughness: { nodes: new Uint32Array(0), values: new Uint8Array(0) },
  roads: { nodes: Uint32Array.of(6) },
  objects: {
    types: ['tree'],
    nodes: Uint32Array.of(1),
    type: Uint16Array.of(0),
    level: Uint8Array.of(5),
    owners: { nodes: Uint32Array.of(1), seats: Uint8Array.of(3) },
  },
  fish: [{ hx: 3, hy: 1, count: 4 }],
  picks: { transitions: new Uint32Array(0) },
};

/** The units of the map's script, linked to each other. */
const SCRIPT = {
  units: [
    { id: 'u1', kind: 'building', hx: 0, hy: 0, seat: 0, house: 'house', level: 0 },
    { id: 'u2', kind: 'person', hx: 1, hy: 1, seat: 0, tribe: 'viking', job: 'woman', attachedTo: ['u1'] },
    { id: 'u3', kind: 'person', hx: 2, hy: 1, seat: 0, tribe: 'viking', job: 'man' },
  ],
  families: [{ kind: 'marry', woman: 'u2', man: 'u3' }],
};

test('the windows name their targets, and the size defaults to the plan’s large map', () => {
  assert.equal(WINDOWS.wide.targetP95Ms, 20);
  assert.deepEqual(parseMapSize(undefined), { width: 650, height: 650 });
  assert.deepEqual(parseMapSize('1000x800'), { width: 1000, height: 800 });
  assert.equal(parseMapSize('source'), null);
  assert.throws(() => parseMapSize('650'), /WxH or source/);
});

/** More swarms than the mirrored fixture gets. */
const MOST_FISH = 500;

test('a mirrored map reflects its cell lanes, node sets and objects at each seam', () => {
  const map = mirrorTerrain(SOURCE, 5, 2, MOST_FISH);
  assert.deepEqual([...map.elevation], [10, 20, 20, 10, 10, 10, 20, 20, 10, 10]);
  assert.deepEqual([...map.ground.a], [0, 1, 1, 0, 0, 0, 1, 1, 0, 0]);
  assert.ok(map.elevation instanceof Uint8Array);
  // Cell 1 reflects onto columns 1 and 2 of both 5-cell rows.
  assert.deepEqual([...map.shade.cells], [1, 2, 6, 7]);
  assert.deepEqual([...map.shade.values], [90, 90, 90, 90]);
  // Node (1, 0) reflects onto columns 1, 6 and 9 of the 10-node rows 0 and 3.
  assert.deepEqual([...map.objects.nodes], [1, 6, 9, 31, 36, 39]);
  assert.deepEqual([...map.objects.level], [5, 5, 5, 5, 5, 5]);
  assert.deepEqual([...map.objects.owners.seats], [3, 3, 3, 3, 3, 3]);
  // Node (2, 1) of the road reflects onto columns 2 and 5 of node rows 1 and 2.
  assert.deepEqual([...map.roads.nodes], [12, 15, 22, 25]);
  assert.deepEqual(
    map.fish.map(({ hx, hy }) => [hx, hy]),
    [
      [3, 1],
      [4, 1],
      [3, 2],
      [4, 2],
    ],
  );
});

test('every mirrored tile copies the units, each link following its own copy', () => {
  const { units, families } = mirrorUnits(SCRIPT, SOURCE, 5, 2);
  const at = (id) => {
    const unit = units.find((candidate) => candidate.id === id);
    return [unit?.hx, unit?.hy];
  };
  assert.deepEqual(
    units.filter((unit) => unit.kind === 'building').map(({ hx, hy }) => [hx, hy]),
    [
      [0, 0],
      [7, 0],
      [8, 0],
      [0, 3],
      [7, 3],
      [8, 3],
    ],
  );
  assert.equal(new Set(units.map((unit) => unit.id)).size, units.length);
  const woman = units.find((unit) => unit.job === 'woman' && unit.hx === 6);
  assert.deepEqual(woman?.attachedTo?.map(at), [[7, 0]]);
  assert.deepEqual(
    [at(families[1].woman), at(families[1].man)],
    [
      [6, 1],
      [5, 1],
    ],
  );
  // The last column of tiles cuts the man off, and his marriage with him.
  assert.equal(families.length, 4);
});

test('a mirrored map keeps no more fish swarms than a terrain document lists', () => {
  assert.deepEqual(
    mirrorTerrain(SOURCE, 5, 2, 3).fish.map(({ hx, hy }) => [hx, hy]),
    [
      [3, 1],
      [4, 1],
      [3, 2],
    ],
  );
});

test('the unit edit row leaves the first move out and takes the median of the rest', () => {
  assert.deepEqual(unitEditSummary([900, 120, 100, 180, 140, 160]), {
    moves: 5,
    medianMs: 140,
    minMs: 100,
    maxMs: 180,
  });
  assert.deepEqual(unitEditSummary([900]), { moves: 0, medianMs: null, minMs: null, maxMs: null });
});

test('a stroke path visits one stamp a step, back and forth inside its span', () => {
  // A stamp every 2 vertices at zoom 0.5: 68 px along a row, 38 px down at a turn.
  const path = strokePath({ x: 500, y: 300 }, 2, 0.5, 6, 200);
  assert.deepEqual(path, [
    { x: 568, y: 300 },
    { x: 568, y: 338 },
    { x: 500, y: 338 },
    { x: 432, y: 338 },
    { x: 432, y: 376 },
    { x: 500, y: 376 },
  ]);
});

test('a stroke summary leaves the first stamp out of its quantiles', () => {
  assert.deepEqual(strokeSummary([40, 2, 4, 6], 2000), {
    stamps: 4,
    stampsPerSecond: 2,
    firstMs: 40,
    medianMs: 4,
    p95Ms: 6,
    maxMs: 6,
  });
  assert.equal(strokeSummary([], 2000).medianMs, null);
});

test('the parts of a run are all of them unless some are named, in their order', () => {
  assert.deepEqual(parseParts(undefined), ['windows', 'unitEdit', 'strokes', 'placing']);
  assert.deepEqual(parseParts('strokes, windows'), ['windows', 'strokes']);
  assert.throws(() => parseParts('stamps'), /ON_BENCH_EDITOR_PARTS/);
});

test('the windows of a run are all of them unless some are named, in their order', () => {
  assert.deepEqual(
    parseWindows(undefined).map(([name]) => name),
    Object.keys(WINDOWS),
  );
  assert.deepEqual(
    parseWindows('panWideHeights, wide').map(([name]) => name),
    ['wide', 'panWideHeights'],
  );
  assert.throws(() => parseWindows('heights'), /ON_BENCH_EDITOR_WINDOWS/);
});

test('a diagonal path ends on its far corner in even steps', () => {
  assert.deepEqual(diagonalPath({ x: 0, y: 0 }, { x: 90, y: 30 }, 3), [
    { x: 30, y: 10 },
    { x: 60, y: 20 },
    { x: 90, y: 30 },
  ]);
});
