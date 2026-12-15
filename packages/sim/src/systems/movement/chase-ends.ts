import { Engagement, MoveGoal, Owner, PathFollow, PathRoute } from '../../components/index.js';
import type { ChangeFeed, Entity, World } from '../../ecs/world.js';
import type { NodeId } from '../../nav/terrain/index.js';
import { playerSlotBit } from './collision/index.js';

/**
 * The goals engaged walkers walk a route to, by node: the nodes chasers hold from their own side. Kept from a
 * change feed over what decides a hold, so a drain reads the walkers whose hold moved since its last read
 * rather than every engaged one. As of the last {@link catchUp}.
 */
export class ChaseEnds {
  private readonly feed: ChangeFeed;
  /** Each holder's node and its player's slot bit. */
  private readonly heldAt = new Map<Entity, NodeId>();
  private readonly bitOf = new Map<Entity, number>();
  /** The holders of each held node, in no order: a hold reads them as a set. */
  private readonly byNode = new Map<NodeId, Entity[]>();
  private readonly refreshEntity = (e: Entity): void => this.refresh(e);

  constructor(private readonly world: World) {
    this.feed = world.watchChanges(
      [Engagement, MoveGoal, PathFollow, PathRoute, Owner],
      [MoveGoal, PathRoute, Owner],
    );
    this.rebuild();
  }

  catchUp(): void {
    if (this.feed.pending && this.feed.drain(this.refreshEntity)) this.rebuild();
  }

  /** The walkers holding `node`, undefined for none. */
  holdersOf(node: NodeId): readonly Entity[] | undefined {
    return this.byNode.get(node);
  }

  /** The slot bit of a holder's player. */
  bitOfHolder(e: Entity): number {
    return this.bitOf.get(e) ?? 0;
  }

  verify(): string[] {
    const fresh = new Map<Entity, NodeId>();
    for (const e of this.world.canonicalQuery(Engagement, MoveGoal)) {
      const node = heldNode(this.world, e);
      if (node !== undefined) fresh.set(e, node);
    }
    const pending = (e: Entity): boolean => this.feed.has(e);
    for (const [e, node] of fresh) {
      const held = this.heldAt.get(e) === node && this.bitOf.get(e) === ownerBit(this.world, e);
      if (!held && !pending(e)) return [`chase ends miss walker ${e}`];
    }
    for (const e of this.heldAt.keys()) {
      if (!fresh.has(e) && !pending(e)) return [`chase ends hold stale walker ${e}`];
    }
    return [];
  }

  private refresh(e: Entity): void {
    const node = heldNode(this.world, e);
    const was = this.heldAt.get(e);
    if (was === node) {
      if (node !== undefined) this.bitOf.set(e, ownerBit(this.world, e));
      return;
    }
    if (was !== undefined) this.release(e, was);
    if (node !== undefined) this.hold(e, node);
  }

  private hold(e: Entity, node: NodeId): void {
    this.heldAt.set(e, node);
    this.bitOf.set(e, ownerBit(this.world, e));
    const holders = this.byNode.get(node);
    if (holders === undefined) this.byNode.set(node, [e]);
    else holders.push(e);
  }

  private release(e: Entity, node: NodeId): void {
    this.heldAt.delete(e);
    this.bitOf.delete(e);
    const holders = this.byNode.get(node);
    if (holders === undefined) return;
    const at = holders.indexOf(e);
    if (at >= 0) holders.splice(at, 1);
    if (holders.length === 0) this.byNode.delete(node);
  }

  private rebuild(): void {
    this.heldAt.clear();
    this.bitOf.clear();
    this.byNode.clear();
    for (const e of this.world.canonicalQuery(Engagement, MoveGoal)) {
      const node = heldNode(this.world, e);
      if (node !== undefined) this.hold(e, node);
    }
  }
}

/** The goal an owned engaged walker walks a route that ends on, else undefined. */
function heldNode(world: World, e: Entity): NodeId | undefined {
  if (!world.isAlive(e) || !world.has(e, Engagement) || !world.has(e, PathFollow)) return undefined;
  const goal = world.tryGet(e, MoveGoal)?.cell;
  if (goal === undefined || world.get(e, PathRoute).waypoints.at(-1)?.node !== goal) return undefined;
  return world.has(e, Owner) ? goal : undefined;
}

function ownerBit(world: World, e: Entity): number {
  return playerSlotBit(world.get(e, Owner).player);
}

const endsByWorld = new WeakMap<World, ChaseEnds>();

/** `world`'s chase ends, caught up. */
export function chaseEndsOf(world: World): ChaseEnds {
  let ends = endsByWorld.get(world);
  if (ends === undefined) {
    const created = new ChaseEnds(world);
    world.registerCacheVerifier('chaseEnds', () => created.verify());
    endsByWorld.set(world, created);
    ends = created;
  } else {
    ends.catchUp();
  }
  return ends;
}
