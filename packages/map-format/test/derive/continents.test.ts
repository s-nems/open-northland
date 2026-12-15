import { GROUND_LAND, GROUND_VOID, GROUND_WATER } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { continentLabels, NO_CONTINENT, nodeContinents } from '../../src/derive/continents.js';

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
