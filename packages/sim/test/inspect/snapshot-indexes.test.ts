import { describe, expect, it } from 'vitest';
import {
  type Command,
  collectPositioned,
  countedBy,
  type EntityDelta,
  type EntitySnapshot,
  entitiesWith,
  groupedBy,
  indexesOf,
  isPositioned,
  ONE,
  packSnapshotDelta,
  positionAt,
  positionedWithin,
  Simulation,
  type SnapshotDelta,
  SnapshotMirror,
  type WorldSnapshot,
} from '../../src/index.js';
import { placing } from '../fixtures/buildings.js';
import { testContent } from '../fixtures/content.js';
import { keepSettlersWalking } from '../fixtures/snapshot-parity.js';
import { grassNodeMap } from '../fixtures/terrain.js';

/** The content the tests' houses resolve in: the one each simulation here runs. */
const content = testContent();

/**
 * The views `indexesOf` serves over a mirror must equal what a walk over the mirror's entity list would
 * find, after every delta, with the same entity objects, and their state must be the maintained object
 * rather than a rebuild; a snapshot taken off the sim serves the same views by one walk.
 */

const HEADQUARTERS = 1;
const WOODCUTTER = 1;
const VIKING = 1;
const PLAYER = 0;
const OTHER_PLAYER = 1;

const SETUP = new Map<number, Command[]>([
  [1, [{ kind: 'placeBuilding', ...placing(content, HEADQUARTERS, VIKING), x: 5, y: 0 }]],
  [3, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 0, y: 0, tribe: VIKING }]],
  [4, [{ kind: 'spawnSettler', jobType: WOODCUTTER, x: 1, y: 1, tribe: VIKING }]],
]);

const RUN_TICKS = 300;
const MAP_WIDTH = 8;
const MAP_HEIGHT = 2;
/** Frames the whole test map with a margin, in tile units. */
const WHOLE_MAP = { minX: -2, minY: -2, maxX: MAP_WIDTH + 2, maxY: MAP_HEIGHT + 2 };
/** The left half of the map, so a walking settler crosses its edge. */
const LEFT_HALF = { minX: 0, minY: 0, maxX: MAP_WIDTH / 2, maxY: MAP_HEIGHT };

function has(name: string): (entity: EntitySnapshot) => boolean {
  return (entity) => Object.hasOwn(entity.components, name);
}

function ownerOf(entity: EntitySnapshot): number | undefined {
  const player = (entity.components.Owner as { player?: unknown } | undefined)?.player;
  return typeof player === 'number' ? player : undefined;
}

function tileOf(entity: EntitySnapshot, tick: number): { x: number; y: number } | null {
  const pos = positionAt(entity.components.Position, tick);
  return pos === null ? null : { x: pos.x / ONE, y: pos.y / ONE };
}

function nonNull<T>(value: T | null): T {
  if (value === null) throw new Error('expected a value');
  return value;
}

/** Element-wise identity, not deep equality: the view must hand out the snapshot's own objects. */
function expectSameObjects(actual: readonly EntitySnapshot[], expected: readonly EntitySnapshot[]): void {
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < expected.length; i++) expect(actual[i]).toBe(expected[i]);
}

const SETTLERS_BY_OWNER = countedBy((entity) => (has('Settler')(entity) ? ownerOf(entity) : undefined));

const BY_OWNER = groupedBy(ownerOf);

function expectGroupsMatchWalk(
  groups: ReadonlyMap<number, readonly EntitySnapshot[]>,
  snapshot: WorldSnapshot,
  keyOf: (entity: EntitySnapshot) => number | undefined,
): void {
  const walked = new Map<number, EntitySnapshot[]>();
  for (const entity of snapshot.entities) {
    const key = keyOf(entity);
    if (key === undefined) continue;
    const group = walked.get(key);
    if (group === undefined) walked.set(key, [entity]);
    else group.push(entity);
  }
  expect([...groups.keys()].sort()).toEqual([...walked.keys()].sort());
  for (const [key, group] of walked) expectSameObjects(groups.get(key) ?? [], group);
}

function expectIndexesMatchWalk(snapshot: WorldSnapshot): void {
  for (const name of ['Settler', 'Building', 'Position', 'Owner']) {
    expectSameObjects(entitiesWith(snapshot, name), snapshot.entities.filter(has(name)));
  }
  expectGroupsMatchWalk(indexesOf(snapshot).get(BY_OWNER), snapshot, ownerOf);
  const settlerCounts = indexesOf(snapshot).get(SETTLERS_BY_OWNER);
  const walked = new Map<number, number>();
  for (const entity of snapshot.entities) {
    const owner = has('Settler')(entity) ? ownerOf(entity) : undefined;
    if (owner !== undefined) walked.set(owner, (walked.get(owner) ?? 0) + 1);
  }
  expect(settlerCounts).toEqual(walked);
  const positioned = snapshot.entities.filter((entity) => tileOf(entity, snapshot.tick) !== null);
  expectSameObjects(
    positionedWithin(snapshot, WHOLE_MAP).sort((a, b) => a.id - b.id),
    positioned,
  );
  for (const entity of snapshot.entities)
    expect(isPositioned(snapshot, entity.id)).toBe(tileOf(entity, snapshot.tick) !== null);
  // A box query is a superset of the entities inside it; the caller filters by position.
  const inLeftHalf = positioned.filter((entity) => {
    const tile = nonNull(tileOf(entity, snapshot.tick));
    return (
      tile.x >= LEFT_HALF.minX &&
      tile.x <= LEFT_HALF.maxX &&
      tile.y >= LEFT_HALF.minY &&
      tile.y <= LEFT_HALF.maxY
    );
  });
  const queried = new Set(positionedWithin(snapshot, LEFT_HALF));
  for (const entity of inLeftHalf) expect(queried.has(entity)).toBe(true);
  // The written-over form answers the same over a buffer that outlived the previous query.
  const count = collectPositioned(snapshot, WHOLE_MAP, kept);
  expectSameObjects(
    kept.slice(0, count).sort((a, b) => a.id - b.id),
    positioned,
  );
}

