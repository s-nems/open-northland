import { describe, expect, it } from 'vitest';
import * as components from '../../src/components/index.js';
import { defineComponent } from '../../src/ecs/component.js';
import { TOUCHED_LOG_OVERFLOW_LIMIT } from '../../src/ecs/touched-log.js';
import {
  type Command,
  type Entity,
  type EntityDelta,
  type EntitySnapshot,
  type EntitySnapshotDelta,
  entityById,
  entityDeltas,
  packSnapshotDelta,
  Simulation,
  type SnapshotDelta,
  SnapshotMirror,
  type WorldSnapshot,
} from '../../src/index.js';
import { placing } from '../fixtures/buildings.js';
import { testContent } from '../fixtures/content.js';
import { expectSameWorld, keepSettlersWalking } from '../fixtures/snapshot-parity.js';
import { grassNodeMap } from '../fixtures/terrain.js';

/** The content the tests' houses resolve in: the one each simulation here runs. */
const content = testContent();

/**
 * A `SnapshotMirror` fed by `Simulation.snapshotDeltas()` must read exactly what `Simulation.snapshot()`
 * reads, keeping an untouched entity's object and an unwritten component's clone across deltas, so the
 * runtime can move from the live snapshot to the mirror (and later to a mirror behind a worker) without
 * any consumer noticing. The parity run drives a real
 * settlement; the small worlds pin the list edits and the refusals one by one.
 */

const HEADQUARTERS = 1;
const WOODCUTTER = 1;
const VIKING = 1;
const { Position, Resource } = components;

function settlementSim(): Simulation {
  return new Simulation({ seed: 7, content: testContent(), map: grassNodeMap(8, 2) });
}

/** The setup that makes a run touch, create and destroy entities: a building, spawned settlers,
 *  scenery that gets harvested and grows back. */
const SETUP = new Map<number, Command[]>([
  [1, [{ kind: 'placeBuilding', ...placing(content, HEADQUARTERS, VIKING), x: 5, y: 0 }]],
  [3, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 0, y: 0, tribe: VIKING }]],
  [4, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 1, y: 1, tribe: VIKING }]],
]);

/** The settlement map's last node column, the walkers' far end. */
const EAST_HX = 7;
const PLANT_TICK = 200;
const FELL_TICK = 250;

/** Sim bookkeeping no read view carries. */
const SimOnlyMark = defineComponent<{ until: number }>('SnapshotTestSimOnlyMark', 'settlers', {
  simOnly: true,
});

function bareResource(sim: Simulation, remaining: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: 0, y: 0 });
  sim.world.add(e, Resource, { goodType: 1, remaining, harvestAtomic: 24 });
  return e;
}

function ids(snapshot: WorldSnapshot): number[] {
  return snapshot.entities.map((e) => e.id);
}

function nonNull<T>(value: T | null): T {
  if (value === null) throw new Error('expected a value');
  return value;
}

/** The mirror's identity contract for a touched entity: the entry's values replace the written
 *  components, the previous object's clones stay for the rest, and the removed ones are gone. */
function expectPatched(entity: EntitySnapshot, before: EntitySnapshot | undefined, entry: EntityDelta): void {
  for (const [name, value] of Object.entries(entry.components))
    expect(entity.components[name]).toStrictEqual(value);
  for (const name of entry.removed) expect(name in entity.components).toBe(false);
  if (before === undefined) return;
  for (const [name, value] of Object.entries(before.components)) {
    if (name in entry.components || entry.removed.includes(name)) continue;
    expect(entity.components[name]).toBe(value);
  }
}

describe('snapshot mirror parity over a settlement run', () => {
  it('equals the live snapshot after every tick and keeps untouched entity and component identities', () => {
    const sim = settlementSim();
    const deltas = sim.snapshotDeltas();
    const mirror = new SnapshotMirror();
    let previous: WorldSnapshot | null = null;
    let touchedTicks = 0;
    let removedTicks = 0;
    let planted: Entity | null = null;
    for (let tick = 1; tick <= 400; tick++) {
      for (const cmd of SETUP.get(tick) ?? []) sim.enqueueSetup(cmd);
      keepSettlersWalking(sim, EAST_HX);
      sim.step();
      // Nothing dies in this short run on bare grass, so mint a bare entity and destroy it by hand
      // between two steps; no system reads it, and a snapshot lists it like any other.
      if (tick === PLANT_TICK) planted = sim.world.create();
      if (tick === FELL_TICK) sim.world.destroy(nonNull(planted));
      const delta = nonNull(deltas.next());
      expect(delta.tick).toBe(sim.tick);
      expect(delta.rebuild).toBe(tick === 1);
      mirror.apply(delta);
      const mirrored = mirror.snapshot();
      const live = sim.snapshot();
      expect(mirror.tick).toBe(sim.tick);
      expectSameWorld(mirrored, live);
      expect(mirrored).not.toBe(previous);
      if (previous !== null) {
        const touched = new Map(entityDeltas(delta).map((entry) => [entry.id, entry]));
        for (const entity of mirrored.entities) {
          const before = entityById(previous, entity.id);
          const entry = touched.get(entity.id);
          if (entry === undefined) {
            expect(entity).toBe(before);
          } else {
            expect(entity).not.toBe(before);
            expectPatched(entity, before, entry);
          }
        }
        for (const id of delta.removed) expect(entityById(mirrored, id)).toBeUndefined();
      }
      if (delta.changeOf.length > 0) touchedTicks++;
      if (delta.removed.length > 0) removedTicks++;
      // The mirror edits its list in place, so a snapshot kept past the tick copies it.
      previous = { ...mirrored, entities: mirrored.entities.slice() };
    }
    // The run must have exercised every edit, or the parity proves nothing.
    expect(touchedTicks).toBeGreaterThan(100);
    expect(removedTicks).toBeGreaterThan(0);
  });
});

