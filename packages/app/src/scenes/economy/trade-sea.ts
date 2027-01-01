import {
  BUILDING_WAREHOUSE_00,
  VEHICLE_HANDCART,
  VEHICLE_SHIP_SMALL,
} from '@open-northland/content/catalog/ids/index';
import { JOB_CARRIER, JOB_TRADER } from '@open-northland/content/catalog/jobs';
import {
  type CellTerrainMap,
  components,
  type Entity,
  playerCommand,
  type Simulation,
  TICKS_PER_SECOND,
} from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import {
  placeBuiltSandboxBuilding,
  spawnSettlerDirect,
  spawnVehicleDirect,
} from '@open-northland/world/game/sandbox/index';
import { goodBySlug, ownVehicles } from '../sandbox-queries.js';
import { groundWithWater } from '../setting.js';
import type { SceneDefinition } from '../types.js';
import { sceneTrader } from './trade.js';

/**
 * A trader's route across the sea. Two islands with a strait between them, an own warehouse on each,
 * wood in the western one and the eastern one marked to import it. The trader ferries the wood to the
 * small ship pinned to its route in several trips of its handcart, sails with the cart aboard and
 * ferries the load ashore. The browser view is the check that the ferry, the voyage and the cart's ride
 * read as one route, and that the selected trader's Trade section shows the ship.
 */

const MAP_W = 26;
const MAP_H = 14;
/** The strait's cells; the west island ends west of it, the east island starts east of it. */
const STRAIT = { fromX: 10, toX: 17 } as const;
export const WEST_HOUSE_AT = { x: 6, y: 7 } as const;
export const EAST_HOUSE_AT = { x: 20, y: 7 } as const;
const TRADER_AT = { x: 7, y: 11 } as const;
/** The handcart the trader pulls, a cell beside the trader. */
const CART_AT = { x: 8, y: 11 } as const;
/** Where the first carrier assigned to the ship stands, the rest in a row east of it. */
const CARRIERS_AT = { x: 4, y: 11 } as const;
/** One cell off the west shore, within a ship's door distance of the land. */
export const WEST_SHIP_X = STRAIT.fromX + 1;
const SHIP_AT = { x: WEST_SHIP_X, y: 7 } as const;
/** Two cart loads, within the small ship's fifty. */
const TRADE_SEA_WOOD = 30;
export const TRADE_SEA_ZOOM = 0.8;
const TRADE_SEA_EAST_SLOT = 1;

/** Headroom over the run: seed 45 lands the last unit near tick 5580, which a sim change moves. */
const RUN_TICKS = TICKS_PER_SECOND * 520;

const { setStockAmount, Stockpile, WALK_DIRECTION } = components;

export function tradeSeaTerrain(): CellTerrainMap {
  return groundWithWater(MAP_W, MAP_H, (x) => x >= STRAIT.fromX && x < STRAIT.toX);
}

/** The trader with its cart on the west island and a `shipType` moored off the shore, the cart taken up. */
export function spawnTradeSeaCrew(sim: Simulation, shipType: number): { trader: Entity; ship: Entity } {
  const trader = spawnSettlerDirect(sim, JOB_TRADER, TRADER_AT.x, TRADER_AT.y, HUMAN_PLAYER);
  const cart = spawnVehicleDirect(sim, VEHICLE_HANDCART, CART_AT.x, CART_AT.y);
  const ship = spawnVehicleDirect(sim, shipType, SHIP_AT.x, SHIP_AT.y, { facing: WALK_DIRECTION.W });
  sim.enqueue(playerCommand(HUMAN_PLAYER, { kind: 'attachToVehicle', entity: trader, vehicle: cart }));
  return { trader, ship };
}

/** `count` carriers assigned to `ship`, once it is pinned, to help its trader by hand. */
export function spawnShipHelpers(sim: Simulation, ship: Entity, count: number): void {
  for (let slot = 0; slot < count; slot++) {
    const carrier = spawnSettlerDirect(sim, JOB_CARRIER, CARRIERS_AT.x + slot, CARRIERS_AT.y, HUMAN_PLAYER);
    sim.enqueue(playerCommand(HUMAN_PLAYER, { kind: 'attachToVehicle', entity: carrier, vehicle: ship }));
  }
}

/** The shared world: `pinned` pins the ship to the route from the first tick. */
export function buildTradeSea(sim: Simulation, pinned: boolean): void {
  const west = placeBuiltSandboxBuilding(
    sim,
    BUILDING_WAREHOUSE_00,
    WEST_HOUSE_AT.x,
    WEST_HOUSE_AT.y,
    HUMAN_PLAYER,
  );
  const east = placeBuiltSandboxBuilding(
    sim,
    BUILDING_WAREHOUSE_00,
    EAST_HOUSE_AT.x,
    EAST_HOUSE_AT.y,
    HUMAN_PLAYER,
  );
  const wood = goodBySlug(sim, 'wood');
  setStockAmount(sim.world, west, wood, TRADE_SEA_WOOD);
  const { trader, ship } = spawnTradeSeaCrew(sim, VEHICLE_SHIP_SMALL);
  sim.enqueue(playerCommand(HUMAN_PLAYER, { kind: 'attachTradeHouse', entity: trader, house: west }));
  sim.enqueue(playerCommand(HUMAN_PLAYER, { kind: 'attachTradeHouse', entity: trader, house: east }));
  sim.enqueue(
    playerCommand(HUMAN_PLAYER, {
      kind: 'setTradeImport',
      entity: trader,
      house: east,
      good: wood,
      on: true,
    }),
  );
  if (pinned) sim.enqueue(playerCommand(HUMAN_PLAYER, { kind: 'setTradeShip', entity: trader, ship }));
}

/** One handcart load in units; content without a handcart fails the checks that compare against it. */
export function handcartHold(sim: Simulation): number {
  return (
    sim.content.vehicles.find((v) => v.typeId === VEHICLE_HANDCART)?.stockSlots ?? Number.POSITIVE_INFINITY
  );
}

/** The small ship the scene spawned. */
export function tradeSeaShip(sim: Simulation): Entity | undefined {
  return ownVehicles(sim, VEHICLE_SHIP_SMALL)[0]?.entity;
}

/** The wood in the route's stop at `slot`. */
function tradeSeaWoodAt(sim: Simulation, slot: number): number {
  const trader = sceneTrader(sim);
  const stop = trader === undefined ? undefined : sim.traderView(trader)?.stops[slot];
  if (stop === undefined) return 0;
  return sim.world.get(stop.house, Stockpile).amounts.get(goodBySlug(sim, 'wood')) ?? 0;
}

export const tradeSeaScene: SceneDefinition = {
  id: 'trade-sea',
  seed: 45,
  terrain: tradeSeaTerrain(),
  build: (sim) => buildTradeSea(sim, true),
  runTicks: RUN_TICKS,
  initialZoom: TRADE_SEA_ZOOM,
  checks: [
    {
      label: 'the wood crossed the sea: more reached the far warehouse than the cart holds in one load',
      predicate: (sim) => tradeSeaWoodAt(sim, TRADE_SEA_EAST_SLOT) > handcartHold(sim),
    },
    {
      label: 'the trader kept the ship and the cart it set out with',
      predicate: (sim) => {
        const trader = sceneTrader(sim);
        const view = trader === undefined ? undefined : sim.traderView(trader);
        return view?.ship?.vehicleType === VEHICLE_SHIP_SMALL && view.cart?.vehicleType === VEHICLE_HANDCART;
      },
    },
  ],
};
