import { VEHICLE_SHIP_SMALL } from '@open-northland/content/catalog/ids/index';
import { cellAnchorNode, components, playerCommand, type Simulation } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { spawnVehicleDirect } from '@open-northland/world/game/sandbox/index';
import { smallShipMooredAt } from '../sandbox-queries.js';
import { groundWithWater } from '../setting.js';
import type { SceneDefinition } from '../types.js';
import { ORDER_SEQUENCE, seatCommander } from './fleet.js';

/**
 * A crewed ship at the north end of a long channel is ordered to dock at the west shore at its south
 * end, twice the original's 60-node vehicle walk range away, round an island that blocks the straight
 * way. A vehicle goto has no walk range here (docs/formats/VEHICLES.md "Movement"), so the ship sails
 * the whole way and moors. The browser view is the check that the long sail reads as one voyage, and
 * that the dock pick lights the far shores before the order.
 */

const MAP_W = 16;
const MAP_H = 70;
/** Columns west of here are the shore strip; the rest is the channel. */
const SHORE_X = 3;
/** The island in mid-channel, leaving the ship only the wider east passage. */
const ISLAND = { fromX: 5, toX: 12, fromY: 30, toY: 39 } as const;
const SHIP_AT = { x: 8, y: 3 } as const;
/** The shore point the ship docks at: the shore strip at the channel's south end. */
const LANDING = { x: SHORE_X - 1, y: 64 } as const;
/** The order follows the crew's spawn aboard; the sail of about 130 node rows at six ticks each, plus
 *  the swing round the island, ends by tick 1000 on this seed. */
const DOCK_ORDER_TICK = 4;
const RUN_TICKS = 1100;

const { WALK_DIRECTION } = components;

/** The channel round the island. */
function isWater(x: number, y: number): boolean {
  const island = x >= ISLAND.fromX && x < ISLAND.toX && y >= ISLAND.fromY && y < ISLAND.toY;
  return x >= SHORE_X && !island;
}

function build(sim: Simulation): void {
  const vehicle = spawnVehicleDirect(sim, VEHICLE_SHIP_SMALL, SHIP_AT.x, SHIP_AT.y, {
    facing: WALK_DIRECTION.S,
  });
  seatCommander(sim, SHIP_AT);
  const landing = cellAnchorNode(LANDING.x, LANDING.y);
  sim.enqueueAt(
    playerCommand(HUMAN_PLAYER, { kind: 'dockVehicle', vehicle, x: landing.hx, y: landing.hy }),
    DOCK_ORDER_TICK,
    ORDER_SEQUENCE,
  );
}

export const vehicleShipVoyageScene: SceneDefinition = {
  id: 'vehicle-ship-voyage',
  seed: 29,
  terrain: groundWithWater(MAP_W, MAP_H, isWater),
  build,
  runTicks: RUN_TICKS,
  initialZoom: 0.6,
  checks: [
    {
      label: 'the ship sailed the length of the channel and lies moored at the far shore point',
      predicate: (sim) => smallShipMooredAt(sim, LANDING),
    },
  ],
};
