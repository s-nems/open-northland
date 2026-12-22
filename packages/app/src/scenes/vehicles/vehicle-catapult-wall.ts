import { grassTerrain } from '@open-northland/content/catalog/buildings';
import { VEHICLE_CATAPULT } from '@open-northland/content/catalog/ids/index';
import { hexDistanceBetween } from '@open-northland/data';
import { components, playerCommand, type Simulation, type VehicleView } from '@open-northland/sim';
import { ENEMY_PLAYER, HUMAN_PLAYER } from '@open-northland/world/game/rules';
import {
  CATAPULT_MAX_RANGE,
  CATAPULT_MIN_RANGE,
  placeBuiltSandboxBuilding,
} from '@open-northland/world/game/sandbox/index';
import { ownVehicles } from '../sandbox-queries.js';
import { openingCamera, standPalisade } from '../setting.js';
import type { SceneDefinition } from '../types.js';
import { type CatapultPost, crewedCatapult, ORDER_SEQUENCE } from './fleet.js';

/**
 * A catapult shells a spot over its own wall: two crewed catapults stand behind the player's palisade
 * in the default hold stance (the panel's "Ignorant"). The first is ordered to attack a position past
 * the wall and beyond its far reach; it drives up to the wall on its own side and fires over it. The
 * second waits: order "Attack position" on the enemy hut across the wall to watch it close in, or on a
 * spot just in front of the catapult itself to watch it back off before it fires.
 */

const MAP_W = 34;
const MAP_H = 18;

/** The half-cell column the palisade fills from the north edge to the south. */
const WALL_HX = 24;
/** Cell positions: each catapult with its commander two cells west. */
const BATTERY: readonly CatapultPost[] = [
  { catapult: { x: 5, y: 7 }, commander: { x: 3, y: 7 } },
  { catapult: { x: 5, y: 11 }, commander: { x: 3, y: 11 } },
];
/** The first catapult's ordered spot: past the wall and 30 nodes east, beyond the far reach. */
const ORDERED_SPOT = { hx: 41, hy: 14 } as const;
/** Across the wall and past the waiting catapult's far reach, so its hold scan leaves the hut alone
 *  until the owner orders the shelling. */
const ENEMY_HUT: readonly [string, number, number] = ['home_level_00', 20, 11];
/** After both commanders have walked to their doors and stepped in. */
const ATTACK_ORDER_TICK = 40;
const RUN_TICKS = 1500;
/** Over the wall, between the battery and the hut. */
const CAMERA_AT = { hx: 26, hy: 18 } as const;

const { Palisade } = components;

function build(sim: Simulation): void {
  for (let hy = 0; hy < 2 * MAP_H; hy++) standPalisade(sim, WALL_HX, hy);
  const [shelling] = BATTERY.map((post) => crewedCatapult(sim, post));
  placeBuiltSandboxBuilding(sim, ENEMY_HUT[0], ENEMY_HUT[1], ENEMY_HUT[2], ENEMY_PLAYER);
  if (shelling === undefined) throw new Error('vehicle-catapult-wall: no catapult');
  sim.enqueueAt(
    playerCommand(HUMAN_PLAYER, {
      kind: 'attackWithVehicle',
      vehicle: shelling,
      target: { kind: 'ground', ...ORDERED_SPOT },
    }),
    ATTACK_ORDER_TICK,
    ORDER_SEQUENCE,
  );
}

function shellingCatapult(sim: Simulation): VehicleView | undefined {
  return ownVehicles(sim, VEHICLE_CATAPULT)[0];
}

export const vehicleCatapultWallScene: SceneDefinition = {
  id: 'vehicle-catapult-wall',
  seed: 37,
  terrain: grassTerrain(MAP_W, MAP_H),
  build,
  missions: openingCamera(CAMERA_AT),
  runTicks: RUN_TICKS,
  initialZoom: 1,
  checks: [
    {
      label: 'the ordered catapult fires at the spot from its own side of the wall, still holding',
      predicate: (sim) => {
        const v = shellingCatapult(sim);
        if (v === undefined || v.at === null) return false;
        const reach = hexDistanceBetween(v.at.hx, v.at.hy, ORDERED_SPOT.hx, ORDERED_SPOT.hy);
        return (
          v.task === 'attacks' &&
          v.stance === 'hold' &&
          v.at.hx < WALL_HX &&
          reach >= CATAPULT_MIN_RANGE &&
          reach <= CATAPULT_MAX_RANGE
        );
      },
    },
    {
      label: 'the waiting catapult has nothing in its hold band',
      predicate: (sim) => ownVehicles(sim, VEHICLE_CATAPULT)[1]?.attackTarget === null,
    },
    {
      label: 'no stone came down on the own wall',
      predicate: (sim) => [...sim.world.query(Palisade)].length === 2 * MAP_H,
    },
  ],
};
