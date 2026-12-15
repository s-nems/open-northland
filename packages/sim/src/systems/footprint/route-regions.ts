import { HEX_EDGE_COUNT } from '@open-northland/data';
import { stepCache } from '../../ecs/step-caches.js';
import type { World } from '../../ecs/world.js';
import type { BlockOverlay } from '../../nav/block-overlay.js';
import {
  NO_READMITTED,
  type NodeId,
  StepBuffer,
  StepGate,
  type TerrainGraph,
} from '../../nav/terrain/index.js';
import type { ContentContext } from '../context.js';
import { type WalkBlockMask, walkBlockMask } from './walk-block-mask.js';

// The lazy route-region memo over the building, resource and landscape walk-block overlay: the "clear cell
// sealed inside blocker walls" signal that static terrain components cannot give. Unit bodies are left
// out: the labels key on the structures only. Derived state, never hashed.

/**
 * The flood cap that separates a provable pocket from the open world, in expanded nodes. Approximation:
 * a coverage knob sized above the largest observed sealed pocket of 494 nodes, not a decoded distance.
 */
export const ROUTE_REGION_POCKET_CAP = 512;

/** Label of every node not proved to sit in a sealed pocket. */
const OPEN_REGION = -1;

/** In-flight label of the current flood's own nodes. A flood that steps onto a validly labeled node
 *  without this label has joined an open region, which proves the union larger than the cap, so it labels
 *  itself open even when its own remainder exhausts. The final pass overwrites every visited node, so
 *  this never escapes a flood. */
const PENDING_REGION = -2;

/** Uint16 stamp ceiling; on the wrap, clear the stamps so no stale slot can collide with a reused value -
 *  the pathfinding-scratch rule. A wrap costs one map-sized fill per 65k epochs or passes. */
const MAX_STAMP = 0xffff;

/** Pocket ids minted before the labels start over, bounding {@link RouteRegionCache.retired}. Checked
 *  only between verdicts, so one verdict's few floods may overshoot it by a handful of ids. */
const POCKET_ID_LIMIT = 2 ** 20;

/** Every node whose step edges a block flip at the origin can add or remove, as offsets from it: the
 *  flipped node's own steps. */
const FLIP_REACH_X = 1;
const FLIP_REACH_Y = 1;

interface RouteRegionCache {
  readonly terrain: TerrainGraph;
  /** The walk-block union the labels read; its flips since the last refresh re-key them. */
  readonly mask: WalkBlockMask;
  /** labels[n] is valid only while stamps[n] === epoch and, for a pocket id, that pocket is not
   *  retired - the pathfinding-scratch reuse pattern, so an epoch bump drops every label in O(1). */
  readonly labels: Int32Array;
  readonly stamps: Uint16Array;
  epoch: number;
  nextPocket: number;
  /** retired[p] is 1 once a block flip may have reshaped pocket p, so its nodes read unlabeled. */
  retired: Uint8Array;
  /** Visit marks of one refresh's eager re-floods, valid while equal to {@link pass}. */
  readonly marks: Uint16Array;
  pass: number;
  readonly queue: NodeId[];
  /** The land steps under the overlay a flood reads, set once per flood rather than per node. */
  readonly gate: StepGate;
  readonly steps: StepBuffer;
  /** A blocked start's exits, apart from {@link steps}, which the region floods reuse. */
  readonly exits: StepBuffer;
  /** Scratch: the mask's flips since the last refresh. */
  readonly flips: NodeId[];
}

const cacheByWorld = stepCache<World, RouteRegionCache>();

/**
 * Route-reachability verdicts over the building and resource walk-block overlay. A verdict is a pure
 * function of terrain and overlay, never of query history: a pocket label is minted only for a fully
 * enumerated region and every other flood outcome collapses to the shared open label, so a cold cache
 * answers exactly like a warm one.
 */
