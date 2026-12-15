import { footprintCellDx } from '@open-northland/data';
import { Position, ResourceFootprint } from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import type { CountedCells } from '../../nav/block-overlay.js';
import { nodeHxOfPosition, nodeHyOfPosition } from '../../nav/halfcell.js';
import type { NodeId, TerrainGraph } from '../../nav/terrain/index.js';
import { countsMatchCells, sameCells } from './geometry.js';
import { footprintCellsOf } from './resource-footprint-cells.js';

// The incrementally-maintained per-world cache of cells standing resource nodes make unwalkable, plus its
// coherence verifier - the resource twin of ./building-blocked-cache.ts.

/** Anchor packing for an entry (`hx * STRIDE + hy`): a small integer, so an entry holds no object. */
const ANCHOR_KEY_STRIDE = 1 << 16;

/**
 * The nodes with a positive count, read through the counts so the cells cost no node-keyed set. Membership
 * and size are O(1); iteration walks the whole map in node order, which only the verifier and tests do.
 */
class CountedNodeSet implements ReadonlySet<NodeId> {
  size = 0;

  constructor(private readonly counts: Uint16Array) {}

  has(node: NodeId): boolean {
    return (this.counts[node] ?? 0) > 0;
  }

  values(): SetIterator<NodeId> {
    return this.positiveNodes();
  }

  keys(): SetIterator<NodeId> {
    return this.positiveNodes();
  }

  entries(): SetIterator<[NodeId, NodeId]> {
    return this.positivePairs();
  }

  [Symbol.iterator](): SetIterator<NodeId> {
    return this.positiveNodes();
  }

  forEach(visit: (value: NodeId, key: NodeId, set: ReadonlySet<NodeId>) => void): void {
    for (const node of this.values()) visit(node, node, this);
  }

  private *positiveNodes(): Generator<NodeId, undefined, unknown> {
    const { counts } = this;
    for (let node = 0; node < counts.length; node++) if ((counts[node] ?? 0) > 0) yield node as NodeId;
  }

  private *positivePairs(): Generator<[NodeId, NodeId], undefined, unknown> {
    for (const node of this.positiveNodes()) yield [node, node];
  }
}

interface ResourceBlockedCache extends CountedCells {
  generation: number;
  readonly terrain: TerrainGraph;
  readonly cells: CountedNodeSet;
  /** The resources covering each node. Overlapping footprints stack a handful deep, far below the
   *  Uint16 range. */
  readonly counts: Uint16Array;
  /** The anchor each counted resource was stamped at. Its walk cells are re-read from its footprint on
   *  removal, so a footprint must leave the cache before its component changes or goes. */
  readonly entries: Map<Entity, number>;
  /** The nodes that entered or left {@link cells} since {@link takeResourceBlockFlips} last drained them,
   *  for its one reader; a node may repeat. Past {@link FLIP_LOG_CAP} entries they move to
   *  {@link overflow}, so a cache nobody drains stays bounded. */
  readonly flips: NodeId[];
  /** While the log has overflowed since the last drain: a bit per node, set on every flipped one. */
  overflowed: boolean;
  /** The overflow's bits, kept for the next overflow once drained; null before the first. */
  overflow: Uint32Array | null;
}

const FLIP_LOG_CAP = 8192;
const WORD_BITS = 32;
const WORD_SHIFT = 5;
const BIT_MASK = WORD_BITS - 1;

function logFlip(cache: ResourceBlockedCache, node: NodeId): void {
  if (!cache.overflowed && cache.flips.length < FLIP_LOG_CAP) {
    cache.flips.push(node);
    return;
  }
  if (!cache.overflowed) {
    cache.overflow ??= new Uint32Array((cache.counts.length + BIT_MASK) >>> WORD_SHIFT);
    cache.overflowed = true;
    for (let i = 0; i < cache.flips.length; i++) markNode(cache.overflow, cache.flips[i] as NodeId);
    cache.flips.length = 0;
  }
  if (cache.overflow !== null) markNode(cache.overflow, node);
}

