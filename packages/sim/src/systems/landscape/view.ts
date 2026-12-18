import { type FootprintCell, footprintCellDx, hexDistanceBetween } from '@open-northland/data';
import { LandscapeResource, landscapeEditState, landscapeRevision } from '../../components/landscape.js';
import { BIT_MASK, WORD_SHIFT } from '../../core/bit-words.js';
import type { Entity, World } from '../../ecs/world.js';
import { type HalfCellNode, hexDistance } from '../../nav/halfcell.js';
import {
  LandscapePlacements,
  type NodeId,
  type ScriptLandscapePlacement,
  type ScriptLandscapeType,
  type TerrainGraph,
} from '../../nav/terrain/index.js';
import { countsMatchCells, sameCells } from '../footprint/geometry.js';
import { placementBlockCells } from './footprint.js';

// The live landscape as a script sees it: the map's authored placements minus the ones a script removed
// or a resource depleted, plus the script's own additions, every read costing the placements it touches.

/** The file position of an id the map never laid. */
const ABSENT = -1;

/** Whether a placement's type, undefined for one the catalog lacks, is of the kind a read asks for. */
export type LandscapeTypeTest = (type: ScriptLandscapeType | undefined) => boolean;

/** The map's authored placements, indexed once per terrain: the input is immutable. A placement is
 *  named by its file position, which also orders an area match whatever node order found it. */
class AuthoredLandscapes {
  readonly types: ReadonlyMap<number, ScriptLandscapeType>;
  readonly placements: LandscapePlacements;
  /** One past the highest authored id, where the script's own ids start. */
  readonly nextId: number;
  /** File position by id, {@link ABSENT} for an id the map skipped: ids are file positions, so dense. */
  private readonly indexById: Int32Array;
  /** Placements by anchor node as one list, node `n` owning `[nodeStarts[n], nodeStarts[n + 1])` in
   *  file order. */
  private readonly nodeStarts: Int32Array;
  private readonly nodeEntries: Int32Array;
  /** File positions by type, built on the first read: only a script that names a type pays for it. */
  private byType: ReadonlyMap<number, Int32Array> | undefined;
  /** The resource-backed placements, and those whose type holds attach points, in file order. */
  readonly resourceBacked: Int32Array;
  readonly attaching: Int32Array;
  /** The lattice the anchors were placed on. */
  readonly width: number;
  readonly height: number;

  constructor(terrain: TerrainGraph) {
    this.width = terrain.width;
    this.height = terrain.height;
    const input = terrain.landscapes?.placements ?? [];
    const placements = input instanceof LandscapePlacements ? input : LandscapePlacements.from(input);
    const types = new Map(terrain.landscapes?.types.map((type) => [type.typeId, type]));
    let nextId = 0;
    let resourceBacked = 0;
    let attaching = 0;
    const nodeStarts = new Int32Array(terrain.nodeCount + 1);
    for (let i = 0; i < placements.length; i++) {
      const id = placements.id(i);
      if (id < 0) throw new RangeError(`authored landscape id ${id} is negative`);
      nextId = Math.max(nextId, id + 1);
      if (placements.resourceBacked(i)) resourceBacked++;
      if ((types.get(placements.typeId(i))?.attach?.length ?? 0) > 0) attaching++;
      const hx = placements.hx(i);
      const hy = placements.hy(i);
      if (!terrain.inBounds(hx, hy)) continue;
      const slot = terrain.nodeAt(hx, hy) + 1;
      nodeStarts[slot] = (nodeStarts[slot] ?? 0) + 1;
    }
    for (let n = 0; n < terrain.nodeCount; n++)
      nodeStarts[n + 1] = (nodeStarts[n + 1] ?? 0) + (nodeStarts[n] ?? 0);
    const fill = nodeStarts.slice(0, terrain.nodeCount);
    const nodeEntries = new Int32Array(nodeStarts[terrain.nodeCount] ?? 0);
    const indexById = new Int32Array(nextId).fill(ABSENT);
    this.resourceBacked = new Int32Array(resourceBacked);
    this.attaching = new Int32Array(attaching);
    resourceBacked = 0;
    attaching = 0;
    for (let i = 0; i < placements.length; i++) {
      indexById[placements.id(i)] = i;
      if (placements.resourceBacked(i)) this.resourceBacked[resourceBacked++] = i;
      if ((types.get(placements.typeId(i))?.attach?.length ?? 0) > 0) this.attaching[attaching++] = i;
      const hx = placements.hx(i);
      const hy = placements.hy(i);
      if (!terrain.inBounds(hx, hy)) continue;
      const node = terrain.nodeAt(hx, hy);
      const slot = fill[node] ?? 0;
      nodeEntries[slot] = i;
      fill[node] = slot + 1;
    }
    this.types = types;
    this.placements = placements;
    this.nextId = nextId;
    this.indexById = indexById;
    this.nodeStarts = nodeStarts;
    this.nodeEntries = nodeEntries;
  }

