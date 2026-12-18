import {
  Building,
  MAX_PLAYERS,
  Owner,
  ownerOf,
  Palisade,
  Position,
  Stockpile,
  StoreSharing,
  sameSideAs,
  storeSharedWith,
  usableStoreFor,
} from '../../../components/index.js';
import { contentIndex } from '../../../core/content-index.js';
import { insertSortedById, removeSortedById } from '../../../core/sorted-id.js';
import type { Entity, World } from '../../../ecs/world.js';
import { nodeHxOfPosition, nodeHyOfPosition } from '../../../nav/halfcell.js';
import type { NodeBox, SpatialGate, WalkLengths } from '../../../nav/node-circle.js';
import type { NodeId, TerrainGraph } from '../../../nav/terrain/index.js';
import type { MapContext } from '../../context.js';
import { routeRegions } from '../../footprint/index.js';
import { interactionCellOf } from '../../footprint/interaction.js';
import { closer, manhattan } from '../../spatial/metric.js';
import {
  leastRankLength,
  leastRankLengthTo,
  type RankFrom,
  rankLength,
  rankOrigin,
  rankSweepRadius,
  rankWalk,
} from '../../spatial/walk-rank.js';
import { CellGrid } from './cell-grid.js';
import { interactionCell } from './workplaces.js';

/**
 * Greatest Manhattan ring radius (half-cell nodes) the interaction-cell ring search sweeps tile by tile
 * before the block-level search takes the farther nodes. Performance bound only: both pick the same
 * winner. Approximation, not a decoded distance.
 */
const NEAREST_RING_MAX_RADIUS = 48;

/**
 * Bucket count at or below which `nearest` skips the ring sweep for the linear scan, which a confined
 * search that often misses finishes sooner. Performance knob with an identical winner. Approximation.
 */
export const RING_MIN_BUCKETS = 64;

/** A scan winner, carrying whatever its `accept` derived on the way so the caller never re-derives it. */
export interface NearestByCell<P = null> {
  readonly entity: Entity;
  readonly cell: NodeId;
  readonly distance: number;
  readonly payload: P;
}

/** An accept verdict carrying the value the qualification derived. A `null` in place of it is the only
 *  reject, so a derived falsy value can never read as a rejection. */
export interface Qualified<P> {
  readonly payload: P;
}

/** The verdict of a scan that derives nothing. Shared, so a plain accept allocates nothing per candidate. */
export const QUALIFIES: Qualified<null> = { payload: null };

/** An accept that qualifies every candidate, for a scan whose candidate list is already the answer set. */
export const ACCEPT_ALL: (e: Entity) => Qualified<null> = () => QUALIFIES;

export function qualifiedGood(goodType: number | null): Qualified<number> | null {
  return goodType === null ? null : { payload: goodType };
}

export interface CellMatch<P> extends Qualified<P> {
  readonly cell: NodeId;
}

const entityId = (e: Entity): number => e;

const NONE_PENDING: ReadonlySet<Entity> = new Set();

/** One candidate set's lists and grids: every candidate of an index, or one owner side's share. */
class CandidateSet {
  readonly doors = new CellGrid();
  readonly doorList: Entity[] = [];
  readonly looseList: Entity[] = [];
  /** Built by the first loose ring search, then kept current by the index's edits. */
  looseGrid: CellGrid | null = null;

  addDoor(e: Entity, x: number, y: number): void {
    insertSortedById(this.doorList, e, entityId);
    this.doors.add(e, x, y);
  }

  removeDoor(e: Entity, x: number, y: number): void {
    removeSortedById(this.doorList, e, entityId);
    this.doors.remove(e, x, y);
  }

  addLoose(e: Entity, x: number, y: number): void {
    insertSortedById(this.looseList, e, entityId);
    this.looseGrid?.add(e, x, y);
  }

  removeLoose(e: Entity, x: number, y: number): void {
    removeSortedById(this.looseList, e, entityId);
    this.looseGrid?.remove(e, x, y);
  }

  /** A member, or undefined for an empty set. */
  any(): Entity | undefined {
    return this.doorList[0] ?? this.looseList[0];
  }
}

/** Slots per candidate of an {@link InteractionCellIndex.filedOnSide} read: its entity, then its filed
 *  node's `x, y`. */
export const FILED_STRIDE = 3;
/** Candidates the {@link InteractionCellIndex.filedOnSide} scratch starts with room for. */
const INITIAL_FILED_CANDIDATES = 128;
/** The candidates a side read collects before it copies them out at their count. */
let filedScratch = new Int32Array(INITIAL_FILED_CANDIDATES * FILED_STRIDE);
let filedUsed = 0;

function collectFiled(e: Entity, x: number, y: number): void {
  if (filedUsed + FILED_STRIDE > filedScratch.length) {
    const grown = new Int32Array(filedScratch.length * 2);
    grown.set(filedScratch);
    filedScratch = grown;
  }
  filedScratch[filedUsed] = e;
  filedScratch[filedUsed + 1] = x;
  filedScratch[filedUsed + 2] = y;
  filedUsed += FILED_STRIDE;
}

type FiledMemo = Map<number, { readonly revision: number; readonly filed: Int32Array }>;

/** The side key of an unowned candidate; a player's key is its slot. */
const NEUTRAL_SIDE = -1;
/** The owner keys one sharing mask spans: the neutral side and every player slot. */
const OWNER_SIDE_KEYS = MAX_PLAYERS + 1;

/** A candidate's side: its owner, and for a shared storehouse the allies it is open to, so every member
 *  of a side answers an `onSide` filter alike. */
function sideKeyOf(world: World, e: Entity): number {
  return (ownerOf(world, e) ?? NEUTRAL_SIDE) + storeSharedWith(world, e) * OWNER_SIDE_KEYS;
}