describe('snapshot delta stream', () => {
  it('leaves a sim-only component out of deltas and snapshots', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const held = bareResource(sim, 5);
    sim.world.add(held, SimOnlyMark, { until: 7 });
    const deltas = sim.snapshotDeltas();
    const mirror = new SnapshotMirror();
    mirror.apply(nonNull(deltas.next()));
    expect(entityById(mirror.snapshot(), held)?.components).not.toHaveProperty(SimOnlyMark.name);
    sim.world.mut(held, SimOnlyMark).until = 8;
    const markOnly = nonNull(deltas.next());
    expect(markOnly.changeOf).toHaveLength(0);
    mirror.apply(markOnly);
    expect(entityById(sim.snapshot(), held)?.components).not.toHaveProperty(SimOnlyMark.name);
    expect(entityById(mirror.snapshot(), held)?.components).toStrictEqual(
      entityById(sim.snapshot(), held)?.components,
    );
  });

  it('tells apart scalar records whose keys join to the same text', () => {
    const delta = packSnapshotDelta({
      tick: 0,
      sequence: 0,
      rebuild: true,
      touched: [
        { id: 1, components: { Odd: { 'a,b': 1, c: 2 } }, removed: [] },
        { id: 2, components: { Odd: { a: 3, 'b,c': 4 } }, removed: [] },
      ],
      removed: [],
      events: [],
    });
    expect(entityDeltas(delta).map((e) => e.components.Odd)).toStrictEqual([
      { 'a,b': 1, c: 2 },
      { a: 3, 'b,c': 4 },
    ]);
  });

  it('numbers two deltas of one tick apart, so a mirror given only the second refuses it', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const node = bareResource(sim, 5);
    const deltas = sim.snapshotDeltas();
    const mirror = new SnapshotMirror();
    mirror.apply(nonNull(deltas.next()));
    sim.world.mut(node, Resource).remaining = 4;
    const first = nonNull(deltas.next());
    sim.world.mut(node, Resource).remaining = 3;
    const second = nonNull(deltas.next());
    expect(second.tick).toBe(first.tick);
    expect(() => mirror.apply(second)).toThrow(/a delta was skipped/);
    mirror.apply(first);
    mirror.apply(second);
    expect(entityById(mirror.snapshot(), node)?.components.Resource).toMatchObject({ remaining: 3 });
  });

  it('rebuilds after the touched log overflowed, and the mirror follows', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const kept = bareResource(sim, 5);
    const deltas = sim.snapshotDeltas();
    const mirror = new SnapshotMirror();
    mirror.apply(nonNull(deltas.next()));
    sim.world.destroy(kept);
    const survivors: Entity[] = [];
    for (let i = 0; i <= TOUCHED_LOG_OVERFLOW_LIMIT; i++) survivors.push(sim.world.create());
    const delta = nonNull(deltas.next());
    expect(delta.rebuild).toBe(true);
    expect(delta.removed).toEqual([]);
    mirror.apply(delta);
    expect(ids(mirror.snapshot())).toEqual(survivors);
    expectSameWorld(mirror.snapshot(), sim.snapshot());
  });
});

describe('snapshot mirror list edits', () => {
  function delta(partial: Partial<EntitySnapshotDelta>): SnapshotDelta {
    return packSnapshotDelta({
      tick: 1,
      sequence: 1,
      rebuild: false,
      touched: [],
      removed: [],
      events: [],
      ...partial,
    });
  }
  function entity(id: number, mark = 0): EntityDelta {
    return { id, components: { mark }, removed: [] };
  }
  function seeded(ids: readonly number[]): SnapshotMirror {
    const mirror = new SnapshotMirror();
    mirror.apply(delta({ tick: 0, sequence: 0, rebuild: true, touched: ids.map((id) => entity(id)) }));
    return mirror;
  }

  it('drops removed entities from the head, the middle and the tail in one pass, and keeps them as departed', () => {
    const mirror = seeded([10, 20, 30, 40, 50]);
    const before = mirror.snapshot().entities.slice();
    mirror.apply(delta({ removed: [10, 30, 50] }));
    expect(ids(mirror.snapshot())).toEqual([20, 40]);
    expect(mirror.departed).toEqual([before[0], before[2], before[4]]);
    expect(mirror.departed[0]).toBe(before[0]);
    mirror.apply(delta({ tick: 2, sequence: 2 }));
    expect(mirror.departed).toEqual([]);
  });

  it('refuses a delta out of sequence, a delta before the rebuild, and a read before any', () => {
    const empty = new SnapshotMirror();
    expect(() => empty.snapshot()).toThrow(/no delta applied/);
    expect(() => empty.apply(delta({}))).toThrow(/first delta must rebuild/);
    const mirror = seeded([10]);
    mirror.apply(delta({ tick: 1, sequence: 1 }));
    expect(() => mirror.apply(delta({ tick: 3, sequence: 3 }))).toThrow(
      /refuses delta 3: a delta was skipped/,
    );
    expect(() => mirror.apply(delta({ tick: 1, sequence: 1 }))).toThrow(/refuses delta 1/);
    expect(mirror.tick).toBe(1);
  });
});