  /** The file position of authored `id`, or {@link ABSENT}. */
  indexOf(id: number): number {
    return id >= 0 && id < this.indexById.length ? (this.indexById[id] ?? ABSENT) : ABSENT;
  }

  has(id: number): boolean {
    return this.indexOf(id) !== ABSENT;
  }

  /** Whether a placement anchored on `node`, of a type `ofType` takes when given, still stands. */
  standsAt(node: NodeId, world: World, removed: ReadonlySet<number>, ofType?: LandscapeTypeTest): boolean {
    const placements = this.placements;
    const end = this.nodeStarts[node + 1] ?? 0;
    for (let k = this.nodeStarts[node] ?? 0; k < end; k++) {
      const i = this.nodeEntries[k] ?? 0;
      const id = placements.id(i);
      if (removed.has(id)) continue;
      if (ofType !== undefined && !ofType(this.types.get(placements.typeId(i)))) continue;
      if (!placements.resourceBacked(i) || landscapeResources(world).has(id)) return true;
    }
    return false;
  }

  /** Visit the placements anchored on `node`, in file order. */
  forEachAt(node: NodeId, visit: (index: number) => void): void {
    const end = this.nodeStarts[node + 1] ?? 0;
    for (let k = this.nodeStarts[node] ?? 0; k < end; k++) visit(this.nodeEntries[k] ?? 0);
  }

  /** The file positions of the placements of `typeId`, in file order. */
  ofType(typeId: number): Int32Array {
    this.byType ??= indexByType(this.placements);
    return this.byType.get(typeId) ?? NO_POSITIONS;
  }
}

const NO_POSITIONS = new Int32Array(0);

function indexByType(placements: LandscapePlacements): ReadonlyMap<number, Int32Array> {
  const lists = new Map<number, number[]>();
  for (let i = 0; i < placements.length; i++) {
    const typeId = placements.typeId(i);
    const list = lists.get(typeId);
    if (list === undefined) lists.set(typeId, [i]);
    else list.push(i);
  }
  return new Map([...lists].map(([typeId, list]) => [typeId, Int32Array.from(list)]));
}

/** The index of each landscape input, which reads nothing of the terrain but its size, so graphs of one
 *  map that share their input share it; a graph without one keys its own. */
const authoredIndexes = new WeakMap<object, AuthoredLandscapes>();

export function authoredLandscapes(terrain: TerrainGraph): AuthoredLandscapes {
  const key = terrain.landscapes ?? terrain;
  let held = authoredIndexes.get(key);
  if (held === undefined || held.width !== terrain.width || held.height !== terrain.height) {
    held = new AuthoredLandscapes(terrain);
    authoredIndexes.set(key, held);
  }
  return held;
}

export function landscapeTypes(terrain: TerrainGraph): ReadonlyMap<number, ScriptLandscapeType> {
  return authoredLandscapes(terrain).types;
}

/** The entities standing in for resource-backed placements, by placement id. Read again after a
 *  resource is created or reaped: an index held across that may be stale or patched. */
export interface ResourceIndex {
  has(id: number): boolean;
  /** The entities standing in for placement `id` in store order, empty for none; never edited later. */
  entitiesOf(id: number): readonly Entity[];
}

const NO_ENTITIES: readonly Entity[] = [];

/** {@link ResourceIndex} kept in step with the store's membership journal: a felled tree replays one
 *  entity instead of re-reading every resource on the map. */
class LiveResources implements ResourceIndex {
  /** Per placement id its one entity, or the entities in store order when several stand for it: nearly
   *  every id has one, so it holds no list. A list is replaced, never edited, so a held one stays valid. */
  readonly byId = new Map<number, Entity | readonly Entity[]>();
  /** The placement id each indexed entity stands for, to find its bucket once its component is gone:
   *  read off {@link byId} at the first replay, which a world built only to be read never pays. */
  private ids: Map<Entity, number> | null = null;

  constructor(public generation: number) {}

  has(id: number): boolean {
    return this.byId.has(id);
  }

  entitiesOf(id: number): readonly Entity[] {
    const held = this.byId.get(id);
    return held === undefined ? NO_ENTITIES : typeof held === 'number' ? [held] : held;
  }

