import { describe, expect, it } from 'vitest';
import { TerrainEntities } from '../../../src/schema/maps/entities.js';

describe("a map's authored units", () => {
  it('refuses a negative half-cell and an unknown key', () => {
    const building = { houseType: 'x', set: 'y', stage: 0, player: 1, hx: -1, hy: 0 };
    expect(TerrainEntities.safeParse({ buildings: [building] }).success).toBe(false);
    const human = { tribe: 'viking', role: 'builder', player: 0, hx: 1, hy: 1, extra: 1 };
    expect(TerrainEntities.safeParse({ humans: [human] }).success).toBe(false);
  });
});
