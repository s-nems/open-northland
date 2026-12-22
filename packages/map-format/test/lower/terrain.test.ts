import { describe, expect, it } from 'vitest';
import { groundTable } from '../../src/derive/ground.js';
import { lowerTerrain } from '../../src/lower/terrain.js';
import type { DecodedTerrain } from '../../src/terrain/decoded.js';
import { MAP_FORMAT_VERSION } from '../../src/version.js';
import { GROUND_VIEW, groundMap, PATTERN } from '../support/ground.js';

const SIDE = 8;
const TABLE = groundTable(GROUND_VIEW);
/** Node `(hx, hy)` of the `2 * SIDE`-wide lattice. */
const node = (hx: number, hy: number): number => hy * 2 * SIDE + hx;

/** Meadow with a lake over its left half, a tree, two owned walls, a chest of wolves and a swarm in the
 *  lake. */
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
      names: ['tree pine', 'wall h', 'chest wooden'],
      nodes: Uint32Array.of(node(12, 2), node(13, 3), node(14, 3), node(15, 5)),
      types: Uint16Array.of(0, 1, 1, 2),
      levels: Uint8Array.of(3, 100, 100, 1),
      owners: { nodes: Uint32Array.of(node(13, 3), node(14, 3)), seats: Uint8Array.of(2, 0) },
      chests: [{ hx: 15, hy: 5, contents: 'wolves' }],
    },
    fish,
    picks: { transitions: new Uint32Array(0) },
  };
}

describe('terrain lowering', () => {
  it('lowers the old spelling of a renamed pattern, transition or object as the name it has now', () => {
    const roads = {
      nodes: Uint32Array.of(node(13, 4)),
      kinds: { names: ['overlay road earth'], nodes: Uint32Array.of(node(13, 4)), values: Uint16Array.of(0) },
    };
    const stored = { ...terrain(), roads };
    const old = (name: string) => `${name} before`;
    const renamed: DecodedTerrain = {
      ...stored,
      ground: { ...stored.ground, names: stored.ground.names.map(old) },
      transitions: { ...stored.transitions, names: stored.transitions.names.map(old) },
      objects: { ...stored.objects, names: stored.objects.names.map(old) },
      roads: { ...roads, kinds: { ...roads.kinds, names: roads.kinds.names.map(old) } },
    };
    const aliases = (names: readonly string[]) => Object.fromEntries(names.map((name) => [old(name), name]));
    expect(
      lowerTerrain(renamed, TABLE, {
        patterns: aliases([...stored.ground.names, ...roads.kinds.names]),
        transitions: aliases(stored.transitions.names),
        landscape: aliases(stored.objects.names),
      }),
    ).toEqual(lowerTerrain(stored, TABLE));
  });
});
