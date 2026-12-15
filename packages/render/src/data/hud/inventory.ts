import { hexDistanceBetween } from '@open-northland/data';
import {
  components,
  type EntitySnapshot,
  type Fixed,
  firstDifference,
  type HalfCellNode,
  indexesOf,
  nodeHxOfPosition,
  nodeHyOfPosition,
  type ReachArea,
  reachContains,
  type SignpostReachView,
  type SnapshotIndexSpec,
  unionReachAreas,
  type WorldSnapshot,
} from '@open-northland/sim';
import { linkedPosts, signpostOverlayIndex } from '../signposts.js';
import {
  readAmountPairs,
  readNumField,
  readPlacedPosition,
  readStockpileAmounts,
} from '../snapshot/index.js';

type Components = EntitySnapshot['components'];
export type AmountPairs = readonly (readonly [number, number])[];

/** Physical goods only: orders and reserved cargo are not additional stock. */
export function inventoryAmounts(c: Components): AmountPairs {
  const amounts = [...readStockpileAmounts(c)];
  if (readNumField(c, 'Owner', 'player') === undefined) return amounts;
  const upgrade = c.Upgrading as { savedStock?: unknown } | undefined;
  amounts.push(...readAmountPairs(upgrade?.savedStock));
  const good = readNumField(c, 'Carrying', 'goodType');
  const amount = readNumField(c, 'Carrying', 'amount');
  if (good !== undefined && amount !== undefined) amounts.push([good, amount]);
  const cargo = c.VehicleStock as { lines?: unknown } | undefined;
  if (Array.isArray(cargo?.lines)) {
    for (const line of cargo.lines) {
      if (!Array.isArray(line) || typeof line[0] !== 'number') continue;
      const value = line[1] as { current?: unknown } | undefined;
      if (typeof value?.current === 'number') amounts.push([line[0], value.current]);
    }
  }
  return amounts;
}

export function adjustInventory(totals: Map<number, number>, amounts: AmountPairs, sign: number): void {
  for (const [good, amount] of amounts) {
    const next = (totals.get(good) ?? 0) + sign * amount;
    if (next === 0) totals.delete(good);
    else totals.set(good, next);
  }
}

interface Source {
  readonly owner: number | undefined;
  /** Whether the entity is a vehicle, the only kind a mooring can place: a step of any other source
   *  reads its node off its position alone. */
  readonly vehicle: boolean;
  /** Rewritten in place when the entity steps onto another node. */
  node: HalfCellNode | null;
  readonly parent: number | undefined;
  readonly amounts: AmountPairs;
}

interface Region {
  readonly player: number;
  readonly revision: number;
  readonly reach: SignpostReachView | null | undefined;
  readonly posts: ReadonlySet<number>;
  readonly contains: (node: HalfCellNode, id: number) => boolean;
  readonly stock: Map<number, number>;
}

interface Inventory {
  readonly sources: Map<number, Source>;
  readonly dependents: Map<number, Set<number>>;
  readonly owned: Map<number, Map<number, number>>;
  /** Only the most recently read network is maintained; switching networks rebuilds this one scoped aggregate. */
  region: Region | null;
  empire: Region | null;
}

/** The components besides `Position` a source is read from. */
const STOCK_READS = [
  'Owner',
  'Stockpile',
  'Upgrading',
  'Carrying',
  'VehicleStock',
  'Rider',
  'Vehicle',
] as const;

/** A docked hold is reached from the shore, including its passengers and nested vehicles. */
function mooringOf(c: Components): HalfCellNode | null {
  const vehicle = c.Vehicle as
    | { moored?: unknown; mooring?: { hx?: unknown; hy?: unknown } | null }
    | undefined;
  const mooring = vehicle?.moored === true ? vehicle.mooring : undefined;
  return typeof mooring?.hx === 'number' && typeof mooring.hy === 'number' ? (mooring as HalfCellNode) : null;
}

/** The node a source at `position` counts from: its mooring's, or the one it stands on. Approximation: a
 *  walker counts at the start of the leg its view carries, up to half a leg late at a region's edge. */
function nodeHx(mooring: HalfCellNode | null, position: { readonly x: number; readonly y: number }): number {
  return mooring === null ? nodeHxOfPosition(position.x as Fixed, position.y as Fixed) : mooring.hx;
}

