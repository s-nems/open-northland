import { components, type Entity, nodeOfPosition, playerCommand, type Simulation } from '@open-northland/sim';
import { spawnSettlerAtNode } from '@open-northland/world/game/sandbox/place/settlers';
import { describe, expect, it } from 'vitest';
import { hasRealIr } from '../helpers.js';
import { realMapWorld } from '../real-map-world.js';

/**
 * "Wojna o Bizancjum" authors its Byzantine offers on a `byzantine market`, a bakery in the pack's house
 * rules with no shelf for coin or any offer good: the map's agreement, not the house, pays the trader.
 */

const MAP_ID = 'asgard-campaign_01_07';
const PLAYER = 0;
const BYZANTINES = 1;
const VIKING_TRIBE = 1;
const MARKET_MISSION_ID = 1;
/** The map's first agreement: one honey for one coin at the market. */
const HONEY_FOR_COIN = 0;
const HONEY_AT_HOME = 4;
const RUN_CHUNK_TICKS = 500;
const RUN_LIMIT_TICKS = 12_000;
/** How far around a house's anchor, in half-cell nodes, to look for open ground to stand the trader on. */
const STAND_SEARCH = 12;

function typeIdOf(rows: readonly { readonly id: string; readonly typeId: number }[], id: string): number {
  const row = rows.find((entry) => entry.id === id);
  if (row === undefined) throw new Error(`no content row ${id}`);
  return row.typeId;
}

function nodeOf(sim: Simulation, e: Entity): { hx: number; hy: number } {
  const { x, y } = sim.world.get(e, components.Position);
  return nodeOfPosition(x, y);
}

function houseWithMissionId(sim: Simulation, id: number): Entity {
  for (const e of sim.world.query(components.MissionObjectId, components.Building)) {
    if (sim.world.get(e, components.MissionObjectId).id === id) return e;
  }
  throw new Error(`no house with mission id ${id}`);
}

/** The Byzantines' storehouse nearest the market, handed to the player as the trader's home. */
function nearestStorehouse(sim: Simulation, market: Entity, storehouse: number): Entity {
  const at = nodeOf(sim, market);
  let best: Entity | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const e of sim.world.query(components.Building, components.Position)) {
    if (sim.world.get(e, components.Building).buildingType !== storehouse) continue;
    if (components.ownerOf(sim.world, e) !== BYZANTINES) continue;
    const p = nodeOf(sim, e);
    const distance = Math.abs(p.hx - at.hx) + Math.abs(p.hy - at.hy);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = e;
    }
  }
  if (best === undefined) throw new Error('no Byzantine storehouse on the map');
  return best;
}

function openNodeNear(sim: Simulation, house: Entity): { hx: number; hy: number } {
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('the map world has no terrain');
  const anchor = nodeOf(sim, house);
  for (let dy = STAND_SEARCH; dy >= -STAND_SEARCH; dy--) {
    for (let dx = -STAND_SEARCH; dx <= STAND_SEARCH; dx++) {
      const hx = anchor.hx + dx;
      const hy = anchor.hy + dy;
      if (terrain.inBounds(hx, hy) && terrain.isWalkable(terrain.nodeAt(hx, hy))) return { hx, hy };
    }
  }
  throw new Error('no open ground by the home storehouse');
}

describe.runIf(hasRealIr())('trade at a Byzantine market', () => {
  it('pays coin for honey at a house with no shelf for either', async () => {
    const { sim, content } = await realMapWorld({
      mapId: MAP_ID,
      machineSeats: [1, 2, 3, 4],
      humanSeats: [PLAYER],
      missions: false,
    });
    const honey = typeIdOf(content.goods, 'honey');
    const coin = typeIdOf(content.goods, 'coin');
    const market = houseWithMissionId(sim, MARKET_MISSION_ID);
    const home = nearestStorehouse(sim, market, typeIdOf(content.buildings, 'stock_00'));
    sim.world.mut(home, components.Owner).player = PLAYER;
    components.setStockAmount(sim.world, home, honey, HONEY_AT_HOME);
    const trader = spawnSettlerAtNode(
      sim,
      typeIdOf(content.jobs, 'trader'),
      openNodeNear(sim, home),
      PLAYER,
      VIKING_TRIBE,
    );
    // The ally's market is a pick the route takes, and the agreement it offers is the map's first.
    expect(sim.canAttachTradeHouse(trader, market)).toBe(true);
    expect(sim.tradeOffersAt(market)).toContainEqual({
      source: 'map',
      id: HONEY_FOR_COIN,
      house: market,
      owner: BYZANTINES,
      giveGood: honey,
      giveAmount: 1,
      takeGood: coin,
      takeAmount: 1,
      remaining: null,
    });
    sim.enqueue(playerCommand(PLAYER, { kind: 'attachTradeHouse', entity: trader, house: home }));
    sim.enqueue(playerCommand(PLAYER, { kind: 'attachTradeHouse', entity: trader, house: market }));
    sim.enqueue(
      playerCommand(PLAYER, {
        kind: 'setTradeOffer',
        entity: trader,
        offer: { source: 'map', id: HONEY_FOR_COIN },
      }),
    );

    const traded = (): number => components.goodsTradedWith(sim.world, PLAYER, BYZANTINES);
    while (traded() < 2 && sim.tick < RUN_LIMIT_TICKS) sim.run(RUN_CHUNK_TICKS);

    expect(traded()).toBeGreaterThanOrEqual(2);
    // Every coin the market paid is home or in the trader's hands on the way there.
    const carried = sim.world.tryGet(trader, components.Carrying);
    const coinInHand = carried?.goodType === coin ? carried.amount : 0;
    expect((sim.world.get(home, components.Stockpile).amounts.get(coin) ?? 0) + coinInHand).toBe(traded());
  });
});