export class RouteRegions {
  constructor(private readonly cache: RouteRegionCache) {}

  /** Whether a unit could stand on `node` under the structure overlay the verdicts read: walkable and
   *  clear of every building, resource and landscape block. */
  standable(node: NodeId): boolean {
    const blocked = this.refresh(this.cache);
    return this.cache.terrain.isWalkable(node) && !blocked.has(node);
  }

  /**
   * Whether a walk from `from` to `to` provably has no route under the overlay: one endpoint sits in a
   * sealed pocket the other is not in. True is a proof; false is not a routability promise, since two open
   * endpoints may be walled apart beyond the cap, and unit bodies are not in this overlay. A
   * blocked `from` is judged by the nodes it can step out to, as findPath exempts a blocked start, and
   * reads false with none; a blocked `to` reads false, since findPath rejects that goal first.
   */
  unroutable(from: NodeId, to: NodeId): boolean {
    if (from === to) return false;
    const cache = this.cache;
    const blocked = this.refresh(cache);
    const { terrain, exits } = cache;
    if (!terrain.isWalkable(from)) return false;
    if (!terrain.isWalkable(to) || blocked.has(to)) return false;
    const target = this.regionOf(to, blocked);
    if (!blocked.has(from)) return this.regionOf(from, blocked) !== target;
    terrain.stepsInto(from, blocked, exits);
    // No exit at all proves nothing: a walker deep in a building body leaves it by the door, not a step.
    if (exits.length === 0) return false;
    for (let i = 0; i < exits.length; i++) {
      if (this.regionOf(exits.at(i).node, blocked) === target) return false;
    }
    return true;
  }

  /**
   * Whether `node` provably sits in a sealed pocket, a blocked node when every node it steps out to lies
   * in a pocket, as {@link unroutable} judges it. False for an unwalkable node and for everything the
   * capped flood cannot prove. A pocketed proxy inverts {@link unroutable} (every open spot reads
   * unroutable), so a pick whose `from` stands in for the walker rather than being its cell must disable
   * that veto instead.
   */
  pocketed(node: NodeId): boolean {
    const cache = this.cache;
    const blocked = this.refresh(cache);
    const { terrain, exits } = cache;
    if (!terrain.isWalkable(node)) return false;
    if (!blocked.has(node)) return this.regionOf(node, blocked) !== OPEN_REGION;
    terrain.stepsInto(node, blocked, exits);
    if (exits.length === 0) return false;
    for (let i = 0; i < exits.length; i++) {
      if (this.regionOf(exits.at(i).node, blocked) === OPEN_REGION) return false;
    }
    return true;
  }

  /**
   * Whether `node` is clear ground whose region provably holds more than {@link ROUTE_REGION_POCKET_CAP}
   * nodes: the capped flood ran out before the region did. False for a blocked or unwalkable node.
   */
  outgrowsPocketCap(node: NodeId): boolean {
    const cache = this.cache;
    const blocked = this.refresh(cache);
    if (!cache.terrain.isWalkable(node) || blocked.has(node)) return false;
    return this.regionOf(node, blocked) === OPEN_REGION;
  }

  /** Re-key the labels with the mask's flips since the last verdict, dropping them all when the mask
   *  lost track, and return the levelled mask. Ran per verdict, so a held instance never serves a stale
   *  label. */
  private refresh(cache: RouteRegionCache): BlockOverlay {
    const flips = cache.flips;
    flips.length = 0;
    if (!cache.mask.takeFlips(flips) || cache.nextPocket >= POCKET_ID_LIMIT) dropLabels(cache);
    const blocked = cache.mask.levelled();
    if (flips.length > 0) this.applyFlips(cache, blocked);
    // A verdict holds pocket ids across floods, so ids start over only here, never inside one.
    if (cache.nextPocket >= POCKET_ID_LIMIT) dropLabels(cache);
    return blocked;
  }

