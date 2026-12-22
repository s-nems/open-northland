import { SHARED_SIGHT_VIEWER } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  decodeClientMemory,
  encodeClientMemory,
} from '../../../../src/view/runtime/save-load/client-memory.js';
import type { FogMemory } from '../../../../src/view/runtime/save-load/fog-memory.js';

const MEMORY: FogMemory = {
  mapId: 'magiczny_las',
  seat: 0,
  memories: [
    {
      statics: {
        player: 0,
        reconSeeded: true,
        ghosts: [
          {
            ref: 4,
            kind: 'building',
            tileX: 5,
            tileY: 4,
            typeId: 7,
            tribe: 1,
            builtPct: 40,
            owner: 2,
            plot: [
              { col: 10, row: 8 },
              { col: 11, row: 8 },
            ],
            sign: { x: 81920, y: 65536, dx: 12, dy: -30 },
          },
          {
            ref: 9,
            kind: 'palisade',
            tileX: 8.5,
            tileY: 6,
            shiftX: -17,
            palisadeSite: 'claimed',
            palisadePosts: [{ dx: 3, dy: -2, gfxIndex: 11, variantStep: 1, builtPct: 80 }],
          },
        ],
      },
      roads: [33, 34],
    },
    { statics: { player: SHARED_SIGHT_VIEWER, reconSeeded: false, ghosts: [] }, roads: [33] },
  ],
  layer: {
    removed: [1, 2],
    held: [
      [40, 3, 12],
      [41, 5, 'ripe'],
      [42, 6, null],
    ],
  },
};

const NAMES = [{ entity: 12, pool: 'viking-male', raw: 'Harald', name: 'Ada' }];

describe('client memory in a save', () => {
  it('reads back what it wrote', () => {
    expect(decodeClientMemory(encodeClientMemory({ fog: MEMORY, names: NAMES }))).toEqual({
      fog: MEMORY,
      names: NAMES,
    });
    const blank = { mapId: null, seat: null, memories: [], layer: null };
    expect(decodeClientMemory(encodeClientMemory({ fog: blank, names: [] }))).toEqual({
      fog: blank,
      names: [],
    });
  });

  it('reads absent, foreign or malformed text as no memory instead of failing the load', () => {
    const none = { fog: null, names: [] };
    expect(decodeClientMemory(null)).toEqual(none);
    expect(decodeClientMemory('not json')).toEqual(none);
    const raw = JSON.parse(encodeClientMemory({ fog: MEMORY, names: NAMES }));
    expect(decodeClientMemory(JSON.stringify({ ...raw, version: raw.version - 1 }))).toEqual(none);
  });
});
