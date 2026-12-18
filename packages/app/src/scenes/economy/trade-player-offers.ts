import { grassTerrain } from '@open-northland/content/catalog/buildings';
import {
  BUILDING_WAREHOUSE_00,
  GOOD_COIN,
  GOOD_IRON,
  VEHICLE_HANDCART,
} from '@open-northland/content/catalog/ids/index';
import { JOB_TRADER } from '@open-northland/content/catalog/jobs';
import {
  components,
  type Entity,
  type MissionScript,
  playerCommand,
  type Simulation,
  SUCCESSFUL_IF,
  systems,
} from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import {
  placeBuiltSandboxBuilding,
  spawnSettlerDirect,
  spawnVehicleDirect,
} from '@open-northland/world/game/sandbox/index';
import type { SceneDefinition } from '../types.js';

/**
 * A player's posted trade offer: a friendly nation's warehouse gives four iron for one coin, twice.
 * The player's trader takes up a handcart and pulls it between the home warehouse and that house; the
 * offer counts down and disappears after the second exchange, while the goods brought home count
 * toward the script's `NumberOfGoodsTraded` goal. Select the friendly warehouse to see the offer and
 * its remaining count in its offers section; open the diplomacy window to see it beside the house.
 */

const MAP_W = 24;
const MAP_H = 12;
const TRADER_NATION = 1;
const HOME_AT = { x: 5, y: 5 } as const;
const POST_AT = { x: 17, y: 5 } as const;
const TRADER_AT = { x: 6, y: 8 } as const;
const CART_AT = { x: 7, y: 8 } as const;
const COIN_STOCKED = 6;
const IRON_STOCKED = 8;
const IRON_PER_BATCH = 4;
const COIN_PER_BATCH = 1;
const BATCHES = 2;
const IRON_TRADED_GOAL = IRON_PER_BATCH * BATCHES;
const RUN_TICKS = 120 * systems.MISSION_EVALUATION_TICKS;

const { Building, goodsTradedWith, playerTradeOffers, setStockAmount, Stockpile } = components;

const missions: MissionScript = {
  missions: [
    {
      successfullIf: SUCCESSFUL_IF.all,
      active: true,
      visible: true,
      goals: [
        {
          opcode: 'NumberOfGoodsTraded',
          player: HUMAN_PLAYER,
          otherPlayer: TRADER_NATION,
          amount: IRON_TRADED_GOAL,
        },
      ],
      results: [],
    },
  ],
};

function build(sim: Simulation): void {
  const home = placeBuiltSandboxBuilding(sim, BUILDING_WAREHOUSE_00, HOME_AT.x, HOME_AT.y, HUMAN_PLAYER);
  setStockAmount(sim.world, home, GOOD_COIN, COIN_STOCKED);
  const post = placeBuiltSandboxBuilding(sim, BUILDING_WAREHOUSE_00, POST_AT.x, POST_AT.y, TRADER_NATION);
  setStockAmount(sim.world, post, GOOD_IRON, IRON_STOCKED);
  const trader = spawnSettlerDirect(sim, JOB_TRADER, TRADER_AT.x, TRADER_AT.y, HUMAN_PLAYER);
  const cart = spawnVehicleDirect(sim, VEHICLE_HANDCART, CART_AT.x, CART_AT.y);

  sim.enqueueSetup({ kind: 'setDiplomacy', from: HUMAN_PLAYER, to: TRADER_NATION, state: 'friend' });
  sim.enqueueSetup({ kind: 'setDiplomacy', from: TRADER_NATION, to: HUMAN_PLAYER, state: 'friend' });
  sim.enqueueSetup({
    kind: 'postTradeOffer',
    house: post,
    giveGood: GOOD_IRON,
    giveAmount: IRON_PER_BATCH,
    takeGood: GOOD_COIN,
    takeAmount: COIN_PER_BATCH,
    count: BATCHES,
  });
  sim.enqueue(playerCommand(HUMAN_PLAYER, { kind: 'attachToVehicle', entity: trader, vehicle: cart }));
  sim.enqueue(playerCommand(HUMAN_PLAYER, { kind: 'attachTradeHouse', entity: trader, house: home }));
  sim.enqueue(playerCommand(HUMAN_PLAYER, { kind: 'attachTradeHouse', entity: trader, house: post }));
  sim.enqueue(
    playerCommand(HUMAN_PLAYER, {
      kind: 'setTradeOffer',
      entity: trader,
      offer: { source: 'player', id: 1 },
    }),
  );
}

function warehouseOf(sim: Simulation, player: number): Entity | undefined {
  for (const e of sim.world.query(Building, Stockpile)) {
    if (components.ownerOf(sim.world, e) === player) return e;
  }
  return undefined;
}

export function stockOf(sim: Simulation, player: number, good: number): number {
  const house = warehouseOf(sim, player);
  return house === undefined ? 0 : (sim.world.get(house, Stockpile).amounts.get(good) ?? 0);
}

export function sceneTrader(sim: Simulation): Entity | undefined {
  for (const e of sim.world.query(components.Settler)) {
    if (systems.playedJobOf(sim.world, sim.content, e) === JOB_TRADER) return e;
  }
  return undefined;
}

export const tradePlayerOffersScene: SceneDefinition = {
  id: 'trade-player-offers',
  seed: 49,
  terrain: grassTerrain(MAP_W, MAP_H),
  build,
  missions,
  runTicks: RUN_TICKS,
  initialZoom: 0.8,
  checks: [
    {
      label: 'the trader pulls the handcart on the player offer at the friendly warehouse',
      predicate: (sim) => {
        const trader = sceneTrader(sim);
        const view = trader === undefined ? undefined : sim.traderView(trader);
        return (
          view?.offer?.source === 'player' &&
          view.stops.length === 2 &&
          view.cart?.vehicleType === VEHICLE_HANDCART
        );
      },
    },
    {
      label: 'two exchanges traded eight iron for two coins and consumed the offer',
      predicate: (sim) =>
        stockOf(sim, HUMAN_PLAYER, GOOD_IRON) === IRON_TRADED_GOAL &&
        stockOf(sim, TRADER_NATION, GOOD_COIN) === BATCHES * COIN_PER_BATCH &&
        stockOf(sim, TRADER_NATION, GOOD_IRON) === IRON_STOCKED - IRON_TRADED_GOAL &&
        goodsTradedWith(sim.world, HUMAN_PLAYER, TRADER_NATION) === IRON_TRADED_GOAL &&
        playerTradeOffers(sim.world).length === 0,
    },
    {
      label: 'the traded goods fired the NumberOfGoodsTraded goal',
      predicate: (sim) => sim.missionStatus()[0]?.done === true,
    },
  ],
};