/**
 * A spatial index over an economy candidate list, answering "nearest candidate to `here` passing
 * `accept`" by the `(length, cell-id, entity-id)` order as a bounded node-ring search. Built per tick
 * over a band, or kept across ticks through {@link add} and {@link remove}.
 *
 * The length is {@link rankLength} under the query's {@link RankFrom}: the Manhattan distance from the
 * ranking origin, or the steps of the walk measured from it. The sweeps run by distance, so under a walk
 * they prune by the least length a distance allows ({@link leastRankLength}).
 *
 * A seeker-independent interaction cell (a building door) is bucketed by that cell. A seeker-dependent
 * one (a loose ground pile) is bucketed by the candidate's own node and resolved per query: its cell lies
 * within the content's largest work-cell offset of that node, so the loose ring runs that slack past the
 * best exact distance. `nearest` merges both winners, so the result matches a full linear scan for any
 * candidate mix.
 *
 * A side-filtered query searches only the sides its filter admits: the candidates split by owner on the
 * first such query and kept current from the Owner journals. Each side's winner merges by the same total
 * order, so skipping a rejected side's candidates wholesale cannot change the pick.
 */
export class InteractionCellIndex {
  private all: CandidateSet;
  /** {@link all} alone, the sets an unfiltered query searches, kept so a query allocates no list. */
  private allSets: readonly CandidateSet[];
  // Doors resolved once when indexed, so no scan re-derives a building's door per query.
  private readonly doorCell = new Map<Entity, NodeId>();
  /** Each loose candidate's own node, the key it is bucketed by. */
  private readonly looseNode = new Map<Entity, NodeId>();
  /** The candidates by owner side; null until the first side-filtered query. */
  private sides: Map<number, CandidateSet> | null = null;
  /** The side each candidate is filed under while {@link sides} is kept. */
  private readonly sideOf = new Map<Entity, number>();
  /** The Owner and StoreSharing membership and value-write generations {@link sides} is current to. */
  private ownerMembership = 0;
  private ownerValues = 0;
  private sharingMembership = 0;
  private sharingValues = 0;
  private readonly refileSide = (e: Entity): void => {
    const filed = this.sideOf.get(e);
    if (filed === undefined || filed === sideKeyOf(this.world, e)) return;
    this.dropFromSide(e, filed);
    this.fileInSide(e);
    this.revision++;
  };
  /** Moves on every edit of the candidates or their sides, so a memo over them knows when to re-read. */
  private revision = 0;
  /** {@link linearNearest}'s `accept` verdicts by list slot, one array per nesting depth since `accept` may
   *  search again; each search leaves its slots empty. */
  private readonly verdictScratch: Verdicts<unknown>[] = [];
  private verdictDepth = 0;
  /** {@link filedOnSide} per owner, with the revision it was read at. */
  private readonly sideFiled: FiledMemo = new Map();
  /** {@link filedUsableBy} per owner, likewise. */
  private readonly usableFiled: FiledMemo = new Map();
  /** Greatest Manhattan offset (half-cell nodes) of a loose candidate's interaction cell from its own
   *  node: a free neighbour, or the work cell of a resource standing on the same node. */
  private readonly slack: number;

  constructor(
    private readonly world: World,
    private readonly ctx: MapContext,
    private readonly terrain: TerrainGraph,
    candidates: readonly Entity[] = [],
    /** A candidate's seeker-independent interaction cell, null for a loose one; a building's door unless
     *  the candidates are reached elsewhere, as a moored ship is from its mooring point. */
    private readonly doorOf: (e: Entity) => NodeId | null = (e) => interactionCellOf(world, ctx, terrain, e),
  ) {
    this.slack = contentIndex(ctx.content).maxResourceWorkOffset;
    this.all = new CandidateSet();
    this.allSets = [this.all];
    for (const e of candidates) this.add(e);
  }

  /** Index positioned `e` by its door, or by its own node when its cell depends on the seeker. */
  add(e: Entity): void {
    this.revision++;
    const { world, terrain } = this;
    const cell = this.doorOf(e);
    if (cell !== null) {
      this.doorCell.set(e, cell);
      this.all.addDoor(e, terrain.xOf(cell), terrain.yOf(cell));
    } else {
      const p = world.get(e, Position);
      const node = terrain.nodeAtClamped(nodeHxOfPosition(p.x, p.y), nodeHyOfPosition(p.x, p.y));
      this.looseNode.set(e, node);
      this.all.addLoose(e, terrain.xOf(node), terrain.yOf(node));
    }
    if (this.sides !== null) this.fileInSide(e);
  }

  /** Drop `e` from the key {@link add} filed it under; a no-op for an entity not indexed. */
  remove(e: Entity): void {
    this.revision++;
    const side = this.sideOf.get(e);
    if (side !== undefined) this.dropFromSide(e, side);
    const { terrain } = this;
    const cell = this.doorCell.get(e);
    if (cell !== undefined) {
      this.doorCell.delete(e);
      this.all.removeDoor(e, terrain.xOf(cell), terrain.yOf(cell));
      return;
    }
    const node = this.looseNode.get(e);
    if (node === undefined) return;
    this.looseNode.delete(e);
    this.all.removeLoose(e, terrain.xOf(node), terrain.yOf(node));
  }

  /** Forget every candidate. */
  clear(): void {
    this.revision++;
    this.all = new CandidateSet();
    this.allSets = [this.all];
    this.doorCell.clear();
    this.looseNode.clear();
    this.sides = null;
    this.sideOf.clear();
  }

  /** Moves on every edit of the candidates or their sides: an equal value means the same candidates on the
   *  same nodes, for a memo over a read of this index. */
  get version(): number {
    return this.revision;
  }

  /** Hand `visit` every door candidate whose door lies in `box`, with that door's node, in no fixed order. */
  forEachDoorIn(box: NodeBox, visit: (e: Entity, x: number, y: number) => void): void {
    this.all.doors.forEachIn(box, visit);
  }

