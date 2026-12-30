import { AttackOrder } from '../../components/index.js';
import { FeedHeldTables } from '../../ecs/feed-held-cells.js';
import type { ChangeFeed, Entity, World } from '../../ecs/world.js';
import type { NodeId } from '../../nav/terrain/index.js';

/** Multiple orders can name a stand. A breaker ignores only its own claim. */
class BreachStands {
  private readonly byBreaker = new Map<Entity, NodeId>();
  private readonly counts = new Map<NodeId, number>();

  constructor(
    private readonly world: World,
    readonly feed: ChangeFeed,
  ) {
    this.rebuild();
  }

  catchUp(): void {
    if (this.feed.pending && this.feed.drain(this.refresh)) this.rebuild();
  }

  taken(node: NodeId, breaker: Entity): boolean {
    return (this.counts.get(node) ?? 0) > (this.byBreaker.get(breaker) === node ? 1 : 0);
  }

  private readonly refresh = (e: Entity): void => {
    const next = this.world.isAlive(e)
      ? (this.world.tryGet(e, AttackOrder)?.breach?.stand ?? undefined)
      : undefined;
    const old = this.byBreaker.get(e);
    if (old === next) return;
    if (old !== undefined) {
      const remaining = (this.counts.get(old) ?? 0) - 1;
      if (remaining > 0) this.counts.set(old, remaining);
      else this.counts.delete(old);
      this.byBreaker.delete(e);
    }
    if (next !== undefined) {
      this.byBreaker.set(e, next);
      this.counts.set(next, (this.counts.get(next) ?? 0) + 1);
    }
  };

  private rebuild(): void {
    this.byBreaker.clear();
    this.counts.clear();
    for (const e of this.world.query(AttackOrder)) this.refresh(e);
  }

  verify(): string[] {
    this.catchUp();
    const counts = new Map<NodeId, number>();
    let orders = 0;
    for (const e of this.world.query(AttackOrder)) {
      const node = this.world.get(e, AttackOrder).breach?.stand;
      if (node == null) continue;
      if (this.byBreaker.get(e) !== node) return [`missing breach stand for ${e}`];
      orders++;
      counts.set(node, (counts.get(node) ?? 0) + 1);
    }
    if (orders !== this.byBreaker.size || counts.size !== this.counts.size) return ['stale breach stands'];
    for (const [node, count] of counts)
      if (this.counts.get(node) !== count) return [`wrong breach count at ${node}`];
    return [];
  }
}

const stands = new FeedHeldTables(
  'breachStands',
  [AttackOrder],
  (world, _key, feed) => new BreachStands(world, feed),
);

export function breachStandsOf(world: World): BreachStands {
  const held = stands.of(world, undefined);
  held.catchUp();
  return held;
}