  get idOf(): Map<Entity, number> {
    if (this.ids === null) {
      const ids = new Map<Entity, number>();
      this.byId.forEach((held, id) => {
        if (typeof held === 'number') ids.set(held, id);
        else for (let at = 0; at < held.length; at++) ids.set(held[at] as Entity, id);
      });
      this.ids = ids;
    }
    return this.ids;
  }
}
const liveResources = new WeakMap<World, LiveResources>();

function indexResources(world: World): LiveResources {
  const live = new LiveResources(world.componentGeneration(LandscapeResource));
  const { byId } = live;
  for (const entity of world.query(LandscapeResource)) {
    const id = world.get(entity, LandscapeResource).id;
    const held = byId.get(id);
    if (held === undefined) byId.set(id, entity);
    else byId.set(id, typeof held === 'number' ? [held, entity] : [...held, entity]);
  }
  return live;
}

/** Apply one journaled entity: false when its bucket holds another entity too, whose order against it
 *  only the store knows, so the caller re-reads the store. */
function replayResource(world: World, live: LiveResources, entity: Entity): boolean {
  const before = live.idOf.get(entity);
  const after = world.tryGet(entity, LandscapeResource)?.id;
  if (before !== undefined && typeof live.byId.get(before) === 'object') return false;
  if (after !== undefined && after !== before && live.byId.has(after)) return false;
  if (before === after) return true;
  if (before !== undefined) {
    live.byId.delete(before);
    live.idOf.delete(entity);
  }
  if (after !== undefined) {
    live.byId.set(after, entity);
    live.idOf.set(entity, after);
  }
  return true;
}

export function landscapeResources(world: World): ResourceIndex {
  const generation = world.componentGeneration(LandscapeResource);
  let live = liveResources.get(world);
  if (live?.generation === generation) return live;
  if (live !== undefined) {
    const held = live;
    let exact = true;
    const replayed = world.replayMembershipSince(LandscapeResource, held.generation, (entity) => {
      if (exact) exact = replayResource(world, held, entity);
    });
    if (replayed && exact) {
      held.generation = generation;
      return held;
    }
  }
  world.journalMembership(LandscapeResource);
  const fresh = indexResources(world);
  if (live === undefined) world.registerCacheVerifier('landscapeResources', () => verifyResources(world));
  live = fresh;
  liveResources.set(world, live);
  return live;
}

/** The {@link landscapeResources} coherence verifier (`verifyCaches`): a cold read of the store must
 *  hold the same buckets in the same order. */
function verifyResources(world: World): string[] {
  const live = liveResources.get(world);
  if (live === undefined || live.generation !== world.componentGeneration(LandscapeResource)) return [];
  const fresh = indexResources(world);
  if (fresh.byId.size !== live.byId.size) {
    return [`landscapeResources holds ${live.byId.size} ids but re-derived ${fresh.byId.size}`];
  }
  for (const id of fresh.byId.keys()) {
    const entities = fresh.entitiesOf(id);
    const held = live.entitiesOf(id);
    if (held.length !== entities.length || held.some((e, k) => e !== entities[k])) {
      return [`landscapeResources bucket ${id} disagrees with the store`];
    }
  }
  return [];
}

interface RemovedIds {
  readonly revision: number;
  readonly ids: ReadonlySet<number>;
}
const removedIdSets = new WeakMap<World, RemovedIds>();

function removedIds(world: World): ReadonlySet<number> {
  const state = landscapeEditState(world);
  const held = removedIdSets.get(world);
  if (held?.revision === state.topologyRevision) return held.ids;
  const ids = new Set(state.removed);
  removedIdSets.set(world, { revision: state.topologyRevision, ids });
  return ids;
}

/** Whether the placement still stands: not removed by a script, and its backing resource, if any, not
 *  yet reaped. `resources` is read lazily, so a decor-only query never pays for the resource index. */
function standing(
  id: number,
  resourceBacked: boolean,
  removed: ReadonlySet<number>,
  resources: () => ResourceIndex,
): boolean {
  if (removed.has(id)) return false;
  return !resourceBacked || resources().has(id);
}

/**
 * The standing placements whose anchor lies within `range` map points of `point`: the authored ones in
 * file order, then the script's additions in the order they were laid. Costs the hexagon's nodes and
 * the additions, never the whole map.
 */
