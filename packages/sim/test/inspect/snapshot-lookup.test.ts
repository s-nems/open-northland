import { describe, expect, it } from 'vitest';
import { entityById, Simulation } from '../../src/index.js';
import { testContent } from '../fixtures/content.js';

/**
 * `entityById` is the shared random-access read over a snapshot (render's selection rings, the app's
 * panels and highlights), binary-searching the canonical ascending-id order `takeSnapshot` emits.
 * Live ids are sparse because entities die, so the search can never assume `id === index`.
 */

describe('entityById', () => {
  it('resolves a real snapshot whose ids were made sparse by deaths, and misses the dead', () => {
    // The ascending-order precondition is takeSnapshot's, not the caller's, so prove the search holds
    // on the real path, and that a destroyed id answers undefined instead of a surviving neighbour.
    const sim = new Simulation({ seed: 1, content: testContent() });
    const created = Array.from({ length: 9 }, () => sim.world.create());
    const dead = created.filter((_, i) => i % 3 !== 0);
    for (const e of dead) sim.world.destroy(e);

    const live = sim.snapshot();
    expect(live.entities.map((e) => e.id)).toEqual(created.filter((e) => !dead.includes(e)));
    for (const entity of live.entities) {
      expect(entityById(live, entity.id)).toBe(entity);
    }
    for (const e of dead) expect(entityById(live, e)).toBeUndefined();
  });
});