  /**
   * Re-key the labels after the {@link RouteRegionCache.flips} moved in the mask. A flip
   * changes only edges between nodes in its reach, so it can merge or split exactly the regions that hold
   * one of those nodes: such pockets are retired for a lazy re-flood. Freeing only grows regions, which
   * keeps an open label true; a new block can split a sealed piece off open ground, so each node in its
   * reach is re-flooded eagerly, ignoring the labels that piece may still carry.
   */
  private applyFlips(cache: RouteRegionCache, blocked: BlockOverlay): void {
    const { terrain, flips, stamps, labels } = cache;
    const epoch = cache.epoch;
    // A node flipped back since is handled as freed, which only drops labels.
    let blocking = false;
    for (const node of flips) {
      if (blocked.has(node)) blocking = true;
      this.forEachInReach(node, (near) => {
        const label = labels[near];
        if (stamps[near] === epoch && label !== undefined && label >= 0) cache.retired[label] = 1;
      });
      stamps[node] = 0;
    }
    if (!blocking) return;
    if (cache.pass >= MAX_STAMP) {
      cache.marks.fill(0);
      cache.pass = 0;
    }
    cache.pass += 1;
    for (const node of flips) {
      if (!blocked.has(node)) continue;
      this.forEachInReach(node, (near) => {
        if (cache.marks[near] !== cache.pass && terrain.isWalkable(near) && !blocked.has(near)) {
          this.reflood(near, blocked);
        }
      });
    }
  }

  /** Call `visit` with every in-bounds node within a flip's reach of `node`, itself included. */
  private forEachInReach(node: NodeId, visit: (near: NodeId) => void): void {
    const terrain = this.cache.terrain;
    const x = terrain.xOf(node);
    const y = terrain.yOf(node);
    for (let dy = -FLIP_REACH_Y; dy <= FLIP_REACH_Y; dy++) {
      for (let dx = -FLIP_REACH_X; dx <= FLIP_REACH_X; dx++) {
        if (terrain.inBounds(x + dx, y + dy)) visit(terrain.nodeAt(x + dx, y + dy));
      }
    }
  }

  /** The region label of a passable node: a pocket id when a flood enumerated its whole region within
   *  the cap without joining an open region, else {@link OPEN_REGION}. Every visited node is labeled in
   *  one pass, so a pocket is flooded once until a flip retires it, and open ground accretes swept
   *  patches that later floods join and stop at. */
  private regionOf(node: NodeId, blocked: BlockOverlay): number {
    const { terrain, labels, stamps, epoch, queue, gate, retired } = this.cache;
    const known = labels[node];
    if (stamps[node] === epoch && known !== undefined && (known < 0 || retired[known] === 0)) return known;
    terrain.resetGate(gate, 'land', blocked, NO_READMITTED);
    let queued = 1;
    queue[0] = node;
    stamps[node] = epoch;
    labels[node] = PENDING_REGION;
    let expanded = 0;
    let sealed = true;
    // The gate's lane read in place, in the canonical edge order a step list keeps: a flood reads only
    // where each step leads.
    const lane = gate.lane;
    // Reuse the queue backing store; only its active prefix belongs to this flood.
    for (let cursor = 0; cursor < queued; cursor++) {
      const cur = queue[cursor];
      if (cur === undefined) throw new Error('route region queue missing an active node');
      if (expanded >= ROUTE_REGION_POCKET_CAP) {
        sealed = false;
        break;
      }
      expanded += 1;
      const open = lane[cur] ?? 0;
      if (open === 0) continue;
      const offsets = terrain.stepOffsets(terrain.yOf(cur));
      for (let edge = 0; edge < HEX_EDGE_COUNT && sealed; edge++) {
        if ((open & (1 << edge)) === 0) continue;
        const next = (cur + (offsets[edge] ?? 0)) as NodeId;
        if (gate.closes(next)) continue;
        const label = labels[next];
        if (stamps[next] === epoch && label !== undefined && (label < 0 || retired[label] === 0)) {
          if (label !== PENDING_REGION) sealed = false; // joined a labeled region, which is open
        } else {
          stamps[next] = epoch;
          labels[next] = PENDING_REGION;
          queue[queued++] = next;
        }
      }
      if (!sealed) break;
    }
    return this.label(queued, sealed);
  }