  /** Hand `visit` every loose candidate filed in `box` with its node, in no fixed order. */
  forEachLooseIn(box: NodeBox, visit: (e: Entity, x: number, y: number) => void): void {
    this.gridOfLoose(this.all).forEachIn(box, visit);
  }

  /** Whether the seeker-independent candidate filter admitted anything. */
  hasCandidates(): boolean {
    return this.all.any() !== undefined;
  }

  /** How far, in Manhattan half-cell nodes, a candidate's interaction cell may lie from the node it is
   *  filed at ({@link filedOnSide}): a door candidate is filed at its door, a loose one at its own node. */
  get filedSlack(): number {
    return this.slack;
  }

  /** The candidates on `owner`'s side ({@link sameSideAs}: its own and unowned ones), each as its entity
   *  and filed node in {@link FILED_STRIDE} slots, for a caller that tests many areas against them. Kept
   *  until the candidates or their sides change: the array is the memo itself, read it and never write it. */
  filedOnSide(owner: number): Int32Array {
    return this.filedWhere(this.sideFiled, owner, sameSideAs(this.world, owner));
  }

  /** {@link filedOnSide} for an index of stores, with the storehouses allies opened to `owner`
   *  ({@link usableStoreFor}). */
  filedUsableBy(owner: number): Int32Array {
    return this.filedWhere(this.usableFiled, owner, usableStoreFor(this.world, owner));
  }

  private filedWhere(memo: FiledMemo, owner: number, onSide: (e: Entity) => boolean): Int32Array {
    const sides = this.syncSides();
    const held = memo.get(owner);
    if (held !== undefined && held.revision === this.revision) return held.filed;
    const { terrain } = this;
    filedUsed = 0;
    const visit = (set: CandidateSet): void => {
      const { doorList, looseList } = set;
      for (let i = 0; i < doorList.length; i++) {
        const e = doorList[i] as Entity;
        const cell = this.doorCell.get(e);
        if (cell !== undefined) collectFiled(e, terrain.xOf(cell), terrain.yOf(cell));
      }
      for (let i = 0; i < looseList.length; i++) {
        const e = looseList[i] as Entity;
        const node = this.looseNode.get(e);
        if (node !== undefined) collectFiled(e, terrain.xOf(node), terrain.yOf(node));
      }
    };
    sides.forEach((set) => {
      const member = set.any();
      if (member !== undefined && onSide(member)) visit(set);
    });
    const filed = filedScratch.slice(0, filedUsed);
    memo.set(owner, { revision: this.revision, filed });
    return filed;
  }

  /** A mismatch message per candidate `fresh` keys differently or this index files under a stale side, and
   *  per stale side read it would serve, for a cache verifier. `pending` candidates, ones the owner drops on
   *  its next update, are left out of the comparison. */
  divergence(fresh: InteractionCellIndex, pending: ReadonlySet<Entity> = NONE_PENDING): string[] {
    const out: string[] = [];
    const differs = (a: readonly Entity[], b: readonly Entity[]): boolean => {
      const kept = pending.size === 0 ? a : a.filter((e) => !pending.has(e));
      return kept.length !== b.length || kept.some((e, i) => e !== b[i]);
    };
    if (differs(this.all.doorList, fresh.all.doorList)) out.push('door candidates differ');
    if (differs(this.all.looseList, fresh.all.looseList)) out.push('loose candidates differ');
    for (const [e, cell] of fresh.doorCell) {
      if (this.doorCell.get(e) !== cell) out.push(`candidate ${e} is filed at a stale door`);
    }
    for (const [e, node] of fresh.looseNode) {
      if (this.looseNode.get(e) !== node) out.push(`candidate ${e} is filed at a stale node`);
    }
    if (this.sides !== null) {
      this.syncSides();
      for (const list of [this.all.doorList, this.all.looseList]) {
        for (const e of list) {
          if (pending.has(e)) continue;
          const side = this.sides.get(sideKeyOf(this.world, e));
          const listed = side !== undefined && (side.doorList.includes(e) || side.looseList.includes(e));
          if (!listed || this.sideOf.get(e) !== sideKeyOf(this.world, e)) {
            out.push(`candidate ${e} is filed under a stale side`);
          }
        }
      }
    }
    const reads: readonly [FiledMemo, (owner: number) => Int32Array][] = [
      [this.sideFiled, (owner) => this.filedOnSide(owner)],
      [this.usableFiled, (owner) => this.filedUsableBy(owner)],
    ];
    for (const [memo, read] of reads) {
      for (const [owner, held] of [...memo]) {
        if (held.revision !== this.revision) continue;
        memo.delete(owner);
        const reread = read(owner);
        memo.set(owner, held);
        const same = reread.length === held.filed.length && reread.every((v, i) => v === held.filed[i]);
        if (!same) out.push(`side read of owner ${owner} is stale`);
      }
    }
    return out;
  }