function markNode(bits: Uint32Array, node: NodeId): void {
  bits[node >>> WORD_SHIFT] = (bits[node >>> WORD_SHIFT] ?? 0) | (1 << (node & BIT_MASK));
}

const resourceBlockedCache = new WeakMap<World, ResourceBlockedCache>();

/** Add `delta` (+1 or -1) to the count of every in-bounds walk cell of `resource`'s footprint anchored at
 *  `(hx, hy)`, returning whether any cell was in bounds. */
function stampWalkCells(
  cache: ResourceBlockedCache,
  world: World,
  resource: Entity,
  hx: number,
  hy: number,
  delta: number,
): boolean {
  const { terrain, counts, cells } = cache;
  let any = false;
  for (const c of footprintCellsOf(world, resource).walk) {
    const x = hx + footprintCellDx(hy, c);
    const y = hy + c.dy;
    if (!terrain.inBounds(x, y)) continue;
    any = true;
    const cell = terrain.nodeAt(x, y);
    const count = (counts[cell] ?? 0) + delta;
    // The Uint16 lane would wrap an unbalanced removal to a huge count instead of failing.
    if (count < 0) throw new Error(`resource walk cell ${cell} unblocked more often than blocked`);
    counts[cell] = count;
    if (count === 0) cells.size -= 1;
    else if (count === 1 && delta > 0) cells.size += 1;
    else continue;
    logFlip(cache, cell);
  }
  return any;
}

/** Count `resource`'s walk cells at its current Position, recording its anchor when any lies in bounds. */
function addEntry(cache: ResourceBlockedCache, world: World, resource: Entity): void {
  const p = world.tryGet(resource, Position);
  if (p === undefined) return;
  const hx = nodeHxOfPosition(p.x, p.y);
  const hy = nodeHyOfPosition(p.x, p.y);
  if (stampWalkCells(cache, world, resource, hx, hy, 1))
    cache.entries.set(resource, hx * ANCHOR_KEY_STRIDE + hy);
}

function removeEntry(cache: ResourceBlockedCache, world: World, resource: Entity): void {
  const anchor = cache.entries.get(resource);
  if (anchor === undefined) return;
  cache.entries.delete(resource);
  const hx = Math.floor(anchor / ANCHOR_KEY_STRIDE);
  stampWalkCells(cache, world, resource, hx, anchor - hx * ANCHOR_KEY_STRIDE, -1);
}

/** Count a freshly stamped footprint; the previous one must already have left through
 *  {@link removeResourceBlockedCacheEntry}. */
export function refreshResourceBlockedCacheEntry(world: World, resource: Entity): void {
  const cache = resourceBlockedCache.get(world);
  if (cache === undefined) return;
  addEntry(cache, world, resource);
  syncResourceBlockedCacheGeneration(world);
}

/** Uncount `resource`'s footprint, re-reading its walk cells from the live component. A direct store
 *  write since the last sync may have changed those cells, so a stale cache is dropped instead. */
export function removeResourceBlockedCacheEntry(world: World, resource: Entity): void {
  const cache = resourceBlockedCache.get(world);
  if (cache === undefined) return;
  if (cache.generation !== world.componentGeneration(ResourceFootprint)) {
    resourceBlockedCache.delete(world);
    return;
  }
  removeEntry(cache, world, resource);
}

export function syncResourceBlockedCacheGeneration(world: World): void {
  const cache = resourceBlockedCache.get(world);
  if (cache !== undefined) cache.generation = world.componentGeneration(ResourceFootprint);
}