export function landscapesWithin(
  world: World,
  terrain: TerrainGraph,
  point: HalfCellNode,
  range: number,
): ScriptLandscapePlacement[] {
  if (range < 0) return [];
  const authored = authoredLandscapes(terrain);
  const placements = authored.placements;
  const removed = removedIds(world);
  let resourceIndex: ResourceIndex | undefined;
  const resources = (): ResourceIndex => {
    resourceIndex ??= landscapeResources(world);
    return resourceIndex;
  };
  const indexes: number[] = [];
  const collect = (i: number): void => {
    if (standing(placements.id(i), placements.resourceBacked(i), removed, resources)) indexes.push(i);
  };
  const yMin = Math.max(0, point.hy - range);
  const yMax = Math.min(terrain.height - 1, point.hy + range);
  const xMin = Math.max(0, point.hx - range);
  const xMax = Math.min(terrain.width - 1, point.hx + range);
  for (let hy = yMin; hy <= yMax; hy++) {
    for (let hx = xMin; hx <= xMax; hx++) {
      if (hexDistance({ hx, hy }, point) > range) continue;
      authored.forEachAt(terrain.nodeAt(hx, hy), collect);
    }
  }
  if (indexes.length > 1) indexes.sort((a, b) => a - b);
  const found = indexes.map((i) => placements.at(i));
  for (const placement of landscapeEditState(world).added) {
    if (
      hexDistance(placement, point) <= range &&
      standing(placement.id, placement.resourceBacked === true, removed, resources)
    ) {
      found.push(placement);
    }
  }
  return found;
}

/** A hexagon of map points around a point. */
export interface LandscapeArea {
  readonly point: HalfCellNode;
  readonly range: number;
}

/**
 * The standing placements of `typeId` within `area`, or on the whole map without one, ordered as
 * {@link landscapesWithin} orders them. Costs the placements of that type, or the area's nodes where
 * they are fewer, never the whole map, past the per-type index the first call per terrain builds.
 */
export function landscapesOfType(
  world: World,
  terrain: TerrainGraph,
  typeId: number,
  area: LandscapeArea | undefined,
): ScriptLandscapePlacement[] {
  if (area !== undefined && area.range < 0) return [];
  const authored = authoredLandscapes(terrain);
  const positions = authored.ofType(typeId);
  if (area !== undefined && areaNodeCount(terrain, area) < positions.length)
    return landscapesWithin(world, terrain, area.point, area.range).filter((p) => p.typeId === typeId);
  const inArea = (hx: number, hy: number): boolean =>
    area === undefined || hexDistanceBetween(hx, hy, area.point.hx, area.point.hy) <= area.range;
  const placements = authored.placements;
  const removed = removedIds(world);
  let resourceIndex: ResourceIndex | undefined;
  const resources = (): ResourceIndex => {
    resourceIndex ??= landscapeResources(world);
    return resourceIndex;
  };
  const found: ScriptLandscapePlacement[] = [];
  for (const i of positions) {
    const hx = placements.hx(i);
    const hy = placements.hy(i);
    if (!terrain.inBounds(hx, hy) || !inArea(hx, hy)) continue;
    if (standing(placements.id(i), placements.resourceBacked(i), removed, resources))
      found.push(placements.at(i));
  }
  for (const placement of landscapeEditState(world).added) {
    if (
      placement.typeId === typeId &&
      inArea(placement.hx, placement.hy) &&
      standing(placement.id, placement.resourceBacked === true, removed, resources)
    ) {
      found.push(placement);
    }
  }
  return found;
}

/** The nodes {@link landscapesWithin} walks for `area`: its bounding box on the map. */
function areaNodeCount(terrain: TerrainGraph, { point, range }: LandscapeArea): number {
  const columns = Math.min(terrain.width - 1, point.hx + range) - Math.max(0, point.hx - range) + 1;
  const rows = Math.min(terrain.height - 1, point.hy + range) - Math.max(0, point.hy - range) + 1;
  return Math.max(0, columns) * Math.max(0, rows);
}

/** Whether a standing placement, of a type `ofType` takes when given, is anchored on node `(hx, hy)`:
 *  {@link landscapesWithin} at range 0 finding one, without building its list. */
export function landscapeStandsAt(
  world: World,
  terrain: TerrainGraph,
  hx: number,
  hy: number,
  ofType?: LandscapeTypeTest,
): boolean {
  const removed = removedIds(world);
  const authored = authoredLandscapes(terrain);
  if (terrain.inBounds(hx, hy) && authored.standsAt(terrain.nodeAt(hx, hy), world, removed, ofType))
    return true;
  const added = landscapeEditState(world).added;
  for (let i = 0; i < added.length; i++) {
    const placement = added[i];
    if (placement === undefined || placement.hx !== hx || placement.hy !== hy) continue;
    if (removed.has(placement.id)) continue;
    if (ofType !== undefined && !ofType(authored.types.get(placement.typeId))) continue;
    if (placement.resourceBacked !== true || landscapeResources(world).has(placement.id)) return true;
  }
  return false;
}