  /**
   * The nearest candidate to `here` that `accept` qualifies, by the `(length, cell-id, entity-id)` order,
   * or null when none does. `accept` must be side-effect-free: which candidates a search asks, and in
   * what order, depends on the index's layout, never the winner.
   */
  nearest<P>(
    here: NodeId,
    /** What the candidates are ranked from: `here` itself, by distance, the seeker's walk from it, or
     *  another node or the walk from there, as a flag centre for a carrier working outward from its flag.
     *  `here` stays the route start the interaction cell, sealing and veto are judged from. */
    rank: RankFrom,
    accept: (e: Entity) => Qualified<P> | null,
    /** Rejects whole interaction cells and bounds the sweep: every gate-passing cell lies in `gate.bounds`. */
    gate?: SpatialGate,
    /** Rejects cells this seeker's own routes just failed on. `here` is exempt; never bounds the sweep. */
    avoid?: (cell: NodeId) => boolean,
    /** Rejects a candidate owned by another player. It must read nothing but the candidate's
     *  {@link Owner} and {@link StoreSharing}, as {@link sameSideAs} and {@link usableStoreFor} do: a
     *  search asks it once per side. */
    onSide?: (e: Entity) => boolean,
  ): NearestByCell<P> | null {
    const sets = this.setsOn(onSide);
    const origin = rankOrigin(rank);
    const walk = rankWalk(rank);
    // Typed by assertion: reassigned in the loop, so flow narrowing must not pin it to null.
    let door = null as NearestByCell<P> | null;
    for (let i = 0; i < sets.length; i++) {
      const set = sets[i] as CandidateSet;
      door = nearerOf(door, this.doorNearest(set, here, origin, accept, gate, avoid, walk, door?.distance));
    }
    let best = door;
    for (let i = 0; i < sets.length; i++) {
      const set = sets[i] as CandidateSet;
      best = nearerOf(best, this.looseNearest(set, here, origin, accept, gate, avoid, walk, best?.distance));
    }
    return best;
  }

  /** The {@link nearest} winner when every candidate it could pick is in `field`, ascending-id candidates
   *  of this index: one exact scan, for a caller that already narrowed the field to a few. */
  nearestAmong<P>(
    field: readonly Entity[],
    /** The leading entries of `field` that form it. */
    count: number,
    here: NodeId,
    rank: RankFrom,
    accept: (e: Entity) => Qualified<P> | null,
    gate?: SpatialGate,
    avoid?: (cell: NodeId) => boolean,
  ): NearestByCell<P> | null {
    const unbounded = Number.POSITIVE_INFINITY;
    const walk = rankWalk(rank);
    return this.linearNearest(field, here, accept, gate, avoid, rankOrigin(rank), walk, unbounded, count);
  }

  /** Every candidate of `field` that {@link nearestAmong} could pick, each with its resolved cell, in the
   *  `(length, cell-id, entity-id)` order: {@link firstUnvetoed} under a further `avoid` is then the
   *  {@link nearestAmong} winner under both, for a caller that asks again under many. */
  rankedAmong<P>(
    field: readonly Entity[],
    count: number,
    here: NodeId,
    rank: RankFrom,
    accept: (e: Entity) => Qualified<P> | null,
    gate?: SpatialGate,
    avoid?: (cell: NodeId) => boolean,
  ): NearestByCell<P>[] {
    const { world, ctx, terrain } = this;
    const origin = rankOrigin(rank);
    const walk = rankWalk(rank);
    const ranked: NearestByCell<P>[] = [];
    for (let i = 0; i < count; i++) {
      const e = field[i];
      if (e === undefined) continue;
      const door = this.doorCell.get(e);
      if (door === undefined && this.gatedOutLoose(gate, e)) continue;
      const hit = accept(e);
      if (hit === null) continue;
      const cell = door ?? interactionCell(world, ctx, terrain, e, here);
      if (gate !== undefined && !gate.allowsNode(cell)) continue;
      if (vetoed(avoid, here, cell)) continue;
      if (door === undefined && this.pileCellSealed(e, here, cell)) continue;
      // Every candidate may be the first a later veto leaves, so each length is asked in full: up to
      // the longest the walk measures.
      const distance = rankLength(walk, cell, manhattan(terrain, origin, cell), walk?.maxSteps);
      ranked.push({ entity: e, cell, distance, payload: hit.payload });
    }
    return ranked.sort((a, b) => a.distance - b.distance || a.cell - b.cell || a.entity - b.entity);
  }

  /** The {@link nearest} winner among the door-bucketed candidates, for an `accept` that only a building
   *  can pass. */
  nearestDoor<P>(
    here: NodeId,
    rank: RankFrom,
    accept: (e: Entity) => Qualified<P> | null,
    gate?: SpatialGate,
    avoid?: (cell: NodeId) => boolean,
    onSide?: (e: Entity) => boolean,
  ): NearestByCell<P> | null {
    const origin = rankOrigin(rank);
    const walk = rankWalk(rank);
    let best = null as NearestByCell<P> | null;
    for (const set of this.setsOn(onSide)) {
      best = nearerOf(best, this.doorNearest(set, here, origin, accept, gate, avoid, walk, best?.distance));
    }
    return best;
  }

  /** The {@link nearest} winner among the candidates without a door: the building-less ones. */
  nearestLoose<P>(
    here: NodeId,
    rank: RankFrom,
    accept: (e: Entity) => Qualified<P> | null,
    gate?: SpatialGate,
    avoid?: (cell: NodeId) => boolean,
    onSide?: (e: Entity) => boolean,
  ): NearestByCell<P> | null {
    // Typed by assertion: reassigned in the loop, so flow narrowing must not pin it to null.
    let best = null as NearestByCell<P> | null;
    const origin = rankOrigin(rank);
    const walk = rankWalk(rank);
    for (const set of this.setsOn(onSide)) {
      best = nearerOf(best, this.looseNearest(set, here, origin, accept, gate, avoid, walk, best?.distance));
    }
    return best;
  }

  /** The candidate sets a query filtered by `onSide` searches: every candidate when it admits every side,
   *  else the sides it admits. */
  private setsOn(onSide: ((e: Entity) => boolean) | undefined): readonly CandidateSet[] {
    if (onSide === undefined) return this.allSets;
    const sides = this.syncSides();
    const admitted: CandidateSet[] = [];
    sides.forEach((set) => {
      const member = set.any();
      if (member !== undefined && onSide(member)) admitted.push(set);
    });
    return admitted.length === sides.size ? this.allSets : admitted;
  }

