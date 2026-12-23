import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng.js';
import type { Entity } from '../../src/ecs/world.js';
import { defineComponent, World } from '../../src/ecs/world.js';

const P = defineComponent<{ n: number }>('CanonicalQueryP', 'economy');
const Q = defineComponent<{ n: number }>('CanonicalQueryQ', 'economy');
const R = defineComponent<{ n: number }>('CanonicalQueryR', 'economy');

function sortedQuery(w: World, ...required: Parameters<World['query']>): Entity[] {
  return [...w.query(...required)].sort((a, b) => a - b);
}

describe('World.canonicalQuery', () => {
  it('matches a sorted query through adds, re-adds, removes and destroys', () => {
    const w = new World();
    const rng = new Rng(7);
    const entities: Entity[] = [];
    const components = [P, Q, R];
    for (let step = 0; step < 400; step++) {
      const roll = rng.int(10);
      if (roll === 0 || entities.length === 0) {
        entities.push(w.create());
      } else {
        const e = entities[rng.int(entities.length)];
        const c = components[rng.int(components.length)];
        if (e === undefined || c === undefined || !w.isAlive(e)) continue;
        if (roll === 1) w.destroy(e);
        else if (roll < 5) w.remove(e, c);
        else w.add(e, c, { n: step }); // a re-add replaces the value without changing membership
      }
      // Query both shapes every few steps so the lists are updated incrementally, not rebuilt once.
      if (step % 3 === 0) {
        expect(w.canonicalQuery(P)).toEqual(sortedQuery(w, P));
        expect(w.canonicalQuery(Q, P)).toEqual(sortedQuery(w, Q, P));
        expect(w.canonicalQuery(P, Q, R)).toEqual(sortedQuery(w, P, Q, R));
        expect(w.verifyCaches()).toEqual([]);
      }
    }
  });

  it('verifyCaches reports a reader that edited a shared list', () => {
    const w = new World();
    const e = w.create();
    w.add(e, P, { n: 0 });
    w.add(e, Q, { n: 0 });
    (w.canonicalQuery(P) as Entity[]).push(99 as Entity);
    (w.canonicalQuery(P, Q) as Entity[]).pop();
    expect(w.verifyCaches()).toEqual([
      "canonicalQuery(CanonicalQueryP) diverges from the stores - a missed change or a reader's edit",
      "canonicalQuery(CanonicalQueryP, CanonicalQueryQ) diverges from the stores - a missed change or a reader's edit",
    ]);
  });

  it('verifyCaches reports a tracked list that drifted from its store', () => {
    const w = new World();
    const e = w.create();
    w.add(e, P, { n: 0 });
    w.add(e, Q, { n: 0 });
    w.canonicalQuery(P, Q);
    expect(w.verifyCaches()).toEqual([]);
    // No public seam can produce this: the missed update the verifier exists for.
    const members = Reflect.get(Reflect.get(w, 'canonicalQueries'), 'members') as Map<
      unknown,
      { ids: Entity[] }
    >;
    members.get(P)?.ids.push(99 as Entity);
    expect(w.verifyCaches()).toEqual([
      "canonicalQuery(CanonicalQueryP) diverges from the stores - a missed change or a reader's edit",
    ]);
  });

  it('leaves a held list as it was when the membership changes later', () => {
    const w = new World();
    const e = w.create();
    w.add(e, P, { n: 0 });
    w.add(e, Q, { n: 0 });
    const joint = w.canonicalQuery(P, Q);
    const other = w.create();
    w.add(other, P, { n: 0 });
    // A held list is a snapshot: a later membership change hands out a new list and leaves it alone.
    w.remove(e, Q);
    expect(w.canonicalQuery(P, Q)).toEqual([]);
    expect(joint).toEqual([e]);
    w.add(other, Q, { n: 0 });
    expect(w.canonicalQuery(Q, P)).toEqual([other]);
    expect(w.canonicalQuery(P, Q)).toEqual([other]);
  });
});