  /**
   * Label the open or sealed region holding `seed`, reading no earlier label: one a new block made stale
   * may still claim open ground that is now a sealed piece. Joining another of this refresh's floods
   * still proves the region open, since each of them read the current mask alone.
   */
  private reflood(seed: NodeId, blocked: BlockOverlay): void {
    const cache = this.cache;
    const { terrain, labels, stamps, epoch, queue, gate, steps, marks, pass } = cache;
    terrain.resetGate(gate, 'land', blocked, NO_READMITTED);
    let queued = 1;
    queue[0] = seed;
    marks[seed] = pass;
    stamps[seed] = epoch;
    labels[seed] = PENDING_REGION;
    let expanded = 0;
    let sealed = true;
    for (let cursor = 0; cursor < queued && sealed; cursor++) {
      const cur = queue[cursor];
      if (cur === undefined) throw new Error('route region queue missing an active node');
      if (expanded >= ROUTE_REGION_POCKET_CAP) {
        sealed = false;
        break;
      }
      expanded += 1;
      terrain.stepsIntoAt(cur, terrain.yOf(cur), gate, steps);
      for (let i = 0; i < steps.length && sealed; i++) {
        const next = steps.at(i).node;
        if (marks[next] === pass) {
          if (labels[next] !== PENDING_REGION) sealed = false; // joined an earlier capped re-flood
        } else {
          marks[next] = pass;
          stamps[next] = epoch;
          labels[next] = PENDING_REGION;
          queue[queued++] = next;
        }
      }
    }
    this.label(queued, sealed);
  }

  /** Stamp the queue's first `queued` nodes with a fresh pocket id when `sealed`, else open. */
  private label(queued: number, sealed: boolean): number {
    const cache = this.cache;
    const label = sealed ? this.mintPocket() : OPEN_REGION;
    const { queue, labels } = cache;
    for (let i = 0; i < queued; i++) {
      const visited = queue[i];
      if (visited !== undefined) labels[visited] = label;
    }
    return label;
  }

  private mintPocket(): number {
    const cache = this.cache;
    if (cache.nextPocket >= cache.retired.length) {
      const grown = new Uint8Array(cache.retired.length * 2);
      grown.set(cache.retired);
      cache.retired = grown;
    }
    return cache.nextPocket++;
  }
}

/** Cold-flood marks in {@link verifyLabels}: unvisited, in the current flood, and proved open. Pocket
 *  regions take ids from 1 up. */
const COLD_UNVISITED = 0;
const COLD_PENDING = -2;
const COLD_OPEN = -1;

/**
 * Mismatches between the held labels and cold capped floods of the mask they were last re-keyed to,
 * skipped while the mask holds flips no verdict has taken yet. The floods reach only the regions holding
 * a valid label, each node once.
 */
