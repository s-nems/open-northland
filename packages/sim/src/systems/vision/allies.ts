import { alliedPlayers, alliedVisionEnabled, hasMetContact, MAX_PLAYERS } from '../../components/index.js';
import type { World } from '../../ecs/world.js';

function sharesAlliedVision(world: World, a: number, b: number): boolean {
  return alliedPlayers(world, a, b) && hasMetContact(world, a, b) && hasMetContact(world, b, a);
}

/**
 * The vision groups the allied-vision rule asks for: none while it is off, else players joined only
 * where every pair in a group holds mutual `friend` stances and has mutually met on the map, so no
 * player ever sees through a hostile, neutral, or undiscovered ally's eyes. Players are placed in
 * ascending id, each into the first group it shares vision with throughout. Approximation: a player
 * allied to two groups that are not allied to each other shares with the lower one alone.
 */
export function alliedVisionGroups(world: World): number[][] {
  if (!alliedVisionEnabled(world)) return [];
  const groups: number[][] = [];
  for (let player = 0; player < MAX_PLAYERS; player++) {
    const group = groups.find((members) =>
      members.every((member) => sharesAlliedVision(world, member, player)),
    );
    if (group === undefined) groups.push([player]);
    else group.push(player);
  }
  return groups.filter((members) => members.length > 1);
}