function nodeHy(mooring: HalfCellNode | null, position: { readonly x: number; readonly y: number }): number {
  return mooring === null ? nodeHyOfPosition(position.x as Fixed, position.y as Fixed) : mooring.hy;
}

function sourceOf(c: Components): Source | null {
  if (!('Stockpile' in c || 'Upgrading' in c || 'Carrying' in c || 'VehicleStock' in c || 'Vehicle' in c))
    return null;
  const p = readPlacedPosition(c);
  const vehicle = 'Vehicle' in c;
  const mooring = vehicle ? mooringOf(c) : null;
  const node = p === null ? null : { hx: nodeHx(mooring, p), hy: nodeHy(mooring, p) };
  return {
    owner: readNumField(c, 'Owner', 'player'),
    vehicle,
    node,
    parent:
      node === null
        ? (readNumField(c, 'Rider', 'vehicle') ?? readNumField(c, 'Vehicle', 'carrier'))
        : undefined,
    amounts: inventoryAmounts(c),
  };
}

function sourceNode(state: Inventory, id: number): HalfCellNode | null {
  const own = state.sources.get(id);
  if (own === undefined) return null;
  if (own.node !== null) return own.node;
  const seen = new Set<number>();
  let current: number | undefined = id;
  while (current !== undefined && !seen.has(current)) {
    seen.add(current);
    const source = state.sources.get(current);
    if (source === undefined) return null;
    if (source.node !== null) return source.node;
    current = source.parent;
  }
  return null;
}

function counts(region: Region | null, source: Source): region is Region {
  return region !== null && (source.owner === undefined || source.owner === region.player);
}

function countRegion(state: Inventory, id: number, source: Source, sign: number): void {
  if (state.region === null && state.empire === null) return;
  const node = sourceNode(state, id);
  if (node === null) return;
  const { region, empire } = state;
  if (counts(region, source) && region.contains(node, id))
    adjustInventory(region.stock, source.amounts, sign);
  if (counts(empire, source) && empire.contains(node, id))
    adjustInventory(empire.stock, source.amounts, sign);
}

/** Count the moving source in or out of `region` when the step crossed its edge. */
function crossRegion(
  region: Region | null,
  id: number,
  source: Source,
  from: HalfCellNode,
  to: HalfCellNode,
): void {
  if (!counts(region, source)) return;
  const was = region.contains(from, id);
  if (was !== region.contains(to, id)) adjustInventory(region.stock, source.amounts, was ? -1 : 1);
}

/**
 * A held source that may have stepped: one standing on its own node moves there, recounted only by a
 * region it entered or left. True when that settles it, false for a source the full replacement must
 * take (one riding another or carrying others).
 */
function stepped(state: Inventory, source: Source, id: number, is: Components): boolean {
  const from = source.node;
  const p = readPlacedPosition(is);
  if (from === null || p === null || state.dependents.has(id)) return false;
  const mooring = source.vehicle ? mooringOf(is) : null;
  const hx = nodeHx(mooring, p);
  const hy = nodeHy(mooring, p);
  if (hx === from.hx && hy === from.hy) return true;
  const to = { hx, hy };
  crossRegion(state.region, id, source, from, to);
  crossRegion(state.empire, id, source, from, to);
  source.node = to;
  return true;
}

function countOwned(state: Inventory, source: Source, sign: number): void {
  if (source.owner === undefined || source.amounts.length === 0) return;
  let totals = state.owned.get(source.owner);
  if (totals === undefined) {
    totals = new Map();
    state.owned.set(source.owner, totals);
  }
  adjustInventory(totals, source.amounts, sign);
  if (totals.size === 0) state.owned.delete(source.owner);
}

function countBranch(state: Inventory, id: number, sign: number, seen?: Set<number>): void {
  if (state.region === null && state.empire === null) return;
  const source = state.sources.get(id);
  if (source !== undefined) countRegion(state, id, source, sign);
  const children = state.dependents.get(id);
  if (children === undefined) return;
  const visited = seen ?? new Set([id]);
  for (const child of children) {
    if (visited.has(child)) continue;
    visited.add(child);
    countBranch(state, child, sign, visited);
  }
}

