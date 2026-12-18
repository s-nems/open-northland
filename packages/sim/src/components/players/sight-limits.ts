import { insertSortedById } from '../../core/sorted-id.js';
import type { World } from '../../ecs/world.js';
import { defineWorldSingleton } from '../../ecs/world-singleton.js';
import { isValidPlayer } from './ownership.js';

/** The most map points every eye of `player` sees. */
export interface SightLimit {
  readonly player: number;
  readonly range: number;
}

const sightLimits = defineWorldSingleton<{ limits: SightLimit[] }>(
  'SightLimits',
  'fog',
  () => ({ limits: [] }),
  { simOnly: true },
);

/** The seats a map script limited the sight of (`LimitSight`), ascending by player. */
export const SightLimits = sightLimits.component;

/** The limited seats, ascending by player; empty while no script limits any. */
export function sightLimitsOf(world: World): readonly SightLimit[] {
  return sightLimits.read(world).limits;
}

/** The most map points `player`'s eyes see, or null while no script limits them. */
export function sightLimitOf(world: World, player: number): number | null {
  return sightLimitsOf(world).find((limit) => limit.player === player)?.range ?? null;
}

/** Limit `player`'s eyes to `range` map points, or give them their own sight back with null. An invalid
 *  slot is skipped; an unchanged seat takes no write, so a rule repeating the line dirties nothing. */
export function setSightLimit(world: World, player: number, range: number | null): void {
  if (!isValidPlayer(player)) return;
  if (sightLimitOf(world, player) === range) return;
  sightLimits.write(world, (state) => {
    state.limits = state.limits.filter((limit) => limit.player !== player);
    if (range !== null) insertSortedById(state.limits, { player, range }, (limit) => limit.player);
  });
}