  /** {@link sides}, split on first use and caught up to the Owner and StoreSharing writes since. */
  private syncSides(): Map<number, CandidateSet> {
    const { world } = this;
    const membership = world.componentGeneration(Owner);
    const values = world.componentValueGeneration(Owner);
    const sharingMembership = world.componentGeneration(StoreSharing);
    const sharingValues = world.componentValueGeneration(StoreSharing);
    if (
      this.sides !== null &&
      membership === this.ownerMembership &&
      values === this.ownerValues &&
      sharingMembership === this.sharingMembership &&
      sharingValues === this.sharingValues
    ) {
      return this.sides;
    }
    let sides = this.sides;
    const replayed =
      sides !== null &&
      world.replayMembershipSince(Owner, this.ownerMembership, this.refileSide) &&
      world.replayValueWritesSince(Owner, this.ownerValues, this.refileSide) &&
      world.replayMembershipSince(StoreSharing, this.sharingMembership, this.refileSide) &&
      world.replayValueWritesSince(StoreSharing, this.sharingValues, this.refileSide);
    if (sides === null || !replayed) {
      world.journalMembership(Owner);
      world.journalValueWrites(Owner);
      world.journalMembership(StoreSharing);
      world.journalValueWrites(StoreSharing);
      sides = new Map();
      this.sides = sides;
      this.revision++;
      this.sideOf.clear();
      for (const e of this.all.doorList) this.fileInSide(e);
      for (const e of this.all.looseList) this.fileInSide(e);
    }
    this.ownerMembership = membership;
    this.ownerValues = values;
    this.sharingMembership = sharingMembership;
    this.sharingValues = sharingValues;
    return sides;
  }

  /** File indexed `e` under its owner's side. */
  private fileInSide(e: Entity): void {
    const sides = this.sides;
    if (sides === null) return;
    const key = sideKeyOf(this.world, e);
    let set = sides.get(key);
    if (set === undefined) {
      set = new CandidateSet();
      sides.set(key, set);
    }
    this.sideOf.set(e, key);
    const { terrain } = this;
    const cell = this.doorCell.get(e);
    if (cell !== undefined) {
      set.addDoor(e, terrain.xOf(cell), terrain.yOf(cell));
      return;
    }
    const node = this.looseNode.get(e);
    if (node !== undefined) set.addLoose(e, terrain.xOf(node), terrain.yOf(node));
  }

  /** Drop `e` from side `key`, forgetting the side once empty. */
  private dropFromSide(e: Entity, key: number): void {
    this.sideOf.delete(e);
    const set = this.sides?.get(key);
    if (set === undefined) return;
    const { terrain } = this;
    const cell = this.doorCell.get(e);
    if (cell !== undefined) set.removeDoor(e, terrain.xOf(cell), terrain.yOf(cell));
    else {
      const node = this.looseNode.get(e);
      if (node !== undefined) set.removeLoose(e, terrain.xOf(node), terrain.yOf(node));
    }
    if (set.any() === undefined) this.sides?.delete(key);
  }

  /** The nearest door-bucketed candidate of `set` that could beat `bound`, a length some other winner
   *  already holds, or null. */
  private doorNearest<P>(
    set: CandidateSet,
    here: NodeId,
    rank: NodeId,
    accept: (e: Entity) => Qualified<P> | null,
    gate: SpatialGate | undefined,
    avoid: ((cell: NodeId) => boolean) | undefined,
    walk: WalkLengths | undefined,
    bound = Number.POSITIVE_INFINITY,
  ): NearestByCell<P> | null {
    if (set.doors.size <= RING_MIN_BUCKETS) {
      return this.linearNearest(set.doorList, here, accept, gate, avoid, rank, walk, bound);
    }
    const hx = this.terrain.xOf(rank);
    const hy = this.terrain.yOf(rank);
    let reach = set.doors.reach(hx, hy);
    if (gate !== undefined) reach = Math.min(reach, boundsReach(gate, hx, hy));
    const maxRadius = Math.min(NEAREST_RING_MAX_RADIUS, reach);
    const best = this.ringNearest(set.doors, here, rank, maxRadius, accept, gate, avoid, walk, bound);
    // An exhaustive sweep proves its answer; otherwise the ring cap stopped short and the blocks past it
    // decide, unless the length held already beats every node past the cap.
    const held = rankSweepRadius(walk, Math.min(bound, best?.distance ?? bound));
    if (reach <= NEAREST_RING_MAX_RADIUS || held <= maxRadius) return best;
    let far = best;
    set.doors.farFirst(hx, hy, maxRadius, reach, 0, gate?.bounds, held, (x, y, d, bucket) => {
      far = this.pickInRing(x, y, d, bucket, here, accept, gate, avoid, walk, far);
      return rankSweepRadius(walk, Math.min(bound, far?.distance ?? bound));
    });
    return far;
  }

  /** The nearest door-bucketed candidate within Manhattan `maxRadius` of `rank`, or null, by the
   *  `(length, cell-id, entity-id)` order. */
  private ringNearest<P>(
    doors: CellGrid,
    here: NodeId,
    rank: NodeId,
    maxRadius: number,
    accept: (e: Entity) => Qualified<P> | null,
    gate: SpatialGate | undefined,
    avoid: ((cell: NodeId) => boolean) | undefined,
    walk: WalkLengths | undefined,
    bound: number,
  ): NearestByCell<P> | null {
    let best: NearestByCell<P> | null = null;
    doors.nearestFirst(this.terrain.xOf(rank), this.terrain.yOf(rank), maxRadius, 0, (x, y, d, bucket) => {
      if (leastRankLength(walk, d) <= bound) {
        best = this.pickInRing(x, y, d, bucket, here, accept, gate, avoid, walk, best);
      }
      return rankSweepRadius(walk, Math.min(bound, best?.distance ?? bound));
    });
    return best;
  }

