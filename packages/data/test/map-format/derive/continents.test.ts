import { describe, expect, it } from 'vitest';
import { GROUND_LAND, GROUND_VOID, GROUND_WATER } from '../../../src/ground-lattice.js';
import { continentLabels } from '../../../src/map-format/derive/continents.js';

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
});
