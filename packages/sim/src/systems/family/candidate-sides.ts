import { MAX_PLAYERS, mayUseStore, ownerOf, playerBit, storeSharedWith } from '../../components/index.js';
import { insertSortedById, removeSortedById } from '../../core/sorted-id.js';
import type { Entity, World } from '../../ecs/world.js';

const byId = (e: Entity): number => e;

/**
 * An ascending-id candidate list kept split by side as members join and leave: each player's entities
 * merged with the neutral ones and the storehouses allies opened to it, so a scan skips every other
 * player's. The owner and the sharing mask are the ones the caller captured when the member joined; a
 * member whose owner or sharing changes leaves and joins again.
 */
export class SidedCandidates {
  private readonly members: Entity[] = [];
  private readonly neutral: Entity[] = [];
  private readonly byOwner = new Map<number, Entity[]>();

  /** Every member, ascending id: live, so read it within one query and never write it. */
  get all(): readonly Entity[] {
    return this.members;
  }

  /** The members `owner` may use ({@link mayUseStore}), ascending id; live like {@link all}. */
  of(owner: number | undefined): readonly Entity[] {
    if (owner === undefined) return this.members;
    return this.byOwner.get(owner) ?? this.neutral;
  }

  /** The players holding a side list of their own. */
  owners(): IterableIterator<number> {
    return this.byOwner.keys();
  }

  /** `sharedWith` is the bitmask of the other players an owned member is open to. */
  insert(e: Entity, owner: number | undefined, sharedWith = 0): void {
    insertSortedById(this.members, e, byId);
    if (owner === undefined) {
      insertSortedById(this.neutral, e, byId);
      for (const list of this.byOwner.values()) insertSortedById(list, e, byId);
      return;
    }
    insertSortedById(this.listOf(owner), e, byId);
    forEachPlayerIn(sharedWith, (player) => insertSortedById(this.listOf(player), e, byId));
  }

  remove(e: Entity, owner: number | undefined, sharedWith = 0): void {
    removeSortedById(this.members, e, byId);
    if (owner === undefined) {
      removeSortedById(this.neutral, e, byId);
      for (const list of this.byOwner.values()) removeSortedById(list, e, byId);
      return;
    }
    this.dropFrom(owner, e);
    forEachPlayerIn(sharedWith, (player) => this.dropFrom(player, e));
  }

  private listOf(player: number): Entity[] {
    let list = this.byOwner.get(player);
    if (list === undefined) {
      list = this.neutral.slice();
      this.byOwner.set(player, list);
    }
    return list;
  }

  private dropFrom(player: number, e: Entity): void {
    const list = this.byOwner.get(player);
    if (list !== undefined) removeSortedById(list, e, byId);
  }

  clear(): void {
    this.members.length = 0;
    this.neutral.length = 0;
    this.byOwner.clear();
  }
}

function forEachPlayerIn(mask: number, visit: (player: number) => void): void {
  for (let player = 0; mask !== 0 && player < MAX_PLAYERS; player++) {
    if ((mask & playerBit(player)) !== 0) visit(player);
  }
}

/** Whether every side `sides` holds lists exactly the `fresh` members its owner may use, for a cache
 *  verifier. */
export function sidesMatch(world: World, fresh: readonly Entity[], sides: SidedCandidates): boolean {
  const owners = new Set<number | undefined>([undefined]);
  for (const e of fresh) {
    owners.add(ownerOf(world, e));
    forEachPlayerIn(storeSharedWith(world, e), (player) => owners.add(player));
  }
  for (const owner of sides.owners()) owners.add(owner);
  for (const owner of owners) {
    const want = fresh.filter((e) => mayUseStore(world, owner, e));
    const held = sides.of(owner);
    if (want.length !== held.length || want.some((e, i) => e !== held[i])) return false;
  }
  return true;
}