interface AttachNodes {
  readonly revision: number;
  readonly resources: number;
  readonly nodes: ReadonlySet<NodeId>;
}
const attachNodeSets = new WeakMap<World, AttachNodes>();

/** The points the standing placements hold through their attach areas, rebuilt after an edit from the
 *  few placements whose type has one. */
export function landscapeAttachNodes(world: World, terrain: TerrainGraph): ReadonlySet<NodeId> {
  const state = landscapeEditState(world);
  const resources = world.componentGeneration(LandscapeResource);
  const held = attachNodeSets.get(world);
  if (held?.revision === state.topologyRevision && held.resources === resources) return held.nodes;
  const authored = authoredLandscapes(terrain);
  const removed = removedIds(world);
  const nodes = new Set<NodeId>();
  const hold = (id: number, typeId: number, hx: number, hy: number, resourceBacked: boolean): void => {
    const cells = authored.types.get(typeId)?.attach;
    if (cells === undefined || !standing(id, resourceBacked, removed, () => landscapeResources(world)))
      return;
    for (const cell of cells) {
      const x = hx + footprintCellDx(hy, cell);
      const y = hy + cell.dy;
      if (terrain.inBounds(x, y)) nodes.add(terrain.nodeAt(x, y));
    }
  };
  const placements = authored.placements;
  for (const i of authored.attaching) {
    hold(
      placements.id(i),
      placements.typeId(i),
      placements.hx(i),
      placements.hy(i),
      placements.resourceBacked(i),
    );
  }
  for (const p of state.added) hold(p.id, p.typeId, p.hx, p.hy, p.resourceBacked === true);
  attachNodeSets.set(world, { revision: state.topologyRevision, resources, nodes });
  return nodes;
}

export interface LandscapeBlockChange {
  readonly node: NodeId;
  readonly channel: 'walk' | 'build';
  /** True when the cell became blocked, false when its last placement went. */
  readonly entered: boolean;
}

export interface LandscapeBlocks {
  readonly terrain: TerrainGraph;
  /** Live: every view of one world shares a set per channel, so a held view reads the current cells. */
  readonly walk: ReadonlySet<NodeId>;
  readonly build: ReadonlySet<NodeId>;
  /** The placements walk-blocking each node, row-major and live like {@link walk}: positive exactly on
   *  its cells, for the dynamic overlay's array read. */
  readonly walkCounts: Uint16Array;
  /** The placements build-blocking each node, positive exactly on {@link build}'s cells. */
  readonly buildCounts: Uint16Array;
  /** The cells that entered or left the sets since the previous view. */
  readonly changes: readonly LandscapeBlockChange[];
  /** The view minted after this one, so a holder replays every change since rather than re-reading
   *  the layer. Only the last {@link RETAINED_VIEWS} stay linked: a holder whose chain no longer
   *  reaches the current view re-reads. */
  next?: LandscapeBlocks;
}

/** Views kept linked behind the current one; a placement grid left unconsulted for longer re-reads
 *  the layer once rather than growing the chain for the rest of the session. */
export const RETAINED_VIEWS = 256;

/**
 * The counted cells behind {@link landscapeBlocks}, kept in step with the edit state one placement at
 * a time. Two placements may share a cell, so a cell stays blocked until the last one holding it goes.
 */
interface BlockCounts {
  readonly terrain: TerrainGraph;
  /** Placements per node; they overlap a few deep, far below the Uint16 range. */
  readonly walk: Uint16Array;
  readonly build: Uint16Array;
  readonly walkCells: Set<NodeId>;
  readonly buildCells: Set<NodeId>;
  /** The authored ids already withdrawn, and the script placements already stamped. */
  readonly withdrawn: Set<number>;
  readonly stamped: Map<number, ScriptLandscapePlacement>;
  /** The edit revision the counts describe, and the view minted for it. */
  revision: number;
  view: LandscapeBlocks;
  /** The linked views behind the current one, oldest first. */
  readonly retained: LandscapeBlocks[];
}
const blockCounts = new WeakMap<World, BlockCounts>();

function countPlacement(
  counts: BlockCounts,
  types: ReadonlyMap<number, ScriptLandscapeType>,
  typeId: number,
  anchorHx: number,
  anchorHy: number,
  level: number,
  delta: 1 | -1,
  changes: LandscapeBlockChange[] | null,
): void {
  const type = types.get(typeId);
  if (type === undefined) return;
  const blocks = placementBlockCells(type, level);
  // Each channel through its own call rather than a list of the two: a map's first world counts every
  // placement once, before this is optimized.
  countCells(counts, 'walk', blocks.walk, counts.walk, counts.walkCells, anchorHx, anchorHy, delta, changes);
  countCells(
    counts,
    'build',
    blocks.build,
    counts.build,
    counts.buildCells,
    anchorHx,
    anchorHy,
    delta,
    changes,
  );
}