  /** Fold node `(x,y)`'s door `bucket`, Manhattan `span` from the ranking origin, into the running `best`.
   *  Distinct nodes carry distinct cell ids, so a nearer or lower cell wins outright and the entity-id
   *  tie-break only decides within one ascending-id bucket. */
  private pickInRing<P>(
    x: number,
    y: number,
    span: number,
    bucket: readonly Entity[],
    here: NodeId,
    accept: (e: Entity) => Qualified<P> | null,
    gate: SpatialGate | undefined,
    avoid: ((cell: NodeId) => boolean) | undefined,
    walk: WalkLengths | undefined,
    best: NearestByCell<P> | null,
  ): NearestByCell<P> | null {
    if (bucket.length === 0) return best;
    const cell = this.terrain.nodeAt(x, y); // an occupied bucket sits on the map
    // Can't beat a nearer winner, or a lower cell at the same length.
    const least = leastRankLengthTo(this.terrain, walk, cell, span);
    if (best !== null && !closer(least, cell, best.distance, best.cell)) return best;
    if (gate !== undefined && !gate.allowsNode(cell)) return best; // the whole cell is out of bounds
    if (vetoed(avoid, here, cell)) return best; // a goal this seeker cannot reach
    for (let i = 0; i < bucket.length; i++) {
      const e = bucket[i];
      if (e === undefined) continue; // i < length, so only for the type
      const hit = accept(e);
      if (hit === null) continue;
      // The walk is read behind every filter: measuring it may flood.
      const distance = rankLength(walk, cell, span, best?.distance);
      if (walk !== undefined && best !== null && !closer(distance, cell, best.distance, best.cell))
        return best;
      return { entity: e, cell, distance, payload: hit.payload };
    }
    return best;
  }

  /**
   * The nearest loose candidate that could beat `bound`, a length some other winner already holds, or
   * null. A node `d` from `rank` holds candidates at least `d - slack` from it, so the sweep ends once
   * no cell that far can rank under the best length; a cap short of that hands the farther nodes to the
   * block search.
   */
  private looseNearest<P>(
    set: CandidateSet,
    here: NodeId,
    rank: NodeId,
    accept: (e: Entity) => Qualified<P> | null,
    gate: SpatialGate | undefined,
    avoid: ((cell: NodeId) => boolean) | undefined,
    walk: WalkLengths | undefined,
    bound = Number.POSITIVE_INFINITY,
  ): NearestByCell<P> | null {
    if (set.looseList.length <= RING_MIN_BUCKETS) {
      return this.linearNearest(set.looseList, here, accept, gate, avoid, rank, walk, bound);
    }
    const { terrain, slack } = this;
    const grid = this.gridOfLoose(set);
    const hx = terrain.xOf(rank);
    const hy = terrain.yOf(rank);
    let reach = grid.reach(hx, hy);
    if (gate !== undefined) reach = Math.min(reach, boundsReach(gate, hx, hy) + slack);
    const maxRadius = Math.min(NEAREST_RING_MAX_RADIUS, reach);
    // Typed by assertion: assigned in the visit, so flow narrowing must not pin it to null.
    let best = null as NearestByCell<P> | null;
    /** The Manhattan distance past which no cell beats the length held so far. */
    const held = (): number => rankSweepRadius(walk, Math.min(bound, best?.distance ?? bound));
    // A candidate's cell lies within `slack` of its node, so nothing past that distance plus the slack can
    // come nearer.
    grid.nearestFirst(hx, hy, maxRadius, slack, (_x, _y, _d, bucket) => {
      for (let j = 0; j < bucket.length; j++) {
        const e = bucket[j];
        if (e !== undefined) best = this.weighLoose(e, here, rank, accept, gate, avoid, walk, best);
      }
      return held();
    });
    // Past the cap only nodes farther than `maxRadius` remain, and none can beat a bound short of it.
    if (reach <= NEAREST_RING_MAX_RADIUS || held() + slack < maxRadius) return best;
    const box = gate?.bounds;
    grid.farFirst(hx, hy, maxRadius, reach, slack, box, held(), (x, y, _d, bucket) => {
      // No gate-passing cell lies within slack of a node off the gate's box.
      if (box === undefined || nearBox(box, x, y, slack)) {
        for (let j = 0; j < bucket.length; j++) {
          const e = bucket[j];
          if (e !== undefined) best = this.weighLoose(e, here, rank, accept, gate, avoid, walk, best);
        }
      }
      return held();
    });
    return best;
  }

