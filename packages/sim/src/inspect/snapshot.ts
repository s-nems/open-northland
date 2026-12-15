import type { SimEvent } from '../core/events.js';
import { isPlainRecord } from '../core/plain-value.js';
import type { Entity, World } from '../ecs/world.js';
import { cloneEvents, snapshotClonesFor } from './snapshot-clones.js';

/**
 * The detached view render and audio read instead of the live component stores, taken after a `step()`
 * completes. Every value is plain data with no class instances or live `Map`s, so a consumer can never
 * reach the live store and the whole structure survives the structured clone algorithm at a worker
 * boundary. Not a save format.
 */
export interface WorldSnapshot {
  readonly tick: number;
  /** One entity per alive id, in canonical (ascending) order. A mirror's snapshots share one list that
   *  the mirror edits in place as deltas apply, so a consumer that keeps a snapshot past the next tick
   *  copies the list; the entity objects themselves never change. */
  readonly entities: readonly EntitySnapshot[];
  /** The one-shot events produced during the tick this snapshot was taken after. */
  readonly events: readonly SimEvent[];
}

export interface EntitySnapshot {
  readonly id: number;
  /** componentName -> a plain-cloned copy of its value (Maps become `[key, value]` arrays). Read by
   *  name: a mirror lists a component added to a held entity last, not in the live walk's order. */
  readonly components: Readonly<Record<string, unknown>>;
}

export interface HomeQualityView {
  readonly cooking: number;
  readonly lodging: number;
  readonly piety: number;
}

/** Decode one home's detached quality pools from a snapshot. */
export function homeQualityView(snapshot: WorldSnapshot, home: number): HomeQualityView | null {
  const raw = entityById(snapshot, home)?.components.HomeQuality;
  if (!isPlainRecord(raw)) return null;
  const { cooking, lodging, piety } = raw;
  if (typeof cooking !== 'number' || typeof lodging !== 'number' || typeof piety !== 'number') return null;
  return { cooking, lodging, piety };
}

/**
 * Capture a detached snapshot of the world and the tick's events at a tick boundary. Entities are
 * emitted in canonical ascending-id order and `Map` values become sorted `[key, value]` arrays, the same
 * canonical ordering `hashState` uses. An untouched entity reuses its cached clone object; a touched one
 * receives a new entity object while retaining the detached clones of unchanged components. The list is
 * rebuilt over every alive entity per call; a `SnapshotMirror` fed by `SnapshotDeltaStream` keeps one
 * per change instead. `admit` keeps the entities it holds true for and clones no other.
 */
export function takeSnapshot(
  world: World,
  tick: number,
  events: readonly SimEvent[],
  admit?: (id: Entity) => boolean,
): WorldSnapshot {
  const clones = snapshotClonesFor(world);
  clones.refresh();
  const entities: EntitySnapshot[] = [];
  const ids = world.canonicalEntities();
  // Indexed: a snapshot taken once walks every entity before its loop is optimized.
  for (let at = 0; at < ids.length; at++) {
    const id = ids[at] as Entity;
    if (admit === undefined || admit(id)) entities.push(clones.snapOf(id));
  }
  return { tick, entities, events: cloneEvents(events) };
}

/** The id tables a `SnapshotMirror` keeps beside the entity list it edits in place, by that list. */
const ID_TABLES = new WeakMap<readonly EntitySnapshot[], readonly (EntitySnapshot | undefined)[]>();

/** Answer {@link entityById} over `entities` from `byId`, indexed by entity id, which its owner keeps
 *  equal to the list. */
export function attachIdTable(
  entities: readonly EntitySnapshot[],
  byId: readonly (EntitySnapshot | undefined)[],
): void {
  ID_TABLES.set(entities, byId);
}

/**
 * The snapshot entity with `id`, or `undefined` once it has left the snapshot: from a mirror's id table, else
 * by binary search, where a narrowed view that re-orders `entities` breaks the ascending-id precondition
 * and must not be passed here.
 */
export function entityById(snapshot: WorldSnapshot, id: number): EntitySnapshot | undefined {
  const byId = ID_TABLES.get(snapshot.entities);
  if (byId !== undefined) return byId[id];
  const at = indexOfEntity(snapshot.entities, id);
  return at >= 0 ? snapshot.entities[at] : undefined;
}

/**
 * Binary search over an ascending-id list: the index of the entity with `id`, or `-(insertion) - 1`
 * where `insertion` is the index it would take, the same encoding as a sorted-array bisect.
 */
export function indexOfEntity(entities: readonly EntitySnapshot[], id: number): number {
  let lo = 0;
  let hi = entities.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const found = entities[mid];
    if (found === undefined) break; // unreachable: mid is always within bounds
    if (found.id === id) return mid;
    if (found.id < id) lo = mid + 1;
    else hi = mid - 1;
  }
  return -lo - 1;
}

/** {@link indexOfEntity} over the ascending list from index `from` on, for ids looked up in ascending
 *  order: it gallops from `from`, so a run of nearby ids costs a few probes each. */
export function indexOfEntityFrom(list: readonly EntitySnapshot[], id: number, from: number): number {
  let lo = from;
  let step = 1;
  let hi = from;
  while (hi < list.length && (list[hi] as EntitySnapshot).id < id) {
    lo = hi + 1;
    hi = from + step;
    step *= 2;
  }
  hi = Math.min(hi, list.length - 1);
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const found = list[mid] as EntitySnapshot;
    if (found.id === id) return mid;
    if (found.id < id) lo = mid + 1;
    else hi = mid - 1;
  }
  return -lo - 1;
}
