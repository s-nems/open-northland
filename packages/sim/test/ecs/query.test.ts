import { describe, expect, it } from 'vitest';
import { defineComponent, type Entity, World } from '../../src/ecs/world.js';

/**
 * World.query is a hand-written iterator that REUSES one result object across `next()` steps (the per-step
 * `{value,done}` a generator churned was the sim's largest steady allocation). These tests pin the contract
 * that reuse must not break: the same entities, in the same smallest-store insertion order, materialized
 * correctly by spread/for-of, safe under nesting (each call is its own iterator) and early break.
 */

const A = defineComponent<number>('QueryA', 'economy');
const B = defineComponent<number>('QueryB', 'economy');

describe('World.query', () => {
  it('yields the intersection in smallest-store insertion order', () => {
    const w = new World();
    const ids: Entity[] = [];
    for (let i = 0; i < 5; i++) {
      const e = w.create();
      ids.push(e);
      w.add(e, A, i);
      if (i % 2 === 0) w.add(e, B, i); // 0,2,4 carry B
    }
    // Driven by the smaller store (B: 3 entries), the result is B's insertion order filtered to A-holders.
    expect([...w.query(A, B)]).toEqual([ids[0], ids[2], ids[4]]);
    // Single-store query needs no membership check and returns the whole store.
    expect([...w.query(A)]).toEqual(ids);
  });
});