/** {@link countPlacement} of one channel's cells. */
function countCells(
  counts: BlockCounts,
  channel: 'walk' | 'build',
  cells: readonly FootprintCell[],
  held: Uint16Array,
  members: Set<NodeId>,
  anchorHx: number,
  anchorHy: number,
  delta: 1 | -1,
  changes: LandscapeBlockChange[] | null,
): void {
  const terrain = counts.terrain;
  for (let at = 0; at < cells.length; at++) {
    const cell = cells[at] as FootprintCell;
    const hx = anchorHx + footprintCellDx(anchorHy, cell);
    const hy = anchorHy + cell.dy;
    if (!terrain.inBounds(hx, hy)) continue;
    const node = terrain.nodeAt(hx, hy);
    const next = (held[node] ?? 0) + delta;
    held[node] = next;
    const entered = next === 1 && delta === 1;
    const left = next === 0;
    if (!entered && !left) continue;
    if (entered) members.add(node);
    else members.delete(node);
    changes?.push({ node, channel, entered });
  }
}

/** Count a script's placement. Resources maintain their own changing footprints through the gathering
 *  lifecycle, so a resource-backed placement counts nothing here. */
function countAdded(
  counts: BlockCounts,
  types: ReadonlyMap<number, ScriptLandscapeType>,
  p: ScriptLandscapePlacement,
  delta: 1 | -1,
  changes: LandscapeBlockChange[] | null,
): void {
  if (p.resourceBacked !== true) countPlacement(counts, types, p.typeId, p.hx, p.hy, p.level, delta, changes);
}

/** {@link countAdded} for the authored placement at file position `i`. */
function countAuthored(
  counts: BlockCounts,
  authored: AuthoredLandscapes,
  i: number,
  delta: 1 | -1,
  changes: LandscapeBlockChange[] | null,
): void {
  const p = authored.placements;
  if (p.resourceBacked(i)) return;
  countPlacement(counts, authored.types, p.typeId(i), p.hx(i), p.hy(i), p.level(i), delta, changes);
}

/** The counts of every authored placement, before any edit. */
type AuthoredCounts = Pick<BlockCounts, 'walk' | 'build' | 'walkCells' | 'buildCells'>;

/**
 * The counts of the authored placements of each landscape index, which every world on its terrain starts
 * its block counts from. A caller that builds many worlds on one terrain holds one and hands it to each
 * world; a world without one counts the placements itself and keeps no second copy.
 */
export interface LandscapeCountsCache {
  readonly byIndex: WeakMap<AuthoredLandscapes, AuthoredCounts>;
}

export function createLandscapeCountsCache(): LandscapeCountsCache {
  return { byIndex: new WeakMap() };
}

const countsCaches = new WeakMap<World, LandscapeCountsCache>();

/** Starts `world`'s landscape block counts from `cache`. */
export function useLandscapeCountsCache(world: World, cache: LandscapeCountsCache): void {
  countsCaches.set(world, cache);
}

/** Block counts of no edit yet that start from `start`, which they take as their own. */
function countsFrom(terrain: TerrainGraph, start: AuthoredCounts): BlockCounts {
  const { walk, build, walkCells, buildCells } = start;
  return {
    terrain,
    walk,
    build,
    walkCells,
    buildCells,
    withdrawn: new Set(),
    stamped: new Map(),
    revision: -1,
    view: { terrain, walk: walkCells, build: buildCells, walkCounts: walk, buildCounts: build, changes: [] },
    retained: [],
  };
}

/** Block counts of every authored placement of `terrain`. */
function countedAuthored(terrain: TerrainGraph): BlockCounts {
  const counts = countsFrom(terrain, {
    walk: new Uint16Array(terrain.nodeCount),
    build: new Uint16Array(terrain.nodeCount),
    walkCells: new Set(),
    buildCells: new Set(),
  });
  const authored = authoredLandscapes(terrain);
  for (let i = 0; i < authored.placements.length; i++) countAuthored(counts, authored, i, 1, null);
  return counts;
}