  private gridOfLoose(set: CandidateSet): CellGrid {
    if (set.looseGrid === null) {
      const { terrain } = this;
      const grid = new CellGrid();
      const list = set.looseList;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        const node = e === undefined ? undefined : this.looseNode.get(e);
        if (e !== undefined && node !== undefined) grid.add(e, terrain.xOf(node), terrain.yOf(node));
      }
      set.looseGrid = grid;
    }
    return set.looseGrid;
  }

  /** `best`, or loose candidate `e` when it qualifies and precedes `best` in the total order. */
  private weighLoose<P>(
    e: Entity,
    here: NodeId,
    rank: NodeId,
    accept: (e: Entity) => Qualified<P> | null,
    gate: SpatialGate | undefined,
    avoid: ((cell: NodeId) => boolean) | undefined,
    walk: WalkLengths | undefined,
    best: NearestByCell<P> | null,
  ): NearestByCell<P> | null {
    if (best !== null && leastRankLength(walk, this.looseFloor(e, rank)) > best.distance) return best;
    if (this.gatedOutLoose(gate, e)) return best;
    const hit = accept(e);
    if (hit === null) return best;
    const cell = interactionCell(this.world, this.ctx, this.terrain, e, here);
    const span = manhattan(this.terrain, rank, cell);
    if (best !== null && !precedes(leastRankLengthTo(this.terrain, walk, cell, span), cell, e, best)) {
      return best;
    }
    if (gate !== undefined && !gate.allowsNode(cell)) return best;
    if (vetoed(avoid, here, cell)) return best;
    const distance = rankLength(walk, cell, span, best?.distance);
    if (walk !== undefined && best !== null && !precedes(distance, cell, e, best)) return best;
    if (this.pileCellSealed(e, here, cell)) return best;
    return { entity: e, cell, distance, payload: hit.payload };
  }

  /** The least Manhattan distance from `rank` loose candidate `e`'s interaction cell can lie at: its own
   *  node's, less {@link slack}. */
  private looseFloor(e: Entity, rank: NodeId): number {
    const node = this.looseNode.get(e);
    return node === undefined ? 0 : manhattan(this.terrain, rank, node) - this.slack;
  }

  /** Whether `gate` rules loose candidate `e` out from its own node alone, sparing the per-seeker cell
   *  resolution: the cell lies within {@link slack} of that node. */
  private gatedOutLoose(gate: SpatialGate | undefined, e: Entity): boolean {
    if (gate?.mayAllowNear === undefined) return false;
    const node = this.looseNode.get(e);
    if (node === undefined) return false;
    return !gate.mayAllowNear(this.terrain.xOf(node), this.terrain.yOf(node), this.slack);
  }

  /**
   * Whether loose pile `e` resolved to a `cell` no walk from `here` enters: a structure covers it, or it
   * lies across a sealed pocket wall. A pile whose every stance is walled off resolves to its own anchor,
   * and a fetcher sent there path-fails on every re-pick. A palisade or a door-less building is worked
   * from cells its own drive picks, so only a structure-less stockpile is judged. Checked after the cheap
   * gates.
   */
  private pileCellSealed(e: Entity, here: NodeId, cell: NodeId): boolean {
    const { world } = this;
    if (cell === here || !world.has(e, Stockpile) || world.has(e, Building) || world.has(e, Palisade)) {
      return false;
    }
    const regions = routeRegions(this.world, this.ctx, this.terrain);
    return !regions.standable(cell) || regions.unroutable(here, cell);
  }

  /** The exact linear scan the rings accelerate, for a short list. A list runs in id order, so under a walk
   *  the candidate nearest by distance is found first and its walk measured: the scan by walk then asks
   *  every other walk only up to that length, and a search no candidate passes measures none. Both scans
   *  share each candidate's `accept` verdict. */
  private linearNearest<P>(
    list: readonly Entity[],
    here: NodeId,
    accept: (e: Entity) => Qualified<P> | null,
    gate: SpatialGate | undefined,
    avoid: ((cell: NodeId) => boolean) | undefined,
    rank: NodeId,
    walk: WalkLengths | undefined,
    bound: number,
    count = list.length,
  ): NearestByCell<P> | null {
    if (walk === undefined) {
      return this.linearScan(list, here, accept, gate, avoid, rank, undefined, bound, count, null, null);
    }
    const depth = this.verdictDepth++;
    this.verdictScratch[depth] ??= [];
    const verdicts = this.verdictScratch[depth] as Verdicts<P>;
    try {
      const unbounded = Number.POSITIVE_INFINITY;
      const direct = this.linearScan(
        list,
        here,
        accept,
        gate,
        avoid,
        rank,
        undefined,
        unbounded,
        count,
        null,
        verdicts,
      );
      if (direct === null) return null;
      const seed = { ...direct, distance: rankLength(walk, direct.cell, direct.distance, bound) };
      const found = this.linearScan(
        list,
        here,
        accept,
        gate,
        avoid,
        rank,
        walk,
        bound,
        count,
        seed,
        verdicts,
      );
      return found !== null && found.distance > bound ? null : found;
    } finally {
      verdicts.fill(undefined, 0, Math.min(count, verdicts.length));
      this.verdictDepth--;
    }
  }

  /** {@link nearestByCell}'s loop and tie-break, resolving each candidate's cell in place, over the
   *  candidates that could beat `bound` and `seed`, a candidate of the list already weighed. The filters
   *  are pure, so a candidate the best so far already beats skips them, the gate's cheap node test runs
   *  before `accept`, which may be a whole task check, and its costly cell test last. `verdicts`, when given,
   *  keeps each slot's `accept` verdict for the next scan of the same list. */
  private linearScan<P>(
    list: readonly Entity[],
    here: NodeId,
    accept: (e: Entity) => Qualified<P> | null,
    gate: SpatialGate | undefined,
    avoid: ((cell: NodeId) => boolean) | undefined,
    rank: NodeId,
    walk: WalkLengths | undefined,
    bound: number,
    count: number,
    seed: NearestByCell<P> | null,
    verdicts: Verdicts<P> | null,
  ): NearestByCell<P> | null {
    const { world, ctx, terrain } = this;
    let bestEntity: Entity | undefined = seed?.entity;
    let bestHit: Qualified<P> | null = seed;
    let bestNode: NodeId | undefined = seed?.cell;
    let bestDist = seed?.distance ?? Number.POSITIVE_INFINITY;
    let bestCell: number = seed?.cell ?? Number.POSITIVE_INFINITY;
    for (let i = 0; i < count; i++) {
      const e = list[i];
      if (e === undefined || e === seed?.entity) continue;
      const door = this.doorCell.get(e);
      let hit: Qualified<P> | null;
      let cell: NodeId;
      let span: number;
      if (door !== undefined) {
        cell = door;
        span = manhattan(terrain, rank, cell);
        const least = leastRankLengthTo(terrain, walk, cell, span);
        if (least > bound || !closer(least, cell, bestDist, bestCell)) continue;
        hit = verdictOf(verdicts, i, e, accept);
        if (hit === null) continue;
      } else {
        const floor = leastRankLength(walk, this.looseFloor(e, rank));
        if (floor > Math.min(bound, bestDist) || this.gatedOutLoose(gate, e)) continue;
        hit = verdictOf(verdicts, i, e, accept);
        if (hit === null) continue;
        cell = interactionCell(world, ctx, terrain, e, here);
        span = manhattan(terrain, rank, cell);
        const least = leastRankLengthTo(terrain, walk, cell, span);
        if (least > bound || !closer(least, cell, bestDist, bestCell)) continue;
      }
      if (gate !== undefined && !gate.allowsNode(cell)) continue;
      if (vetoed(avoid, here, cell)) continue;
      // The walk is read behind the cheap filters: measuring it may flood.
      const distance = rankLength(walk, cell, span, Math.min(bound, bestDist));
      if (walk !== undefined && (distance > bound || !closer(distance, cell, bestDist, bestCell))) continue;
      if (door === undefined && this.pileCellSealed(e, here, cell)) continue;
      bestEntity = e;
      bestHit = hit;
      bestNode = cell;
      bestDist = distance;
      bestCell = cell;
    }
    return bestEntity === undefined || bestHit === null || bestNode === undefined
      ? null
      : { entity: bestEntity, cell: bestNode, distance: bestDist, payload: bestHit.payload };
  }
}