function replaceSource(state: Inventory, id: number, next: Source | null): void {
  const previous = state.sources.get(id);
  if (previous === undefined && next === null) return;
  countBranch(state, id, -1);
  if (previous !== undefined) {
    countOwned(state, previous, -1);
    if (previous.parent !== undefined) {
      const children = state.dependents.get(previous.parent);
      children?.delete(id);
      if (children?.size === 0) state.dependents.delete(previous.parent);
    }
  }
  if (next === null) state.sources.delete(id);
  else {
    state.sources.set(id, next);
    countOwned(state, next, 1);
    if (next.parent !== undefined) {
      let children = state.dependents.get(next.parent);
      if (children === undefined) {
        children = new Set();
        state.dependents.set(next.parent, children);
      }
      children.add(id);
    }
  }
  countBranch(state, id, 1);
}

function replaceIfChanged(state: Inventory, next: EntitySnapshot): void {
  const source = sourceOf(next.components);
  if (firstDifference(state.sources.get(next.id) ?? null, source) === null) return;
  replaceSource(state, next.id, source);
}

const INVENTORY: SnapshotIndexSpec<Inventory> = {
  name: 'HUD inventory',
  // A walker's new leg rewrites only `Position`, which the replacements read as present or not: `swapAll`
  // meets every touched entity and moves the sources among them, so a leg costs one lookup.
  reads: { values: STOCK_READS, presence: ['Position'] },
  empty: () => ({ sources: new Map(), dependents: new Map(), owned: new Map(), region: null, empire: null }),
  add: (state, entity) => replaceSource(state, entity.id, sourceOf(entity.components)),
  remove: (state, entity) => replaceSource(state, entity.id, null),
  replace: (state, _previous, next) => replaceIfChanged(state, next),
  swapAll: (state, nexts) => {
    for (const next of nexts) {
      const source = state.sources.get(next.id);
      if (source !== undefined && !stepped(state, source, next.id, next.components))
        replaceIfChanged(state, next);
    }
  },
  differs: (held, fresh) => {
    const sourceDifference = firstDifference(held.sources, fresh.sources, 'inventory sources');
    if (sourceDifference !== null) return sourceDifference;
    const ownedDifference = firstDifference(held.owned, fresh.owned, 'owned inventory');
    if (ownedDifference !== null) return ownedDifference;
    fresh.region = held.region === null ? null : { ...held.region, stock: new Map() };
    fresh.empire = held.empire === null ? null : { ...held.empire, stock: new Map() };
    for (const [id, source] of fresh.sources) countRegion(fresh, id, source, 1);
    return (
      firstDifference(held.region?.stock, fresh.region?.stock, 'network inventory') ??
      firstDifference(held.empire?.stock, fresh.empire?.stock, 'empire inventory')
    );
  },
};

export function ownedInventoryOf(snapshot: WorldSnapshot): ReadonlyMap<number, ReadonlyMap<number, number>> {
  return indexesOf(snapshot).get(INVENTORY).owned;
}

export interface NetworkInventory {
  readonly postCount: number;
  readonly stock: ReadonlyMap<number, number>;
}

/**
 * Whether two answers of the seat's reach cover the same ground: the sim's reach version also moves for
 * changes that leave every post's area and every door where they were, and most of its answers late in
 * a match are such. A scope counted under one then stands for the other without a recount.
 */
function sameReach(
  a: SignpostReachView | null | undefined,
  b: SignpostReachView | null | undefined,
): boolean {
  if (a === b) return true;
  if (a === null || a === undefined || b === null || b === undefined) return false;
  if (a.player !== b.player || a.posts.length !== b.posts.length) return false;
  for (let i = 0; i < a.posts.length; i++) {
    const was = a.posts[i];
    const is = b.posts[i];
    if (was === undefined || is === undefined || was.id !== is.id || !sameArea(was.area, is.area))
      return false;
  }
  if (a.settlements.length !== b.settlements.length) return false;
  for (let i = 0; i < a.settlements.length; i++) {
    const was = a.settlements[i];
    const is = b.settlements[i];
    if (was === undefined || is === undefined || !sameArea(was, is)) return false;
  }
  if (a.doors.size !== b.doors.size) return false;
  for (const [id, door] of a.doors) {
    const other = b.doors.get(id);
    if (other === undefined || other.hx !== door.hx || other.hy !== door.hy) return false;
  }
  return true;
}

/** Four cell bytes compared at once where both arrays allow it. */
const BYTES_PER_WORD = 4;

