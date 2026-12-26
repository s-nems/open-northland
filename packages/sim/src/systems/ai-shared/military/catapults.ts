import { Vehicle, type VehicleStateView } from '../../../components/index.js';
import { contentIndex } from '../../../core/content-index.js';
import type { Entity, World } from '../../../ecs/world.js';
import type { SystemContext } from '../../context.js';
import { isSiegeVehicle } from '../../readviews/index.js';
import { neverFalls } from '../../vehicles/movement.js';
import { vehicleIndex } from '../../vehicles/registry.js';

/** The seat's siege vehicles standing on the map, ascending id. Read off the vehicle index, so the cost
 *  is the seat's vehicles. */
export function seatCatapults(world: World, ctx: SystemContext, player: number): Entity[] {
  const types = contentIndex(ctx.content).vehicles;
  return vehicleIndex(world)
    .ownedBy(player)
    .filter((e) => {
      const state = world.get(e, Vehicle);
      const type = types.get(state.vehicleType);
      return type !== undefined && isSiegeVehicle(type) && state.carrier === null;
    });
}

/** Whether a catapult is in a fight to leave it to: one that ends by itself ({@link neverFalls}). */
export function inFight(world: World, { attack }: Pick<VehicleStateView, 'attack'>): boolean {
  return attack !== null && !neverFalls(world, attack.target);
}
