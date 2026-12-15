import {
  PathFollow,
  type PathFollowState,
  PathRoute,
  Position,
  type PositionState,
} from '../../components/index.js';
import type { Fixed } from '../../core/fixed.js';
import { ChangeFeed } from '../../ecs/change-feed.js';
import type { Entity, World } from '../../ecs/world.js';
import type { HalfCellNode } from '../../nav/halfcell.js';
import type { NodeId } from '../../nav/terrain/index.js';
import { HeldNodes, NO_NODE } from './held-nodes.js';
import { moverNode, moverNodeNear, sameMoverNodeOnLeg } from './mover-node.js';

/** The read side of a {@link NodeMoves} subscription: a {@link ChangeFeed} of node changes. */
export interface NodeMoveFeed {
  readonly pending: boolean;
  drain(consume: (entity: Entity) => void): boolean;
  peek(visit: (entity: Entity) => void): boolean;
  /** The node `e` was held at by the last pump, {@link NO_NODE} in `hx` for no Position: inside a
   *  {@link drain}'s consumer, the node `e` reads now, so the consumer need not re-derive it. */
  heldHx(e: Entity): number;
  heldHy(e: Entity): number;
  /** Whether `e`'s node may differ from the one this feed's last drain left it at, asked without a pump:
   *  a Position or route write to it waits for the next pump, or a pump since forwarded a change. */
  mayHaveMoved(e: Entity): boolean;
}

/**
 * The entities whose half-cell node changed, fanned out to every index keyed on an entity's node, a
 * mover's by {@link moverNode}. One feed takes every Position and route write and the shared pass forwards
 * only a node change, so a walker's in-node steps cost one compare instead of one replay per index. Each
 * subscriber gets an entity at least once whenever its node at the subscriber's drain differs from its
 * node at the previous drain; an index that reads a sub-node position watches Position values itself.
 */
class NodeMoves {
  private readonly writes: ChangeFeed;
  private readonly subscribers: ChangeFeed[] = [];
  /** Each entity's node at the last pass, {@link NO_NODE} for one without a Position. */
  private readonly nodes = new HeldNodes();
  /** The pump's per-write consumer, a field rather than a method so the drain calls it directly. */
  private readonly compare = (e: Entity): void => {
    const p = this.world.tryGet(e, Position);
    const nodes = this.nodes;
    const heldHx = nodes.hx(e);
    const heldHy = nodes.hy(e);
    let hx = NO_NODE;
    let hy = 0;
    if (p !== undefined) {
      const node =
        heldHx === NO_NODE ? moverNode(this.world, e, p) : moverNodeNear(this.world, e, p, heldHx, heldHy);
      hx = node.hx;
      hy = node.hy;
    }
    if (heldHx === hx && heldHy === hy) return;
    nodes.set(e, hx, hy, this.world.nextEntityId);
    const subscribers = this.subscribers;
    for (let i = 0; i < subscribers.length; i++) subscribers[i]?.record(e);
  };

  constructor(private readonly world: World) {
    // Membership too: a Position re-added elsewhere must move the held node, or a later step back
    // onto the old node would compare equal and go unseen. A route installed, advanced or dropped can
    // start or end a column step without a Position write.
    this.writes = world.watchChanges([Position, PathFollow, PathRoute], [Position, PathFollow, PathRoute]);
    this.resync();
  }

  heldHx(e: Entity): number {
    return this.nodes.hx(e);
  }

  heldHy(e: Entity): number {
    return this.nodes.hy(e);
  }

  /** Whether `e`'s held node is its live one: held, and no write to `e` is waiting for the next pass. */
  holdsLive(e: Entity): boolean {
    return this.nodes.hx(e) !== NO_NODE && !this.writes.has(e);
  }

  /** Whether a write to `e` waits for the next pass. */
  writePending(e: Entity): boolean {
    return this.writes.has(e);
  }

  /** `e`'s Position for a move from `was` to `p` on the leg from stop `from` to stop `to` of a route over a
   *  lattice `width` nodes wide, unheard by the pass when `e` reads one node at both. With no write pending,
   *  the held node is `e`'s node at `was`, so the pass's compare would find nothing to forward. */
  mutPosition(
    e: Entity,
    was: { readonly x: Fixed; readonly y: Fixed },
    p: { readonly x: Fixed; readonly y: Fixed },
    width: number,
    from: NodeId | undefined,
    to: NodeId | undefined,
    seen: boolean,
  ): PositionState {
    if (!this.writes.has(e) && sameMoverNodeOnLeg(was, p, width, from, to)) {
      return this.world.mutUnheardBy(e, Position, this.writes, seen);
    }
    return seen ? this.world.mut(e, Position) : this.world.mutUnseen(e, Position);
  }

  /** `e`'s PathFollow for a write that leaves its node as it is, unheard by the pass. */
  mutFollowKeepingNode(e: Entity, seen: boolean): PathFollowState {
    return this.world.mutUnheardBy(e, PathFollow, this.writes, seen);
  }

  subscribe(): NodeMoveFeed {
    const feed = new ChangeFeed();
    this.subscribers.push(feed);
    return new Subscription(this, feed);
  }

