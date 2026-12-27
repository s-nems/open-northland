import { GOOD_COIN, GOOD_IRON } from '@open-northland/content/catalog/ids/index';
import { components, playerCommand } from '@open-northland/sim';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { expect, it } from 'vitest';
import {
  sceneTrader,
  stockOf,
  tradePlayerOffersScene,
} from '../../../src/scenes/economy/trade-player-offers.js';
import { createSceneSim } from '../../../src/scenes/runtime.js';
import { sceneAcceptance } from '../scene-case.js';

sceneAcceptance(tradePlayerOffersScene, import.meta.url);

it('withdrawing the posted offer stops the exchange and returns the loaded coin home', () => {
  const sim = createSceneSim(tradePlayerOffersScene);
  sim.run(40);
  const post = [...sim.world.query(components.Building)].find(
    (entity) => components.ownerOf(sim.world, entity) === 1,
  );
  expect(post).toBeDefined();
  if (post === undefined) return;
  // A posted offer can be withdrawn by its owner; the trader then brings the coin home.
  sim.enqueue(playerCommand(1, { kind: 'withdrawTradeOffer', house: post, offer: 1 }));
  sim.run(tradePlayerOffersScene.runTicks);
  const trader = sceneTrader(sim);
  expect(trader).toBeDefined();
  expect(sim.tradeOffersAt(post)).toEqual([]);
  expect(stockOf(sim, 1, GOOD_COIN)).toBe(0);
  expect(stockOf(sim, HUMAN_PLAYER, GOOD_COIN)).toBe(6);
  expect(stockOf(sim, HUMAN_PLAYER, GOOD_IRON)).toBe(0);
  expect(sim.missionStatus()[0]?.done).toBe(false);
});
