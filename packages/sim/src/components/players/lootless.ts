import type { World } from '../../ecs/world.js';
import { defineWorldSingleton } from '../../ecs/world-singleton.js';
import { playerBit } from '../match.js';
import { isValidPlayer } from './ownership.js';

const lootlessSeats = defineWorldSingleton<{
  /** One bit per player slot. */
  players: number;
}>('LootlessSeats', 'players', () => ({ players: 0 }));

/** The seats a map script made lootless (`SetPlayerLootless`): a fallen human of one drops nothing of
 *  what he wore or carried. */
export const LootlessSeats = lootlessSeats.component;

export function seatLootless(world: World, player: number): boolean {
  return isValidPlayer(player) && (lootlessSeats.read(world).players & playerBit(player)) !== 0;
}

/** An invalid slot is skipped; an unchanged seat takes no write, so a rule repeating the line never
 *  dirties the snapshot. */
export function setSeatLootless(world: World, player: number, lootless: boolean): void {
  if (!isValidPlayer(player) || seatLootless(world, player) === lootless) return;
  lootlessSeats.write(world, (state) => {
    state.players = lootless ? state.players | playerBit(player) : state.players & ~playerBit(player);
  });
}