function verifyLabels(cache: RouteRegionCache): string[] {
  const blocked = cache.mask.labelBasis();
  if (blocked === null || cache.epoch === 0) return [];
  const { terrain, labels, stamps, epoch, retired } = cache;
  const cold = new Int32Array(terrain.nodeCount);
  const steps = new StepBuffer();
  const queue: NodeId[] = [];
  let regions = 0;
  const flood = (seed: NodeId): void => {
    queue.length = 0;
    queue.push(seed);
    cold[seed] = COLD_PENDING;
    let sealed = true;
    for (let cursor = 0; cursor < queue.length && sealed; cursor++) {
      const cur = queue[cursor];
      if (cur === undefined || cursor >= ROUTE_REGION_POCKET_CAP) {
        sealed = false;
        break;
      }
      terrain.stepsInto(cur, blocked, steps);
      for (let i = 0; i < steps.length; i++) {
        const next = steps.at(i).node;
        if (cold[next] === COLD_UNVISITED) {
          cold[next] = COLD_PENDING;
          queue.push(next);
        } else if (cold[next] !== COLD_PENDING) sealed = false; // joined an open region
      }
    }
    const region = sealed ? ++regions : COLD_OPEN;
    for (const node of queue) cold[node] = region;
  };
  const regionOfPocket = new Map<number, number>();
  const pocketOfRegion = new Map<number, number>();
  let wrong = 0;
  for (let node = 0 as NodeId; node < terrain.nodeCount; node++) {
    const label = labels[node];
    if (stamps[node] !== epoch || label === undefined || (label >= 0 && retired[label] === 1)) continue;
    if (label === PENDING_REGION || !terrain.isWalkable(node) || blocked.has(node)) {
      wrong += 1;
      continue;
    }
    if (cold[node] === COLD_UNVISITED) flood(node);
    const region = cold[node] ?? COLD_OPEN;
    if (label === OPEN_REGION || region === COLD_OPEN) {
      if (label !== OPEN_REGION || region !== COLD_OPEN) wrong += 1;
      continue;
    }
    // One pocket id per sealed region, both ways, or a verdict between two of its nodes would differ.
    const heldRegion = regionOfPocket.get(label) ?? region;
    const heldPocket = pocketOfRegion.get(region) ?? label;
    if (heldRegion !== region || heldPocket !== label) wrong += 1;
    regionOfPocket.set(label, region);
    pocketOfRegion.set(region, label);
  }
  return wrong === 0 ? [] : [`routeRegions: ${wrong} labels disagree with a cold flood`];
}

function dropLabels(cache: RouteRegionCache): void {
  cache.retired.fill(0, 0, cache.nextPocket);
  cache.nextPocket = 0;
  if (cache.epoch >= MAX_STAMP) {
    cache.stamps.fill(0);
    cache.epoch = 0;
  }
  cache.epoch += 1;
}

/** Registers the verifier of `world`'s labels, which reads the cache held then: a closure over the cache
 *  itself would keep it after a step cache let it go. */
function registerLabelsVerifier(world: World): void {
  world.registerCacheVerifier('routeRegions', () => {
    const held = cacheByWorld.get(world);
    return held === undefined ? [] : verifyLabels(held);
  });
}

/** Pocket ids the first cache has room for before growing. */
const INITIAL_POCKET_IDS = 256;

/**
 * The world's route-region memo over the current building and resource walk-block overlay. Verdicts re-key
 * against the overlay layers on every call, so holding the instance is safe. A verdict is O(1) on labeled
 * ground, otherwise one flood of at most {@link ROUTE_REGION_POCKET_CAP} expansions; a blocker change
 * re-floods only the regions beside it.
 */
export function routeRegions(world: World, ctx: ContentContext, terrain: TerrainGraph): RouteRegions {
  let cache = cacheByWorld.get(world);
  if (cache === undefined || cache.terrain !== terrain) {
    const created: RouteRegionCache = {
      terrain,
      mask: walkBlockMask(world, ctx, terrain),
      labels: new Int32Array(terrain.nodeCount),
      stamps: new Uint16Array(terrain.nodeCount),
      epoch: 0,
      nextPocket: 0,
      retired: new Uint8Array(INITIAL_POCKET_IDS),
      marks: new Uint16Array(terrain.nodeCount),
      pass: 0,
      queue: [],
      gate: new StepGate(),
      steps: new StepBuffer(),
      exits: new StepBuffer(),
      flips: [],
    };
    cacheByWorld.set(world, created);
    registerLabelsVerifier(world);
    cache = created;
  }
  return new RouteRegions(cache);
}
