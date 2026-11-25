import assert from 'node:assert/strict';
import test from 'node:test';
import { intervalQuantiles, mirrorMap, parseMapSize, WINDOWS } from '../../bench/browser/editor-plan.mjs';

/** A 2 x 1 cell map: its node lattice is 4 x 2, with one object, one fish swarm and linked units. */
const SOURCE = {
  width: 2,
  height: 1,
  typeIds: [1, 2],
  elevation: [10, 20],
  continents: [0, 1, 2, 3, 4, 5, 6, 7],
  objects: { types: ['tree'], placements: [1, 0, 0], levels: [5], owners: [3] },
  fishSwarms: [{ hx: 3, hy: 1, kind: 'fish' }],
  entities: {
    buildings: [{ name: 'house', level: 0, player: 0, hx: 0, hy: 0 }],
    humans: [
      { tribe: 'viking', role: 'woman', player: 0, hx: 1, hy: 1, attach: [{ hx: 0, hy: 0, slot: 0 }] },
      { tribe: 'viking', role: 'man', player: 0, hx: 2, hy: 1 },
    ],
    animals: [],
    vehicles: [],
    guides: [],
    familyLinks: [{ kind: 'marry', woman: { hx: 1, hy: 1 }, man: { hx: 2, hy: 1 } }],
  },
};

test('the windows name their targets, and the size defaults to the plan’s large map', () => {
  assert.equal(WINDOWS.wide.targetP95Ms, 20);
  assert.deepEqual(parseMapSize(undefined), { width: 650, height: 650 });
  assert.deepEqual(parseMapSize('1000x800'), { width: 1000, height: 800 });
  assert.equal(parseMapSize('source'), null);
  assert.throws(() => parseMapSize('650'), /WxH or source/);
});

test('a mirrored map reflects its cell and node lanes and its objects at each seam', () => {
  const map = mirrorMap(SOURCE, 5, 2);
  assert.deepEqual(map.typeIds, [1, 2, 2, 1, 1, 1, 2, 2, 1, 1]);
  assert.deepEqual(map.elevation, [10, 20, 20, 10, 10, 10, 20, 20, 10, 10]);
  assert.equal(map.continents.length, 10 * 4);
  assert.deepEqual(map.continents.slice(0, 10), [0, 1, 2, 3, 3, 2, 1, 0, 0, 1]);
  // Node (1, 0) reflects onto columns 1, 6 and 9 of the 10-node rows 0 and 3.
  assert.deepEqual(map.objects.placements, [1, 0, 0, 6, 0, 0, 9, 0, 0, 1, 3, 0, 6, 3, 0, 9, 3, 0]);
  assert.deepEqual(map.objects.levels, [5, 5, 5, 5, 5, 5]);
  assert.deepEqual(map.objects.owners, [3, 3, 3, 3, 3, 3]);
  assert.deepEqual(
    map.fishSwarms.map(({ hx, hy }) => [hx, hy]),
    [
      [3, 1],
      [4, 1],
      [3, 2],
      [4, 2],
    ],
  );
});

test('every mirrored tile copies the units, each link following its own copy', () => {
  const { entities } = mirrorMap(SOURCE, 5, 2);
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
