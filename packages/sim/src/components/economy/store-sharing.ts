import { defineComponent, type Entity, type World } from '../../ecs/world.js';
import { playerBit } from '../match.js';
import { ownerOf, ownersCompatible } from '../players/ownership.js';

/**
 * The allies a storehouse's owner opened it to: their people fetch from it and deliver into it as into
 * a storehouse of their own, while its stock stays the owner's. Our own rule, not the original's. Added
 * with the first ally and removed with the last.
 */
export const StoreSharing = defineComponent<{
  /** The owner who shared it: a store that changes hands keeps no ally. */
  by: number;
  /** Bitmask of the players it is open to, never empty and never holding `by`. */
  players: number;
}>('StoreSharing', 'economy');

/** Bitmask of the players `store` is open to besides its owner; zero for a store nobody shares. */
export function storeSharedWith(world: World, store: Entity): number {
  return world.tryGet(store, StoreSharing)?.players ?? 0;
}

/** Whether `player`'s people may use `store`: it is on their side, or its owner opened it to them. */
export function mayUseStore(world: World, player: number | undefined, store: Entity): boolean {
  if (ownersCompatible(player, ownerOf(world, store))) return true;
  return player !== undefined && (storeSharedWith(world, store) & playerBit(player)) !== 0;
}

/** {@link mayUseStore} as a per-candidate predicate, the `onSide` gate of a search for a store. It reads
 *  the candidate's owner and sharing alone, the two a candidate index splits its sides by. */
export function usableStoreFor(world: World, player: number | undefined): (store: Entity) => boolean {
  return (store) => mayUseStore(world, player, store);
}