function deriveResourceBlockedCache(world: World, terrain: TerrainGraph): ResourceBlockedCache {
  const counts = new Uint16Array(terrain.nodeCount);
  const cache: ResourceBlockedCache = {
    generation: world.componentGeneration(ResourceFootprint),
    terrain,
    cells: new CountedNodeSet(counts),
    counts,
    entries: new Map(),
    flips: [],
    overflowed: false,
    overflow: null,
  };
  for (const e of world.query(ResourceFootprint, Position)) addEntry(cache, world, e);
  cache.flips.length = 0;
  return cache;
}

function verifyResourceBlockedCache(world: World, terrain: TerrainGraph): string[] {
  const cached = resourceBlockedCache.get(world);
  if (cached === undefined) return [];
  if (cached.terrain !== terrain) return [];
  if (cached.generation !== world.componentGeneration(ResourceFootprint)) return [];
  // The cells are read through the counts, so this checks the held size against them.
  if (!countsMatchCells(cached.counts, cached.cells)) {
    return ['resourceBlockedCells counts disagree with its cells - a node count missed a stamp'];
  }
  const fresh = deriveResourceBlockedCache(world, terrain).cells;
  if (!sameCells(cached.cells, fresh)) {
    return [
      `resourceBlockedCells cache holds ${cached.cells.size} cells but re-derived ${fresh.size} - stale resource footprint overlay`,
    ];
  }
  return [];
}

/**
 * The cells standing resource nodes make unwalkable. Built once per world/terrain and maintained by
 * `stampResourceFootprint` / `unstampResourceFootprint`, so clearing a forest mutates just the affected
 * node's cells instead of scanning every resource on the next route. A direct ResourceFootprint store
 * write falls back to a full rebuild: the next read re-derives, and the next unstamp drops the cache
 * because removal re-reads the live walk cells, not the ones it counted.
 */
export function resourceBlockedCells(world: World, terrain: TerrainGraph): ReadonlySet<NodeId> {
  return resourceBlockedLayer(world, terrain).cells;
}

/** {@link resourceBlockedCells} with its live per-node counts, for the dynamic overlay. */
export function resourceBlockedLayer(world: World, terrain: TerrainGraph): CountedCells {
  const generation = world.componentGeneration(ResourceFootprint);
  const cached = resourceBlockedCache.get(world);
  if (cached !== undefined && cached.terrain === terrain && cached.generation === generation) {
    return cached;
  }

  const cache = deriveResourceBlockedCache(world, terrain);
  resourceBlockedCache.set(world, cache);
  world.registerCacheVerifier('resourceBlockedCells', () => verifyResourceBlockedCache(world, terrain));
  return cache;
}

/** What {@link takeResourceBlockFlips} moved: the flipped nodes, each node that may have flipped once the
 *  log overflowed, or nothing where no layer exists, so the reader must re-read the whole layer. */
export type ResourceBlockFlips = 'flipped' | 'mayHaveFlipped' | 'unknown';

/**
 * Move the nodes {@link resourceBlockedLayer}'s cells gained or lost since the previous call into `into`,
 * or past an overflow every node whose cell entered or left them in between, in node order. One reader
 * per world: the walk-block mask's levelling.
 */
export function takeResourceBlockFlips(world: World, terrain: TerrainGraph, into: NodeId[]): ResourceBlockFlips {
  const cache = resourceBlockedCache.get(world);
  if (cache === undefined || cache.terrain !== terrain) return 'unknown';
  const { flips, overflow } = cache;
  if (!cache.overflowed || overflow === null) {
    for (let i = 0; i < flips.length; i++) into.push(flips[i] as NodeId);
    flips.length = 0;
    return 'flipped';
  }
  for (let word = 0; word < overflow.length; word++) {
    let bits = overflow[word] ?? 0;
    if (bits === 0) continue;
    overflow[word] = 0;
    while (bits !== 0) {
      const lowest = bits & -bits;
      into.push(((word << WORD_SHIFT) + (BIT_MASK - Math.clz32(lowest))) as NodeId);
      bits ^= lowest;
    }
  }
  cache.overflowed = false;
  return 'mayHaveFlipped';
}
