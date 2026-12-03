import { describe, expect, it } from 'vitest';
import { TerrainEntities } from '../../../src/schema/maps/entities.js';

describe("a map's authored units", () => {
  it('defaults the lanes a map leaves out', () => {
    const entities = TerrainEntities.parse({
      buildings: [{ houseType: 'barracks', set: 'viking', stage: 0, player: 1, hx: 4, hy: 6, missionId: 2 }],
      humans: [{ tribe: 'viking', role: 'builder', player: 0, hx: 2, hy: 2 }],
    });
    expect(entities.buildings[0]?.houseType).toBe('barracks');
    expect(entities.humans[0]?.role).toBe('builder');
    expect([entities.animals, entities.vehicles, entities.guides]).toEqual([[], [], []]);
  });

  it('refuses a negative half-cell and an unknown key', () => {
    const building = { houseType: 'x', set: 'y', stage: 0, player: 1, hx: -1, hy: 0 };
    expect(TerrainEntities.safeParse({ buildings: [building] }).success).toBe(false);
    const human = { tribe: 'viking', role: 'builder', player: 0, hx: 1, hy: 1, extra: 1 };
    expect(TerrainEntities.safeParse({ humans: [human] }).success).toBe(false);
  });
});
