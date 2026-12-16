import { ANIMAL_TRIBE_CATTLE } from '@open-northland/content/catalog/animal-tribes';
import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { VEHICLE_CART_NO_OX, VEHICLE_OXCART } from '@open-northland/content/catalog/ids/index';
import { JOB_CARRIER } from '@open-northland/content/catalog/jobs';
import { cellAnchorNode, components, type Entity, playerCommand, type Simulation } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import {
  spawnAnimalHerdDirect,
  spawnSettlerDirect,
  spawnVehicleDirect,
} from '@open-northland/world/game/sandbox/index';
import type { SceneDefinition } from '../types.js';

/**
 * An ox-less cart beside the player's small cattle herd: the cart waits for its draught animal, its goto
 * is refused with the "has no animal" note, then it recruits the nearest cow past the herd's breeding
 * pair, the cow walks over and is consumed, and the cart becomes an ox cart in place (docs/formats/VEHICLES.md
 * "Lifecycle"). The carrier standing by is refused off the bare cart and seated on the ox cart. The
 * browser view is the check that the sprite changes from the bare cart to the ox cart.
 */

const MAP_W = 22;
const MAP_H = 14;
const CART = { x: 9, y: 7 } as const;
const HERD_BIRTH = { x: 15, y: 7 } as const;
/** Two cows are the pair the recruit scan keeps; the two others are candidates. */
const HERD_SIZE = 4;
const BREEDING_PAIR = 2;
/** A carrier ordered onto the cart twice: refused while it is bare, seated once it is an ox cart. */
const CARRIER_AT = { x: 8, y: 9 } as const;
/** The goto and the first attach, ordered while the cart still waits: the goto is refused with
 *  `vehicleNoAnimal`, the attach because the bare type admits no trade. */
const GOTO_TICK = 2;
const GOTO_GOAL = { x: 12, y: 10 } as const;
/** The second attach, well past the measured harness: seed 17 consumes the cow by tick 130. */
const ATTACH_TICK = 400;
const RUN_TICKS = 600;
/** Claims positions no session transport hands out for those ticks. */
const ORDER_SEQUENCE = 1_000_000;

const { DraughtAnimal } = components;

function build(sim: Simulation): void {
  const cart = spawnVehicleDirect(sim, VEHICLE_CART_NO_OX, CART.x, CART.y);
  spawnedHerds.set(
    sim,
    spawnAnimalHerdDirect(sim, ANIMAL_TRIBE_CATTLE, HERD_BIRTH.x, HERD_BIRTH.y, {
      count: HERD_SIZE,
      owner: HUMAN_PLAYER,
    }),
  );
  const carrier = spawnSettlerDirect(sim, JOB_CARRIER, CARRIER_AT.x, CARRIER_AT.y, HUMAN_PLAYER);
  const goal = cellAnchorNode(GOTO_GOAL.x, GOTO_GOAL.y);
  const attach = playerCommand(HUMAN_PLAYER, { kind: 'attachToVehicle', entity: carrier, vehicle: cart });
  sim.enqueueAt(
    playerCommand(HUMAN_PLAYER, { kind: 'moveVehicle', vehicle: cart, x: goal.hx, y: goal.hy }),
    GOTO_TICK,
    ORDER_SEQUENCE,
  );
  sim.enqueueAt(attach, GOTO_TICK, ORDER_SEQUENCE + 1);
  sim.enqueueAt(attach, ATTACH_TICK, ORDER_SEQUENCE);
}

/** The herd each scene sim spawned, in ascending id. */
const spawnedHerds = new WeakMap<Simulation, readonly Entity[]>();

export const vehicleOxScene: SceneDefinition = {
  id: 'vehicle-ox',
  seed: 17,
  terrain: grassTerrain(MAP_W, MAP_H),
  build,
  runTicks: RUN_TICKS,
  initialZoom: 1.2,
  checks: [
    {
      label: 'the bare cart became a harnessed ox cart where it stood',
      predicate: (sim) => {
        const views = sim.vehiclesOf(HUMAN_PLAYER);
        const at = cellAnchorNode(CART.x, CART.y);
        return (
          views.length === 1 &&
          views.every(
            (v) =>
              v.vehicleType === VEHICLE_OXCART &&
              v.harnessed &&
              v.task === 'none' &&
              v.at?.hx === at.hx &&
              v.at?.hy === at.hy,
          ) &&
          !views.some((v) => v.vehicleType === VEHICLE_CART_NO_OX)
        );
      },
    },
    {
      label: 'one cow was consumed and the breeding pair, the two lowest ids, still graze',
      predicate: (sim) => {
        const herd = spawnedHerds.get(sim) ?? [];
        const survivors = herd.filter((e) => sim.world.isAlive(e));
        return (
          herd.length === HERD_SIZE &&
          survivors.length === HERD_SIZE - 1 &&
          herd.slice(0, BREEDING_PAIR).every((e) => survivors.includes(e)) &&
          survivors.every((e) => !sim.world.has(e, DraughtAnimal))
        );
      },
    },
    {
      label: 'the carrier, refused off the bare cart, is seated on the ox cart',
      predicate: (sim) =>
        sim.vehiclesOf(HUMAN_PLAYER).every((v) => v.passengers.length === 1 && v.commander !== null),
    },
  ],
};
