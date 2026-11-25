import { describe, expect, it } from 'vitest';
import { MapScript } from '../../src/schema/maps/script.js';

describe("a map script's authored units", () => {
  it('defaults the lanes a map leaves out', () => {
    const { entities } = MapScript.parse({
      entities: {
        buildings: [{ name: 'viking barracks', level: 0, player: 1, hx: 4, hy: 6, missionId: 2 }],
        humans: [{ tribe: 'viking', role: 'builder', player: 0, hx: 2, hy: 2 }],
      },
    });
    expect(entities?.buildings[0]?.name).toBe('viking barracks');
    expect(entities?.humans[0]?.role).toBe('builder');
    expect([entities?.animals, entities?.vehicles, entities?.guides]).toEqual([[], [], []]);
  });

  it('refuses a negative half-cell and an unknown key', () => {
    const building = { name: 'x', level: 0, player: 1, hx: -1, hy: 0 };
    expect(MapScript.safeParse({ entities: { buildings: [building] } }).success).toBe(false);
    const human = { tribe: 'viking', role: 'builder', player: 0, hx: 1, hy: 1, extra: 1 };
    expect(MapScript.safeParse({ entities: { humans: [human] } }).success).toBe(false);
  });
});
