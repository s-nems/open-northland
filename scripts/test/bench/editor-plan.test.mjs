import assert from 'node:assert/strict';
import test from 'node:test';
import {
  intervalQuantiles,
  mirrorEntities,
  mirrorTerrain,
  parseMapSize,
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
const ENTITIES = {
  buildings: [{ name: 'house', level: 0, player: 0, hx: 0, hy: 0 }],
  humans: [
    { tribe: 'viking', role: 'woman', player: 0, hx: 1, hy: 1, attach: [{ hx: 0, hy: 0, slot: 0 }] },
    { tribe: 'viking', role: 'man', player: 0, hx: 2, hy: 1 },
  ],
  animals: [],
  vehicles: [],
  guides: [],
  familyLinks: [{ kind: 'marry', woman: { hx: 1, hy: 1 }, man: { hx: 2, hy: 1 } }],
};

test('the windows name their targets, and the size defaults to the plan’s large map', () => {
  assert.equal(WINDOWS.wide.targetP95Ms, 20);
  assert.deepEqual(parseMapSize(undefined), { width: 650, height: 650 });
  assert.deepEqual(parseMapSize('1000x800'), { width: 1000, height: 800 });
  assert.equal(parseMapSize('source'), null);
  assert.throws(() => parseMapSize('650'), /WxH or source/);
});

test('a mirrored map reflects its cell lanes, node sets and objects at each seam', () => {
  const map = mirrorTerrain(SOURCE, 5, 2);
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
  const entities = mirrorEntities(ENTITIES, SOURCE, 5, 2);
  assert.deepEqual(
    entities.buildings.map(({ hx, hy }) => [hx, hy]),
    [
      [0, 0],
      [7, 0],
      [8, 0],
      [0, 3],
      [7, 3],
      [8, 3],
    ],
  );
  const woman = entities.humans.find((human) => human.role === 'woman' && human.hx === 6);
  assert.deepEqual(woman?.attach, [{ hx: 7, hy: 0, slot: 0 }]);
  assert.deepEqual(entities.familyLinks[1], {
    kind: 'marry',
    woman: { hx: 6, hy: 1 },
    man: { hx: 5, hy: 1 },
  });
  // The last column of tiles cuts the man off, and his marriage with him.
  assert.equal(entities.familyLinks.length, 4);
});

test('frame intervals give their quantiles and the frames past the budget', () => {
  const intervals = [...Array.from({ length: 98 }, () => 8), 30, 40];
  assert.deepEqual(intervalQuantiles(intervals, 20), {
    frames: 100,
    p50: 8,
    p95: 8,
    p99: 40,
    max: 40,
    overBudget: 2,
  });
});
