import { describe, expect, it } from 'vitest';
import { terrainMapToScene } from '../../../src/data/scene/terrain-scene.js';

describe('terrainMapToScene', () => {
  it("spreads a map file's road kinds over the node lattice, every other node naming none", () => {
    const scene = terrainMapToScene({
      width: 2,
      height: 1,
      roadKinds: { names: ['overlay road earth'], nodes: [1, 6], values: [0, 0] },
    });
    const names = scene.roadKinds?.names ?? [];
    const kinds = Array.from(scene.roadKinds?.kinds ?? []);
    // A 2 x 1 map has a 4 x 2 node lattice.
    expect(kinds).toHaveLength(8);
    expect(kinds.map((kind) => names[kind] ?? null)).toEqual([
      null,
      'overlay road earth',
      null,
      null,
      null,
      null,
      'overlay road earth',
      null,
    ]);
    expect(terrainMapToScene({ width: 2, height: 1 }).roadKinds).toBeUndefined();
  });
});