  /** Forward the node changes since the last pass. */
  pump(): void {
    if (!this.writes.pending) return;
    if (this.writes.drain(this.compare)) {
      for (const feed of this.subscribers) feed.lose();
      this.resync();
    }
  }

  private resync(): void {
    const idLimit = this.world.nextEntityId;
    this.nodes.reset(idLimit);
    for (const e of this.world.query(Position)) {
      const node = moverNode(this.world, e, this.world.get(e, Position));
      this.nodes.set(e, node.hx, node.hy, idLimit);
    }
  }

  /** Every held node against the live Position after a pass, so a missed write surfaces here instead of
   *  as a stale subscriber index. */
  verify(): string[] {
    this.pump();
    for (let e = 0; e < this.nodes.size; e++) {
      const p = this.world.tryGet(e as Entity, Position);
      const node = p === undefined ? undefined : moverNode(this.world, e as Entity, p);
      const hx = node === undefined ? NO_NODE : node.hx;
      const hy = node === undefined ? 0 : node.hy;
      if (this.nodes.hx(e as Entity) !== hx || (p !== undefined && this.nodes.hy(e as Entity) !== hy)) {
        return [`nodeMoves holds a stale node for entity ${e}`];
      }
    }
    for (const e of this.world.query(Position)) {
      if (e >= this.nodes.size) return [`nodeMoves never held positioned entity ${e}`];
    }
    return [];
  }
}

class Subscription implements NodeMoveFeed {
  constructor(
    private readonly moves: NodeMoves,
    private readonly feed: ChangeFeed,
  ) {}

  get pending(): boolean {
    this.moves.pump();
    return this.feed.pending;
  }

  drain(consume: (entity: Entity) => void): boolean {
    this.moves.pump();
    return this.feed.drain(consume);
  }

  peek(visit: (entity: Entity) => void): boolean {
    this.moves.pump();
    return this.feed.peek(visit);
  }

  heldHx(e: Entity): number {
    return this.moves.heldHx(e);
  }

  heldHy(e: Entity): number {
    return this.moves.heldHy(e);
  }

  mayHaveMoved(e: Entity): boolean {
    return this.moves.writePending(e) || this.feed.has(e);
  }
}

const byWorld = new WeakMap<World, NodeMoves>();

/** {@link heldMoverNode}'s result, reused so a per-entity read allocates nothing. */
const held = { hx: 0, hy: 0 };

/**
 * {@link moverNode} of positioned `e`, read off the last pass's held node when no Position or route write
 * to `e` has come since, so a reader after any subscriber's drain skips the derivation. The result is
 * shared and overwritten by the next call.
 */
export function heldMoverNode(world: World, e: Entity): Readonly<HalfCellNode> {
  const moves = byWorld.get(world);
  if (moves === undefined || !moves.holdsLive(e)) return moverNode(world, e, world.get(e, Position));
  held.hx = moves.heldHx(e);
  held.hy = moves.heldHy(e);
  return held;
}

/**
 * `world.mut(e, Position)` for walker `e` moving from its stored Position `was` to `p` on the leg from stop
 * `from` to stop `to` (its route's stops before and at its follow index, on a lattice `width` nodes wide):
 * the node-moves pass hears the write only when it may move `e`'s node, so a step inside a node costs the
 * pass nothing. Without `seen` the touched log does not hear it either, for a step the read view derives
 * (`inspect/walk-legs.ts`).
 */
export function mutWalkerPosition(
  world: World,
  e: Entity,
  was: { readonly x: Fixed; readonly y: Fixed },
  p: { readonly x: Fixed; readonly y: Fixed },
  width: number,
  from: NodeId | undefined,
  to: NodeId | undefined,
  seen = true,
): PositionState {
  const moves = byWorld.get(world);
  if (moves !== undefined) return moves.mutPosition(e, was, p, width, from, to, seen);
  return seen ? world.mut(e, Position) : world.mutUnseen(e, Position);
}

/**
 * `world.mut(e, PathFollow)`, or `world.mutUnseen` without `seen`, for a write that leaves walker `e`'s
 * node as it is, which the node-moves pass does not hear: of its leg counters alone, which no node reads,
 * or an advance of its follow index while it stands exactly on the stop it advances past, whose node it
 * reads under either leg.
 */
export function mutFollowKeepingNode(world: World, e: Entity, seen: boolean): PathFollowState {
  const moves = byWorld.get(world);
  if (moves !== undefined) return moves.mutFollowKeepingNode(e, seen);
  return seen ? world.mut(e, PathFollow) : world.mutUnseen(e, PathFollow);
}

/** A new feed of the entities whose node changed from now on, shared with every other
 *  subscriber of `world`. */
export function watchNodeMoves(world: World): NodeMoveFeed {
  let moves = byWorld.get(world);
  if (moves === undefined) {
    const created = new NodeMoves(world);
    world.registerCacheVerifier('nodeMoves', () => created.verify());
    byWorld.set(world, created);
    moves = created;
  }
  return moves.subscribe();
}
