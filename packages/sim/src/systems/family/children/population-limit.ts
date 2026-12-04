import { isScriptedEconomySeat, MakingLove, ownerOf, populationLimit } from '../../../components/index.js';
import type { World } from '../../../ecs/world.js';
import { ownedSettlers } from '../../ai-shared/seat-roster.js';

/**
 * How many more children `player` may start under the match's population limit: the limit less every
 * person the seat owns (adults, children, soldiers, people aboard) and its births under way. Null while
 * nothing limits the seat: no limit is set, the settler is ownerless, or a map script runs the seat's
 * economy, whose raiders and monsters keep their own numbers. A person a script or mission spawns counts
 * but is never refused. The limit is a project rule a host picks, not the original's.
 */
export function childrenRoom(world: World, player: number | undefined): number | null {
  const limit = populationLimit(world);
  if (limit === null || player === undefined || isScriptedEconomySeat(world, player)) return null;
  return limit - ownedSettlers(world, player).length - birthsUnderWay(world, player);
}

/** Whether the population limit refuses `player` a new child. */
export function populationFull(world: World, player: number | undefined): boolean {
  const room = childrenRoom(world, player);
  return room !== null && room <= 0;
}

/** The seat's couples already making love: each ends in a child the limit lets through. */
function birthsUnderWay(world: World, player: number): number {
  let underWay = 0;
  for (const home of world.query(MakingLove)) {
    if (ownerOf(world, world.get(home, MakingLove).wife) === player) underWay += 1;
  }
  return underWay;
}
