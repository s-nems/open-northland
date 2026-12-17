import { describe, expect, it } from 'vitest';
import { resolveVikingBuilding, VIKING_BUILDINGS } from '../../src/catalog/buildings.js';

/**
 * The committed viking-building catalog is the single source of truth for name → typeId - its pure
 * shape and lookup contract, self-verifiable on any checkout. The pin back to the pipeline's real
 * output (id + kind match, bound viking bobs) lives in the real-content suite
 * (`test/real-content/catalog/viking-buildings.test.ts` of `packages/app`).
 */

describe('viking building catalog', () => {
  it('has a unique typeId and id per entry', () => {
    expect(new Set(VIKING_BUILDINGS.map((b) => b.typeId)).size).toBe(VIKING_BUILDINGS.length);
    expect(new Set(VIKING_BUILDINGS.map((b) => b.id)).size).toBe(VIKING_BUILDINGS.length);
  });
});

describe('viking building lookups', () => {
  it('resolves by id or typeId and throws on an unknown ref', () => {
    expect(resolveVikingBuilding('headquarters').typeId).toBe(1);
    expect(resolveVikingBuilding(1).id).toBe('headquarters');
    expect(() => resolveVikingBuilding('nope')).toThrow();
    expect(() => resolveVikingBuilding(999)).toThrow();
  });
});