function sameArea(a: ReachArea, b: ReachArea): boolean {
  if (a === b) return true;
  if (a.minX !== b.minX || a.maxX !== b.maxX || a.minY !== b.minY || a.maxY !== b.maxY) return false;
  const x = a.cells;
  const y = b.cells;
  if (x.length !== y.length) return false;
  let i = 0;
  if (x.byteOffset % BYTES_PER_WORD === 0 && y.byteOffset % BYTES_PER_WORD === 0) {
    const words = Math.floor(x.length / BYTES_PER_WORD);
    const xw = new Int32Array(x.buffer, x.byteOffset, words);
    const yw = new Int32Array(y.buffer, y.byteOffset, words);
    for (let w = 0; w < words; w++) if (xw[w] !== yw[w]) return false;
    i = words * BYTES_PER_WORD;
  }
  for (; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

/** Connected posts define the scope; overlapping ranges include each physical source once. */
export function networkInventoryOf(
  snapshot: WorldSnapshot,
  signpost: number,
  reach?: SignpostReachView | null,
): NetworkInventory | null {
  const index = signpostOverlayIndex(snapshot);
  const selected = index.posts.get(signpost);
  if (selected === undefined) return null;
  const state = indexesOf(snapshot).get(INVENTORY);
  let region = state.region;
  if (region !== null && region.reach !== reach && sameReach(region.reach, reach)) {
    region = { ...region, reach };
    state.region = region;
  }
  if (
    region === null ||
    region.revision !== index.revision ||
    region.reach !== reach ||
    !region.posts.has(signpost)
  ) {
    const posts = new Set<number>();
    const anchors: HalfCellNode[] = [];
    const pending = [selected];
    for (let i = 0; i < pending.length; i++) {
      const post = pending[i];
      if (post === undefined || posts.has(post.id)) continue;
      posts.add(post.id);
      anchors.push(post);
      pending.push(...linkedPosts(index, post));
    }
    const coverage = unionReachAreas(reach?.posts.filter((p) => posts.has(p.id)).map((p) => p.area) ?? []);
    region = {
      player: selected.player,
      revision: index.revision,
      posts,
      reach,
      contains:
        reach === undefined
          ? (node) =>
              anchors.some(
                (a) => hexDistanceBetween(a.hx, a.hy, node.hx, node.hy) < components.GOODS_SEARCH_RANGE_NODES,
              )
          : (node, id) => {
              const at = reach?.doors.get(id) ?? node;
              return reachContains(coverage, at.hx, at.hy);
            },
      stock: new Map(),
    };
    state.region = region;
    const empire = state.empire;
    state.empire = null;
    for (const [id, source] of state.sources) countRegion(state, id, source, 1);
    state.empire = empire;
  }
  return { postCount: region.posts.size, stock: region.stock };
}

/** Union the player's networks before counting so overlapping networks never duplicate a stack.
 *  Before the first post, the settlement's local searches supply the same inventory view. */
export function empireInventoryOf(
  snapshot: WorldSnapshot,
  reach: SignpostReachView | null,
): ReadonlyMap<number, number> {
  const state = indexesOf(snapshot).get(INVENTORY);
  const held = state.empire;
  if (held !== null && held.reach !== reach && sameReach(held.reach, reach)) {
    state.empire = { ...held, reach };
  }
  if (state.empire === null || state.empire.reach !== reach) {
    const areas =
      reach === null ? [] : reach.posts.length === 0 ? reach.settlements : reach.posts.map((p) => p.area);
    const coverage = unionReachAreas(areas);
    const region: Region = {
      player: reach?.player ?? -1,
      revision: 0,
      reach,
      posts: new Set(),
      stock: new Map(),
      contains: (node, id) => {
        if (reach === null) return false;
        const at = reach.doors.get(id) ?? node;
        return reachContains(coverage, at.hx, at.hy);
      },
    };
    const network = state.region;
    state.region = null;
    state.empire = region;
    for (const [id, source] of state.sources) countRegion(state, id, source, 1);
    state.region = network;
  }
  return state.empire.stock;
}

/** Whether an entity's physical inventory is part of the same total shown in the summary bar. */
export function empireInventoryContains(
  snapshot: WorldSnapshot,
  reach: SignpostReachView | null,
  id: number,
): boolean {
  empireInventoryOf(snapshot, reach);
  const state = indexesOf(snapshot).get(INVENTORY);
  const source = state.sources.get(id);
  const region = state.empire;
  if (
    source === undefined ||
    region === null ||
    (source.owner !== undefined && source.owner !== region.player)
  )
    return false;
  const node = sourceNode(state, id);
  return node !== null && region.contains(node, id);
}