function freshCounts(world: World, terrain: TerrainGraph): BlockCounts {
  const cache = countsCaches.get(world);
  let counts: BlockCounts;
  if (cache === undefined) counts = countedAuthored(terrain);
  else {
    const index = authoredLandscapes(terrain);
    let held = cache.byIndex.get(index);
    if (held === undefined) {
      const { walk, build, walkCells, buildCells } = countedAuthored(terrain);
      held = { walk, build, walkCells, buildCells };
      cache.byIndex.set(index, held);
    }
    counts = countsFrom(terrain, {
      walk: held.walk.slice(),
      build: held.build.slice(),
      walkCells: new Set(held.walkCells),
      buildCells: new Set(held.buildCells),
    });
  }
  blockCounts.set(world, counts);
  world.registerCacheVerifier('landscapeBlocks', () => verifyBlockCounts(world, terrain));
  return counts;
}

/** Visit every on-map node a standing landscape placement blocks, read straight from the map and the
 *  edit state, the way a cold cache would build its counts: a resource-backed placement blocks through
 *  its resource instead. A node two placements block is visited for each. */
export function eachLandscapeBlockCell(
  world: World,
  terrain: TerrainGraph,
  visit: (node: NodeId, channel: 'walk' | 'build', typeId: number) => void,
): void {
  const state = landscapeEditState(world);
  const removed = new Set(state.removed);
  const authored = authoredLandscapes(terrain);
  const stamp = (
    id: number,
    typeId: number,
    x: number,
    y: number,
    level: number,
    resourceBacked: boolean,
  ) => {
    if (resourceBacked || removed.has(id)) return;
    const type = authored.types.get(typeId);
    if (type === undefined) return;
    const blocks = placementBlockCells(type, level);
    visitCells(blocks.walk, 'walk', typeId, x, y);
    visitCells(blocks.build, 'build', typeId, x, y);
  };
  // Indexed, each channel through its own call: a map's first world visits every placement once, before
  // this is optimized.
  const visitCells = (
    cells: readonly FootprintCell[],
    channel: 'walk' | 'build',
    typeId: number,
    x: number,
    y: number,
  ) => {
    for (let at = 0; at < cells.length; at++) {
      const cell = cells[at] as FootprintCell;
      const hx = x + footprintCellDx(y, cell);
      const hy = y + cell.dy;
      if (terrain.inBounds(hx, hy)) visit(terrain.nodeAt(hx, hy), channel, typeId);
    }
  };
  const p = authored.placements;
  for (let i = 0; i < p.length; i++)
    stamp(p.id(i), p.typeId(i), p.hx(i), p.hy(i), p.level(i), p.resourceBacked(i));
  for (const a of state.added) stamp(a.id, a.typeId, a.hx, a.hy, a.level, a.resourceBacked === true);
}

/** The sets {@link eachLandscapeBlockCell} visits. */
function deriveBlockCells(world: World, terrain: TerrainGraph): { walk: Set<NodeId>; build: Set<NodeId> } {
  const cells = { walk: new Set<NodeId>(), build: new Set<NodeId>() };
  eachLandscapeBlockCell(world, terrain, (node, channel) => cells[channel].add(node));
  return cells;
}

/** The {@link blockCounts} coherence verifier (`verifyCaches`): while the counts claim the live
 *  revision, a cold derivation must agree cell for cell. */
function verifyBlockCounts(world: World, terrain: TerrainGraph): string[] {
  const counts = blockCounts.get(world);
  if (counts === undefined || counts.terrain !== terrain) return [];
  if (counts.revision !== landscapeEditState(world).topologyRevision) return []; // a pending catch-up
  const fresh = deriveBlockCells(world, terrain);
  const findings: string[] = [];
  for (const [channel, held, derived, perNode] of [
    ['walk', counts.walkCells, fresh.walk, counts.walk],
    ['build', counts.buildCells, fresh.build, counts.build],
  ] as const) {
    if (!sameCells(held, derived)) {
      findings.push(
        `landscapeBlocks ${channel} holds ${held.size} cells but re-derived ${derived.size} - stale landscape layer`,
      );
    } else if (!countsMatchCells(perNode, held)) {
      findings.push(`landscapeBlocks ${channel} counts disagree with its cells - a count missed a placement`);
    }
  }
  return findings;
}

/** Apply what the edit state holds beyond the counts: the ids removed and the placements added or
 *  taken away since. An id removed stays removed and a script placement keeps its id, so each edit is
 *  visited once. */