/** `accept` verdicts by list slot; an empty slot is not yet asked. */
type Verdicts<P> = (Qualified<P> | null | undefined)[];

/** `accept(e)` for the list slot `i`, asked once per search when `verdicts` keeps the slots. */
function verdictOf<P>(
  verdicts: Verdicts<P> | null,
  i: number,
  e: Entity,
  accept: (e: Entity) => Qualified<P> | null,
): Qualified<P> | null {
  if (verdicts === null) return accept(e);
  let hit = verdicts[i];
  if (hit === undefined) {
    hit = accept(e);
    verdicts[i] = hit;
  }
  return hit;
}

/** Whether `avoid` rejects `cell`, a goal this seeker's routes just failed on; its own cell `here` is
 *  exempt. */
function vetoed(avoid: ((cell: NodeId) => boolean) | undefined, here: NodeId, cell: NodeId): boolean {
  return avoid !== undefined && cell !== here && avoid(cell);
}

/** The first of a {@link InteractionCellIndex.rankedAmong} ranking from `here` that `avoid` lets through,
 *  under the scans' own veto rule (a candidate at `here` is exempt), or null. */
export function firstUnvetoed<P>(
  ranked: readonly NearestByCell<P>[],
  here: NodeId,
  avoid: (cell: NodeId, entity: Entity) => boolean,
): NearestByCell<P> | null {
  for (const candidate of ranked) {
    if (candidate.cell === here || !avoid(candidate.cell, candidate.entity)) return candidate;
  }
  return null;
}

/** Whether `(x, y)` lies within `slack` of `box` on both axes, as a node within Manhattan `slack` of a
 *  node of the box does. */
export function nearBox(box: NodeBox, x: number, y: number, slack: number): boolean {
  return x >= box.minX - slack && x <= box.maxX + slack && y >= box.minY - slack && y <= box.maxY + slack;
}

/** The ring radius from `(x,y)` covering every node of `gate.bounds`. */
function boundsReach(gate: SpatialGate, x: number, y: number): number {
  const b = gate.bounds;
  return Math.max(x - b.minX, b.maxX - x) + Math.max(y - b.minY, b.maxY - y);
}

/**
 * The `(length, cell-id, entity-id)` winner over `list`, where `resolve` maps a candidate to its
 * interaction cell or to null to skip it. `rank` is what the candidates are ranked from, usually the
 * seeker but a flag centre when a bound gatherer works outward from its flag, so a candidate may be ranked
 * from a different node than the one its interaction cell resolves against.
 */
export function nearestByCell<P = null>(
  terrain: TerrainGraph,
  list: readonly Entity[],
  rank: RankFrom,
  resolve: (entity: Entity) => CellMatch<P> | null,
  /** Rejects a candidate owned by another player before `resolve` runs. Scans over unowned map features
   *  (standing resources, ground heaps) omit it. */
  onSide?: (e: Entity) => boolean,
): NearestByCell<P> | null {
  const origin = rankOrigin(rank);
  const walk = rankWalk(rank);
  let bestEntity: Entity | undefined;
  let bestMatch: CellMatch<P> | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  let bestCell = Number.POSITIVE_INFINITY;
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    if (entity === undefined) continue;
    if (onSide !== undefined && !onSide(entity)) continue; // another player's candidate
    const match = resolve(entity);
    if (match === null) continue;
    const { cell } = match;
    const distance = rankLength(walk, cell, manhattan(terrain, origin, cell), bestDist);
    if (closer(distance, cell, bestDist, bestCell)) {
      bestEntity = entity;
      bestMatch = match;
      bestDist = distance;
      bestCell = cell;
    }
  }
  return bestEntity === undefined || bestMatch === null
    ? null
    : { entity: bestEntity, cell: bestMatch.cell, distance: bestDist, payload: bestMatch.payload };
}

/** Whether `(distance, cell, entity)` precedes `best` in the total order every scan here shares. */
export function precedes<P>(distance: number, cell: NodeId, entity: Entity, best: NearestByCell<P>): boolean {
  if (distance !== best.distance) return distance < best.distance;
  if (cell !== best.cell) return cell < best.cell;
  return entity < best.entity;
}

/** The lower of two winners by `(length, cell-id, entity-id)`, the same total order the linear scans
 *  produce, so merging winners of disjoint or overlapping lists cannot pick a different candidate. */
export function nearerOf<P>(a: NearestByCell<P> | null, b: NearestByCell<P> | null): NearestByCell<P> | null {
  if (a === null) return b;
  if (b === null) return a;
  return precedes(b.distance, b.cell, b.entity, a) ? b : a;
}
