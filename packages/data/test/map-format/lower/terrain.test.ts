import { describe, expect, it } from 'vitest';
import { groundTable } from '../../../src/map-format/derive/ground.js';
import { lowerTerrain } from '../../../src/map-format/lower/terrain.js';
import type { DecodedTerrain } from '../../../src/map-format/terrain-lanes.js';
import { MAP_FORMAT_VERSION } from '../../../src/map-format/version.js';
import { GROUND_VIEW, groundMap, PATTERN } from '../../support/ground.js';

const SIDE = 8;
const TABLE = groundTable(GROUND_VIEW);
/** Node `(hx, hy)` of the `2 * SIDE`-wide lattice. */
const node = (hx: number, hy: number): number => hy * 2 * SIDE + hx;

/** Meadow with a lake over its left half, a tree, two owned walls and a swarm in the lake. */
function terrain(fish: DecodedTerrain['fish'] = [{ hx: 3, hy: 6, count: 12 }]): DecodedTerrain {
  const map = groundMap(SIDE, SIDE, PATTERN.meadow);
  map.paint(
    PATTERN.water,
    Array.from({ length: SIDE * SIDE }, (_, cell) => [cell % SIDE, Math.floor(cell / SIDE)] as const).filter(
      ([column]) => column < SIDE / 2,
    ),
  );
  const cells = SIDE * SIDE;
  return {
    header: { document: 'terrain', format: MAP_FORMAT_VERSION, map: 'wyspa' },
    width: SIDE,
    height: SIDE,
    materials: { names: ['meadow green'], cells: new Uint16Array(cells) },
    ground: { ...map.ground, a: Uint16Array.from(map.ground.a), b: Uint16Array.from(map.ground.b) },
    transitions: {
      names: ['meadow water'],
      layers: [
        {
          a: Uint16Array.from({ length: cells }, (_, cell) => (cell === 6 ? 3 : 0)),
          b: new Uint16Array(cells),
        },
        { a: new Uint16Array(cells), b: new Uint16Array(cells) },
      ],
    },
    elevation: new Uint8Array(cells),
    shade: { cells: Uint32Array.of(13), values: Uint8Array.of(90) },
    roughness: { nodes: Uint32Array.of(node(13, 4)), values: Uint8Array.of(4) },
    roads: { nodes: new Uint32Array(0) },
    objects: {
      names: ['tree pine', 'wall h'],
      nodes: Uint32Array.of(node(12, 2), node(13, 3), node(14, 3)),
      types: Uint16Array.of(0, 1, 1),
      levels: Uint8Array.of(3, 100, 100),
      owners: { nodes: Uint32Array.of(node(13, 3), node(14, 3)), seats: Uint8Array.of(2, 0) },
    },
    fish,
    picks: { transitions: new Uint32Array(0) },
  };
}

describe('terrain lowering', () => {
  it('gives the objects as placement triples with a level and an owner each', () => {
    expect(lowerTerrain(terrain(), TABLE).objects).toEqual({
      types: ['tree pine', 'wall h'],
      placements: [12, 2, 0, 13, 3, 1, 14, 3, 1],
      levels: [3, 100, 100],
      owners: [null, 2, 0],
    });
  });

  it('writes the exceptions over the computed lanes and numbers the water under a swarm', () => {
    const lowered = lowerTerrain(terrain(), TABLE);
    const lake = lowered.continents[node(3, 6)];
    expect(lake).toBeGreaterThan(0);
    expect(lake).not.toBe(lowered.continents[node(13, 6)]);
    expect(lowered.fishSwarms).toEqual([{ hx: 3, hy: 6, count: 12 }]);
    expect(lowered.brightness[13]).toBe(90);
    expect(lowered.roughness[node(13, 4)]).toBe(4);
    expect(lowered.transitions.a1[6]).toBe(3);
    expect(lowered.lattice.kinds).toHaveLength(4 * SIDE * SIDE);
  });

  it('lowers the old spelling of a renamed pattern, transition or object as the name it has now', () => {
    const stored = terrain();
    const old = (name: string) => `${name} before`;
    const renamed: DecodedTerrain = {
      ...stored,
      ground: { ...stored.ground, names: stored.ground.names.map(old) },
      transitions: { ...stored.transitions, names: stored.transitions.names.map(old) },
      objects: { ...stored.objects, names: stored.objects.names.map(old) },
    };
    const aliases = (names: readonly string[]) => Object.fromEntries(names.map((name) => [old(name), name]));
    expect(
      lowerTerrain(renamed, TABLE, {
        patterns: aliases(stored.ground.names),
        transitions: aliases(stored.transitions.names),
        landscape: aliases(stored.objects.names),
      }),
    ).toEqual(lowerTerrain(stored, TABLE));
  });
});