function catchUpCounts(world: World, counts: BlockCounts): void {
  const state = landscapeEditState(world);
  const authored = authoredLandscapes(counts.terrain);
  const changes: LandscapeBlockChange[] = [];
  for (const id of state.removed) {
    if (counts.withdrawn.has(id)) continue;
    counts.withdrawn.add(id);
    const index = authored.indexOf(id);
    if (index !== ABSENT) countAuthored(counts, authored, index, -1, changes);
  }
  const added = new Set<number>();
  for (const placement of state.added) {
    added.add(placement.id);
    if (counts.stamped.has(placement.id)) continue;
    counts.stamped.set(placement.id, placement);
    countAdded(counts, authored.types, placement, 1, changes);
  }
  for (const [id, placement] of counts.stamped) {
    if (added.has(id)) continue;
    counts.stamped.delete(id);
    countAdded(counts, authored.types, placement, -1, changes);
  }
  counts.revision = state.topologyRevision;
  const view: LandscapeBlocks = {
    terrain: counts.terrain,
    walk: counts.walkCells,
    build: counts.buildCells,
    walkCounts: counts.walk,
    buildCounts: counts.build,
    changes,
  };
  counts.view.next = view;
  counts.retained.push(counts.view);
  if (counts.retained.length > RETAINED_VIEWS) {
    const dropped = counts.retained.shift();
    if (dropped !== undefined) delete dropped.next;
  }
  counts.view = view;
}

/** The nodes the standing landscapes block for walking and building: a new view per script topology
 *  edit over one world's live sets, each view naming the cells it changed. */
export function landscapeBlocks(world: World, terrain: TerrainGraph): LandscapeBlocks {
  const held = blockCounts.get(world);
  const counts = held?.terrain === terrain ? held : freshCounts(world, terrain);
  if (counts.revision !== landscapeEditState(world).topologyRevision) catchUpCounts(world, counts);
  return counts.view;
}

export interface LandscapeEditView {
  readonly revision: number;
  /** Authored ids no longer standing, ascending: removed by a script or reaped as a resource. */
  readonly removed: readonly number[];
  readonly added: readonly ScriptLandscapePlacement[];
  /** The tint colour per map cell, row-major over {@link tintColumns}: the script's write, else the
   *  map author's; a cell neither tinted holds the neutral tint. */
  readonly tints: Uint32Array;
  readonly tintColumns: number;
}

/** Placement ids below this are marked in a dense bitset, a higher one in a set. */
const DENSE_ID_LIMIT = 1 << 24;
const INITIAL_ID_WORDS = 1024;

/** Which placement ids a resource stands for: the kept {@link landscapeResources} index where the world
 *  holds one, else one pass over the store, so a world read once, as the editor's, never builds it. */
function standingResourceIds(world: World): Pick<ResourceIndex, 'has'> {
  if (liveResources.has(world)) return landscapeResources(world);
  let bits = new Uint32Array(INITIAL_ID_WORDS);
  const sparse = new Set<number>();
  for (const entity of world.query(LandscapeResource)) {
    const id = world.get(entity, LandscapeResource).id;
    if (id < 0 || id >= DENSE_ID_LIMIT || !Number.isInteger(id)) {
      sparse.add(id);
      continue;
    }
    const word = id >>> WORD_SHIFT;
    if (word >= bits.length) {
      const grown = new Uint32Array(Math.max(word + 1, 2 * bits.length));
      grown.set(bits);
      bits = grown;
    }
    bits[word] = (bits[word] ?? 0) | (1 << (id & BIT_MASK));
  }
  const dense = bits;
  return {
    has: (id) =>
      id >= 0 && id < DENSE_ID_LIMIT && Number.isInteger(id)
        ? (((dense[id >>> WORD_SHIFT] ?? 0) >>> (id & BIT_MASK)) & 1) !== 0
        : sparse.has(id),
  };
}

export function landscapeEdits(world: World, terrain: TerrainGraph | undefined): LandscapeEditView {
  const state = landscapeEditState(world);
  if (terrain === undefined)
    return {
      revision: landscapeRevision(world),
      removed: [],
      added: [],
      tints: new Uint32Array(0),
      tintColumns: 0,
    };
  const resources = standingResourceIds(world);
  const removed = new Set(state.removed);
  const authored = authoredLandscapes(terrain);
  const { resourceBacked } = authored;
  // Indexed: a view read once walks every resource-backed placement before its loop is optimized.
  for (let at = 0; at < resourceBacked.length; at++) {
    const id = authored.placements.id(resourceBacked[at] ?? 0);
    if (!resources.has(id)) removed.add(id);
  }
  const tints = new Uint32Array(terrain.cellColumns * terrain.cellRows);
  terrain.copyAuthoredTints(tints);
  for (const [cell, value] of state.tints) tints[cell] = value;
  return {
    revision: landscapeRevision(world),
    removed: [...removed].sort((a, b) => a - b),
    added: state.added.filter((p) => p.resourceBacked !== true || resources.has(p.id)).map((p) => ({ ...p })),
    tints,
    tintColumns: terrain.cellColumns,
  };
}
