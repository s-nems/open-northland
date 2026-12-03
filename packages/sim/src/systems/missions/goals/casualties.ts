import { playerTally } from '../../../components/index.js';
import type { World } from '../../../ecs/world.js';

export function humansDiedHolds(world: World, player: number, amount: number): boolean {
  return playerTally(world, player).humansDied >= amount;
}

export function soldiersDiedHolds(world: World, player: number, amount: number): boolean {
  return playerTally(world, player).soldiersDied >= amount;
}

export function humansKilledHolds(world: World, player: number, amount: number): boolean {
  return playerTally(world, player).humansKilled >= amount;
}
