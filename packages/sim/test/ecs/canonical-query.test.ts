import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng.js';
import type { Entity } from '../../src/ecs/world.js';
import { defineComponent, World } from '../../src/ecs/world.js';

const P = defineComponent<{ n: number }>('CanonicalQueryP', 'economy');
const Q = defineComponent<{ n: number }>('CanonicalQueryQ', 'economy');
const R = defineComponent<{ n: number }>('CanonicalQueryR', 'economy');
const Unused = defineComponent<{ n: number }>('CanonicalQueryUnused', 'economy');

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

  it('matches a sorted query when lists settle between rare queries and stay snapshots', () => {
    const w = new World();
    const rng = new Rng(11);
    const entities: Entity[] = [];
    const components = [P, Q, R];
    const queryEvery = 150;
    const held: Array<{ list: readonly Entity[]; copy: Entity[] }> = [];
    const hold = (list: readonly Entity[]): readonly Entity[] => {
      held.push({ list, copy: [...list] });
      return list;
    };
    let jointSettledInsideNote = false;
    const joints = Reflect.get(Reflect.get(w, 'canonicalQueries'), 'joints') as Array<{
      pendingCount: number;
    }>;
    for (let step = 0; step < 3000; step++) {
      const pendingBefore = joints.map((j) => j.pendingCount);
      const roll = rng.int(10);
      if (roll < 2 || entities.length === 0) {
        // Born carrying all three, so a later removal or re-add moves the joints too.
        const e = w.create();
        for (const c of components) w.add(e, c, { n: step });
        entities.push(e);
      } else {
        const e = entities[rng.int(entities.length)];
        const c = components[rng.int(components.length)];
        if (e === undefined || c === undefined || !w.isAlive(e)) continue;
        if (roll === 2) w.destroy(e);
        else if (roll < 5) w.remove(e, c);
        else w.add(e, c, { n: step });
      }
      if (step % queryEvery === 0) {
        expect(hold(w.canonicalQuery(P))).toEqual(sortedQuery(w, P));
        expect(hold(w.canonicalQuery(Q, P))).toEqual(sortedQuery(w, Q, P));
        expect(hold(w.canonicalQuery(P, Q, R))).toEqual(sortedQuery(w, P, Q, R));
      } else if (joints.some((j, i) => j.pendingCount < (pendingBefore[i] ?? 0))) {
        jointSettledInsideNote = true;
      }
    }
    expect(jointSettledInsideNote).toBe(true);
    expect(w.verifyCaches()).toEqual([]);
    for (const { list, copy } of held) expect(list).toEqual(copy);
  });

  it('keeps ascending order when an older entity re-enters a store', () => {
    const w = new World();
    const [a, b, c] = [w.create(), w.create(), w.create()];
    for (const e of [a, b, c]) w.add(e, P, { n: 0 });
    expect(w.canonicalQuery(P)).toEqual([a, b, c]);
    w.remove(a, P);
    w.add(a, P, { n: 1 }); // the store now iterates b, c, a
    expect([...w.query(P)]).toEqual([b, c, a]);
    expect(w.canonicalQuery(P)).toEqual([a, b, c]);
  });

  it('serves one list until its own membership changes', () => {
    const w = new World();
    const e = w.create();
    w.add(e, P, { n: 0 });
    w.add(e, Q, { n: 0 });
    const single = w.canonicalQuery(P);
    const joint = w.canonicalQuery(P, Q);
    w.add(e, P, { n: 1 });
    expect(w.canonicalQuery(P)).toBe(single);
    expect(w.canonicalQuery(P, Q)).toBe(joint);
    // A required component's membership moves, but not for an entity the joint could hold.
    const other = w.create();
    w.add(other, P, { n: 0 });
    expect(w.canonicalQuery(P)).toEqual([e, other]);
    expect(w.canonicalQuery(P, Q)).toBe(joint);
    // A held list is a snapshot: a later membership change hands out a new list and leaves it alone.
    w.remove(e, Q);
    expect(w.canonicalQuery(P, Q)).toEqual([]);
    expect(joint).toEqual([e]);
    w.add(other, Q, { n: 0 });
    expect(w.canonicalQuery(Q, P)).toEqual([other]);
    expect(w.canonicalQuery(P, Q)).toEqual([other]);
  });

  it('keeps serving the same list when changes since the last query cancel out', () => {
    const w = new World();
    const [a, b] = [w.create(), w.create()];
    for (const e of [a, b]) w.add(e, P, { n: 0 });
    const held = w.canonicalQuery(P);
    w.remove(a, P);
    w.add(a, P, { n: 1 });
    w.destroy(w.create());
    expect(w.canonicalQuery(P)).toBe(held);
    expect(held).toEqual([a, b]);
  });

  it('bounds the changes a list nobody queries any more keeps pending', () => {
    const w = new World();
    const e = w.create();
    w.add(e, P, { n: 0 });
    w.canonicalQuery(P);
    for (let i = 0; i < 10_000; i++) {
      w.remove(e, P);
      w.add(e, P, { n: i });
    }
    const members = Reflect.get(Reflect.get(w, 'canonicalQueries'), 'members') as Map<
      unknown,
      { pending: Entity[]; pendingCount: number }
    >;
    expect(members.get(P)?.pendingCount).toBeLessThanOrEqual(100);
    expect(members.get(P)?.pending.length).toBeLessThanOrEqual(100);
    expect(w.canonicalQuery(P)).toEqual([e]);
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

  it('answers empty for an unregistered component and tracks it once it exists', () => {
    const w = new World();
    expect(w.canonicalQuery()).toEqual([]);
    expect(w.canonicalQuery(Unused)).toEqual([]);
    const e = w.create();
    w.add(e, P, { n: 0 });
    expect(w.canonicalQuery(P, Unused)).toEqual([]);
    w.add(e, Unused, { n: 0 });
    expect(w.canonicalQuery(P, Unused)).toEqual([e]);
    expect(w.canonicalQuery(Unused)).toEqual([e]);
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
  it('lends the same members as a canonical query from two arrays it reuses', () => {
    const w = new World();
    const rng = new Rng(13);
    // Both stores exist from the start, so no ask is answered with the shared empty list.
    const first = w.create();
    w.add(first, P, { n: 0 });
    w.add(first, Q, { n: 0 });
    const entities: Entity[] = [first];
    const lent = new Set<readonly Entity[]>();
    for (let step = 0; step < 600; step++) {
      const roll = rng.int(10);
      if (roll === 0 || entities.length === 0) {
        entities.push(w.create());
      } else {
        const e = entities[rng.int(entities.length)];
        if (e === undefined || !w.isAlive(e)) continue;
        if (roll === 1) w.destroy(e);
        else if (roll < 5) w.remove(e, roll < 3 ? P : Q);
        else w.add(e, roll < 8 ? P : Q, { n: step });
      }
      const list = w.lentCanonicalQuery(P, Q);
      lent.add(list);
      expect(list).toEqual(sortedQuery(w, P, Q));
      expect(w.canonicalQuery(P, Q)).toEqual(list);
      expect(w.lentCanonicalQuery(Unused, P)).toEqual([]);
    }
    expect(lent.size).toBe(2);
    expect(w.verifyCaches()).toEqual([]);
  });
});
