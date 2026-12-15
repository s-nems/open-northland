import {
  GROUND_LAND,
  GROUND_VOID,
  GROUND_WATER,
  HEX_EDGE_COUNT,
  hexEdgeNeighbourX,
  hexEdgeNeighbourY,
} from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  continentLabels,
  MIN_CONTINENT_NODES,
  NO_CONTINENT,
  nodeContinents,
} from '../../src/derive/continents.js';

const KIND_OF: Readonly<Record<string, number>> = { L: GROUND_LAND, W: GROUND_WATER, V: GROUND_VOID };

describe('continent labels', () => {
  it('numbers regions of one kind of 20 nodes or more by their first node, and 0 for the rest and void', () => {
    // biome-ignore format: one row of lattice nodes per line
    const grid = [
      'LLLLLVWWWWWWVVVVVVVV',
      'LLLLLVWWWWWWVVVVVVVV',
      'LLLLLVWWLWWWVVVVVVVV',
      'LLLLLVWWWWWWVVLLLLLL',
      'VVVVVVVVVVVVVVLLLLLL',
      'WWWWWWWWWWWWWWWWWWWV',
    ];
    const kinds = grid.flatMap((row) => [...row].map((kind) => KIND_OF[kind] ?? GROUND_VOID));
    const labels = continentLabels(kinds, grid[0]?.length ?? 0, grid.length);
    // The 20 land nodes and the 23 water nodes around a 1-node island are continents; the 19 water
    // nodes of the last row and the 12 land nodes joined across odd row 3 are not.
    // biome-ignore format: one row of lattice nodes per line
    expect([...labels].join('').match(/.{20}/g)).toEqual([
      '11111022222200000000',
      '11111022222200000000',
      '11111022022200000000',
      '11111022222200000000',
      '00000000000000000000',
      '00000000000000000000',
    ]);
  });

  it('numbers the regions as a flood from each first node does, over random lattices', () => {
    let state = SEED;
    const draw = (n: number): number => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state % n;
    };
    for (let lattice = 0; lattice < LATTICES; lattice++) {
      const width = 1 + draw(40);
      const height = 1 + draw(40);
      // Each node copies the kind west or north of it, or draws one: blobs, strips and single nodes.
      const kinds: number[] = [];
      for (let node = 0; node < width * height; node++) {
        const copied = draw(2) === 0 ? kinds[node - 1] : kinds[node - width];
        kinds.push(draw(BLOB_ODDS) === 0 || copied === undefined ? draw(3) : copied);
      }
      expect([...continentLabels(kinds, width, height)]).toEqual(floodLabels(kinds, width, height));
    }
  });

  it('tells nodes apart as the labels do, over random lattices', () => {
    let state = SEED;
    const draw = (n: number): number => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state % n;
    };
    const KINDS = [GROUND_LAND, GROUND_WATER, GROUND_VOID];
    for (let lattice = 0; lattice < LATTICES; lattice++) {
      const width = 8 + draw(40);
      const height = 8 + draw(40);
      // Mostly one kind in blobs, so regions of every size form, some under a continent.
      const main = KINDS[draw(KINDS.length)] ?? GROUND_LAND;
      const kinds = Array.from({ length: width * height }, () =>
        draw(BLOB_ODDS) === 0 ? (KINDS[draw(KINDS.length)] ?? GROUND_LAND) : main,
      );
      for (let blob = draw(BLOBS); blob > 0; blob--) {
        const at = draw(width * height);
        const kind = KINDS[draw(KINDS.length)] ?? GROUND_LAND;
        for (let dy = 0; dy < 4; dy++)
          for (let dx = 0; dx < 6; dx++) {
            const node = at + dy * width + dx;
            if (node < kinds.length) kinds[node] = kind;
          }
      }
      const labels = continentLabels(kinds, width, height);
      const nodes = Array.from({ length: 1 + draw(MAX_NODES) }, () => draw(width * height + 2) - 1);
      const found = nodeContinents(kinds, width, height, nodes);
      nodes.forEach((node, at) => {
        const label = labels[node] ?? NO_CONTINENT;
        expect(found[at] === NO_CONTINENT).toBe(label === NO_CONTINENT);
        nodes.forEach((other, to) => {
          if (label === NO_CONTINENT) return;
          expect(found[at] === found[to]).toBe(label === (labels[other] ?? NO_CONTINENT));
        });
      });
    }
  });
});

const SEED = 5;
const LATTICES = 300;
const BLOB_ODDS = 3;
const BLOBS = 12;
const MAX_NODES = 12;

/** The definition of the continents, one flood per region from its first node. */
function floodLabels(kinds: readonly number[], width: number, height: number): number[] {
  const region = kinds.map(() => 0);
  const sizes = [0];
  for (let first = 0; first < kinds.length; first++) {
    if (region[first] !== 0) continue;
    const id = sizes.length;
    const stack = [first];
    region[first] = id;
    let size = 0;
    for (let node = stack.pop(); node !== undefined; node = stack.pop()) {
      size++;
      const hx = node % width;
      const hy = (node - hx) / width;
      for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
        const x = hexEdgeNeighbourX(hx, hy, edge);
        const y = hexEdgeNeighbourY(hy, edge);
        const next = y * width + x;
        if (x < 0 || y < 0 || x >= width || y >= height || region[next] !== 0) continue;
        if (kinds[next] !== kinds[node]) continue;
        region[next] = id;
        stack.push(next);
      }
    }
    sizes.push(kinds[first] === GROUND_VOID ? 0 : size);
  }
  const numbers = sizes.map(() => NO_CONTINENT);
  let continents = 0;
  sizes.forEach((size, id) => {
    if (size >= MIN_CONTINENT_NODES) numbers[id] = ++continents;
  });
  return region.map((id) => numbers[id] ?? NO_CONTINENT);
}
