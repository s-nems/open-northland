import type { LoweredMapScript } from '@open-northland/data';
import { components, type Simulation, systems } from '@open-northland/sim';
import { playerTribe } from '../map/roster.js';

/** A new world takes every seat's placement authority from the same roster as the HUD; a save
 *  carries the declarations it was built with. A machine seat none of whose settlers are of its roster
 *  nation declares theirs first, the one the computer builds: what they discover opens only its houses.
 *  Approximation: how the original's computer player picks its nation there is unknown. */
export function setupPlacementTribes(
  sim: Simulation,
  players: LoweredMapScript['players'] = [],
  machineSeats: readonly number[] = [],
): void {
  const pending = new Set(
    sim.commands
      .pendingSnapshot()
      .flatMap((envelope) =>
        envelope.command.kind === 'setPlayerPlacementTribes' &&
        (envelope.origin === 'setup' || envelope.origin === 'admin')
          ? [envelope.command.player]
          : [],
      ),
  );
  for (let player = 0; player < components.MAX_PLAYERS; player++) {
    if (components.playerPlacementTribes(sim.world, player) !== null || pending.has(player)) continue;
    const roster = playerTribe({ players }, player);
    const settled = machineSeats.includes(player)
      ? systems.foreignPeopleNation(sim.world, sim.content, player, roster)
      : null;
    sim.enqueueSetup({
      kind: 'setPlayerPlacementTribes',
      player,
      tribes: settled === null ? [roster] : [settled, roster],
    });
  }
}