/** One buffer across every check, as a per-frame caller keeps it. */
const kept: EntitySnapshot[] = [];

function settlementSim(): Simulation {
  return new Simulation({ seed: 7, content: testContent(), map: grassNodeMap(MAP_WIDTH, MAP_HEIGHT) });
}

describe('snapshot indexes over a mirror', () => {
  it('equal a walk over the mirror after every delta and keep one maintained state', () => {
    const sim = settlementSim();
    const deltas = sim.snapshotDeltas();
    const mirror = new SnapshotMirror();
    let settlers: readonly EntitySnapshot[] | null = null;
    let touchedTicks = 0;
    for (let tick = 1; tick <= RUN_TICKS; tick++) {
      for (const cmd of SETUP.get(tick) ?? []) sim.enqueueSetup(cmd);
      keepSettlersWalking(sim, MAP_WIDTH - 1);
      sim.step();
      const delta = nonNull(deltas.next());
      mirror.apply(delta);
      const mirrored = mirror.snapshot();
      expectIndexesMatchWalk(mirrored);
      const current = entitiesWith(mirrored, 'Settler');
      // The list object is the same one across deltas: maintained, not rebuilt per snapshot.
      if (settlers !== null) expect(current).toBe(settlers);
      settlers = current;
      if (delta.changeOf.length > 0) touchedTicks++;
    }
    expect(touchedTicks).toBeGreaterThan(50);
    expect(nonNull(settlers).length).toBe(2);
  });

  it('follow removals, key changes, moves and dropped components through hand-built deltas', () => {
    const MARK_A = 2;
    const MARK_B = 3;
    const markOf = (entity: EntitySnapshot): number | undefined => {
      const kind = (entity.components.Mark as { kind?: unknown } | undefined)?.kind;
      return typeof kind === 'number' ? kind : undefined;
    };
    const byMark = groupedBy(markOf);
    const byMarkRead = groupedBy(markOf, 'marks', { values: ['Mark'] });
    const at = (x: number, y: number) => ({ x: x * ONE, y: y * ONE });
    const owner = (player: number) => ({ player });
    const entry = (id: number, components: Record<string, unknown>, removed: string[] = []): EntityDelta => ({
      id,
      components,
      removed,
    });
    let tick = 0;
    const next = (touched: EntityDelta[], removed: number[] = [], rebuild = false): SnapshotDelta => {
      tick++;
      return packSnapshotDelta({ tick, sequence: tick, rebuild, touched, removed, events: [] });
    };
    const mirror = new SnapshotMirror();
    const check = (): void => {
      const snapshot = mirror.snapshot();
      expectIndexesMatchWalk(snapshot);
      expectGroupsMatchWalk(indexesOf(snapshot).get(byMark), snapshot, markOf);
      expectGroupsMatchWalk(indexesOf(snapshot).get(byMarkRead), snapshot, markOf);
      expect(mirror.verifyIndexes()).toEqual([]);
    };

    mirror.apply(
      next(
        [
          entry(1, { Settler: {}, Owner: owner(PLAYER), Position: at(1, 1) }),
          entry(2, { Building: {}, Owner: owner(PLAYER), Position: at(3, 0) }),
          entry(3, { Settler: {}, Owner: owner(OTHER_PLAYER), Position: at(1, 2), Mark: { kind: MARK_A } }),
          entry(5, { Mark: { kind: MARK_A } }),
        ],
        [],
        true,
      ),
    );
    check();
    // A removal, an owner change (group and count key) and a move into another bucket.
    mirror.apply(next([entry(1, { Owner: owner(OTHER_PLAYER) }), entry(3, { Position: at(9, 1) })], [2]));
    check();
    // Dropped components, a mark key change and a new entity.
    mirror.apply(
      next([
        entry(3, {}, ['Position', 'Settler']),
        entry(4, { Settler: {}, Owner: owner(PLAYER), Position: at(2, 2) }),
        entry(5, { Mark: { kind: MARK_B } }),
      ]),
    );
    check();
    // A move inside its bucket, and a held entity gaining a position.
    mirror.apply(next([entry(4, { Position: at(3, 1) }), entry(5, { Position: at(6, 0) })]));
    check();
    // A write that leaves the position object alone swaps the bucketed entity in place.
    mirror.apply(next([entry(1, { Mark: { kind: MARK_B } }), entry(5, {}, ['Mark'])]));
    check();
    const moved = mirror.snapshot().entities.find((entity) => entity.id === 1);
    expect(positionedWithin(mirror.snapshot(), WHOLE_MAP)).toContain(moved);
    // A rebuild drops every maintained state; the next read walks the new list.
    mirror.apply(next([entry(4, { Settler: {}, Owner: owner(PLAYER), Position: at(2, 2) })], [], true));
    check();
  });
});
