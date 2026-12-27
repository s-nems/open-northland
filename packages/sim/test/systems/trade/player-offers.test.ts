import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  addPerson,
  Building,
  Carrying,
  goodsTradedWith,
  HaulingCart,
  Owner,
  Position,
  playerTradeOffers,
  Stockpile,
  storeSharedWith,
  TRADE_LIMIT_NONE,
  UnderConstruction,
  Upgrading,
  VehicleStock,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import {
  exportSaveGame,
  fx,
  ONE,
  parseSaveGame,
  playerCommand,
  restoreSimulation,
  Simulation,
  serializeSaveGame,
} from '../../../src/index.js';
import { stockCapacity } from '../../../src/systems/stores/index.js';
import { createVehicle } from '../../../src/systems/vehicles/index.js';
import { stockVehicleGoods } from '../../../src/systems/vehicles/stock.js';
import { retypeHouse, standingHouse } from '../../fixtures/buildings.js';
import { economyContent } from '../../fixtures/content/economy.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { TEST_MANIFEST, testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { grassCellMap as grassMap } from '../../fixtures/terrain.js';

const HUMAN = 0;
const NEIGHBOUR = 1;
const OUTSIDER = 2;
const VIKING = 1;
const HEADQUARTERS = 1;
const TEMPLE = 3;
const WAREHOUSE = 7;
const TRADER = 25;
const HANDCART = 1;
const WOOD = 1;
const PLANK = 2;
const HOME_X = 1;
const POST_X = 7;
const MAP_W = 10;
const MAP_H = 3;
const RUN_TICKS = 2000;
const HEADQUARTERS_L1 = 90;
const HANDCART_HOLD = 15;

function newSim(content = testContent()): Simulation {
  const sim = new Simulation({ seed: 3, content, map: grassMap(MAP_W, MAP_H) });
  sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
  return sim;
}

function houseAt(
  sim: Simulation,
  x: number,
  owner: number,
  type = HEADQUARTERS,
  stock: Array<[number, number]> = [],
): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(1) });
  sim.world.add(e, Building, { ...standingHouse(sim.content, type, VIKING), built: ONE, level: 0 });
  sim.world.add(e, Stockpile, { amounts: new Map(stock) });
  sim.world.add(e, Owner, { player: owner });
  return e;
}

function traderOnFoot(sim: Simulation, x: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(x), y: fx.fromInt(1) });
  addPerson(sim.world, e, {
    tribe: VIKING,
    jobType: TRADER,
    hunger: fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  sim.world.add(e, Owner, { player: HUMAN });
  return e;
}

function traderAt(sim: Simulation, x: number): Entity {
  const trader = traderOnFoot(sim, x);
  const cart = createVehicle(sim.world, ctxOf(sim), {
    vehicleType: HANDCART,
    x: 2 * x,
    y: 0,
    tribe: VIKING,
    owner: HUMAN,
  });
  if (cart === null) throw new Error('handcart not in the fixture');
  sim.enqueue(playerCommand(HUMAN, { kind: 'attachToVehicle', entity: trader, vehicle: cart }));
  return trader;
}

function befriend(sim: Simulation, a: number, b: number): void {
  sim.enqueueSetup({ kind: 'setDiplomacy', from: a, to: b, state: 'friend' });
  sim.enqueueSetup({ kind: 'setDiplomacy', from: b, to: a, state: 'friend' });
}

function post(
  sim: Simulation,
  seat: number,
  house: Entity,
  spec: {
    readonly giveGood: number;
    readonly giveAmount: number;
    readonly takeGood: number;
    readonly takeAmount: number;
    readonly count: number;
  },
): void {
  sim.enqueue(playerCommand(seat, { kind: 'postTradeOffer', house, ...spec }));
}

function attach(sim: Simulation, trader: Entity, house: Entity): void {
  sim.enqueue(playerCommand(HUMAN, { kind: 'attachTradeHouse', entity: trader, house }));
}

function choose(sim: Simulation, trader: Entity, id: number): void {
  sim.enqueue(
    playerCommand(HUMAN, { kind: 'setTradeOffer', entity: trader, offer: { source: 'player', id } }),
  );
}

function share(sim: Simulation, owner: number, house: Entity, other: number, shared: boolean): void {
  sim.enqueue(
    playerCommand(owner, { kind: 'setStoreSharing', player: owner, building: house, other, shared }),
  );
}

function stockOf(sim: Simulation, house: Entity, good: number): number {
  return sim.world.get(house, Stockpile).amounts.get(good) ?? 0;
}

function holdOf(sim: Simulation, trader: Entity, good: number): number {
  const vehicle = sim.world.tryGet(trader, HaulingCart)?.vehicle;
  if (vehicle === undefined) {
    const held = sim.world.tryGet(trader, Carrying);
    return held?.goodType === good ? held.amount : 0;
  }
  return sim.world.get(vehicle, VehicleStock).lines.get(good)?.current ?? 0;
}

function upgradableHeadquartersContent(): ContentSet {
  const content = testContent();
  const headquarters = economyContent.buildings.find((type) => type.typeId === HEADQUARTERS);
  if (headquarters === undefined) throw new Error('headquarters not in the fixture');
  return parseContentSet(
    withLooks({
      ...content,
      manifest: TEST_MANIFEST,
      buildings: [
        ...content.buildings.map((type) =>
          type.typeId === HEADQUARTERS ? { ...type, upgradeTarget: HEADQUARTERS_L1 } : type,
        ),
        {
          ...headquarters,
          typeId: HEADQUARTERS_L1,
          id: 'headquarters_01',
          construction: [{ goodType: WOOD, amount: 1 }],
        },
      ],
    }),
  );
}

describe('player trade offers', () => {
  it('posts at a finished storehouse and notifies only mutual friends', () => {
    const sim = newSim();
    const house = houseAt(sim, HOME_X, HUMAN, WAREHOUSE, [[WOOD, 5]]);
    befriend(sim, HUMAN, NEIGHBOUR);
    sim.enqueueSetup({ kind: 'setDiplomacy', from: HUMAN, to: OUTSIDER, state: 'friend' });
    sim.step();

    post(sim, HUMAN, house, {
      giveGood: WOOD,
      giveAmount: 2,
      takeGood: PLANK,
      takeAmount: 1,
      count: 3,
    });
    sim.step();

    expect(sim.tradeOffersAt(house)).toEqual([
      {
        source: 'player',
        id: 1,
        house,
        owner: HUMAN,
        giveGood: PLANK,
        giveAmount: 1,
        takeGood: WOOD,
        takeAmount: 2,
        remaining: 3,
      },
    ]);
    const notices = sim.events.current().filter((event) => event.kind === 'tradeOfferPosted');
    expect(notices).toEqual([{ kind: 'tradeOfferPosted', player: NEIGHBOUR, from: HUMAN, house, offer: 1 }]);
  });

  it('refuses invalid offers, non-storehouses, unfinished houses and more than the open limit', () => {
    const sim = newSim();
    const house = houseAt(sim, HOME_X, HUMAN, WAREHOUSE, [[WOOD, 5]]);
    const temple = houseAt(sim, 4, HUMAN, TEMPLE);
    const site = houseAt(sim, 5, HUMAN, WAREHOUSE);
    sim.world.mut(site, Building).built = fx.fromInt(0);
    sim.step();

    const invalid = [
      { house, giveGood: WOOD, giveAmount: 1, takeGood: WOOD, takeAmount: 1, count: 1 },
      { house, giveGood: WOOD, giveAmount: 0, takeGood: PLANK, takeAmount: 1, count: 1 },
      { house, giveGood: WOOD, giveAmount: 101, takeGood: PLANK, takeAmount: 1, count: 1 },
      { house, giveGood: WOOD, giveAmount: 1, takeGood: PLANK, takeAmount: 0, count: 1 },
      { house, giveGood: WOOD, giveAmount: 1, takeGood: PLANK, takeAmount: 101, count: 1 },
      { house, giveGood: WOOD, giveAmount: 1, takeGood: PLANK, takeAmount: 1, count: -1 },
      { house, giveGood: WOOD, giveAmount: 1, takeGood: PLANK, takeAmount: 1, count: 101 },
      { house, giveGood: 999, giveAmount: 1, takeGood: PLANK, takeAmount: 1, count: 1 },
      { house: temple, giveGood: WOOD, giveAmount: 1, takeGood: PLANK, takeAmount: 1, count: 1 },
      { house: site, giveGood: WOOD, giveAmount: 1, takeGood: PLANK, takeAmount: 1, count: 1 },
    ];
    for (const spec of invalid) post(sim, HUMAN, spec.house, spec);
    sim.step();
    expect(playerTradeOffers(sim.world)).toEqual([]);

    for (let i = 0; i < 9; i += 1) {
      post(sim, HUMAN, house, {
        giveGood: WOOD,
        giveAmount: 1,
        takeGood: PLANK,
        takeAmount: 1,
        count: 1,
      });
    }
    sim.step();
    expect(playerTradeOffers(sim.world)).toHaveLength(8);

    const firstId = sim.tradeOffersAt(house)[0]?.id;
    expect(firstId).toBeDefined();
    if (firstId === undefined) throw new Error('posted offer missing');
    sim.enqueue(playerCommand(HUMAN, { kind: 'withdrawTradeOffer', house, offer: firstId }));
    sim.step();
    expect(playerTradeOffers(sim.world)).toHaveLength(7);
    post(sim, HUMAN, house, {
      giveGood: WOOD,
      giveAmount: 1,
      takeGood: PLANK,
      takeAmount: 1,
      count: 1,
    });
    sim.step();
    expect(playerTradeOffers(sim.world)).toHaveLength(8);
  });

  it('exchanges a finite offer atomically and removes it when its count runs out', () => {
    const sim = newSim();
    const home = houseAt(sim, HOME_X, HUMAN, HEADQUARTERS, [[PLANK, 10]]);
    const postHouse = houseAt(sim, POST_X, NEIGHBOUR, WAREHOUSE, [[WOOD, 10]]);
    const trader = traderAt(sim, HOME_X);
    befriend(sim, HUMAN, NEIGHBOUR);
    sim.step();
    post(sim, NEIGHBOUR, postHouse, {
      giveGood: WOOD,
      giveAmount: 2,
      takeGood: PLANK,
      takeAmount: 1,
      count: 2,
    });
    sim.step();
    attach(sim, trader, home);
    attach(sim, trader, postHouse);
    sim.enqueue(
      playerCommand(HUMAN, {
        kind: 'setTradeOffer',
        entity: trader,
        offer: { source: 'player', id: 1 },
      }),
    );
    sim.run(RUN_TICKS);

    expect(stockOf(sim, postHouse, WOOD)).toBe(6);
    expect(stockOf(sim, postHouse, PLANK)).toBe(2);
    expect(stockOf(sim, home, WOOD) + holdOf(sim, trader, WOOD)).toBe(4);
    expect(stockOf(sim, home, PLANK) + holdOf(sim, trader, PLANK)).toBe(8);
    expect(goodsTradedWith(sim.world, HUMAN, NEIGHBOUR)).toBe(4);
    expect(sim.tradeOffersAt(postHouse)).toEqual([]);
    expect(playerTradeOffers(sim.world)).toEqual([]);
  });

  it('keeps an unlimited offer open and trades until the visitor runs out', () => {
    const sim = newSim();
    const home = houseAt(sim, HOME_X, HUMAN, HEADQUARTERS, [[PLANK, 3]]);
    const postHouse = houseAt(sim, POST_X, NEIGHBOUR, WAREHOUSE, [[WOOD, 5]]);
    const trader = traderAt(sim, HOME_X);
    befriend(sim, HUMAN, NEIGHBOUR);
    sim.step();
    post(sim, NEIGHBOUR, postHouse, {
      giveGood: WOOD,
      giveAmount: 1,
      takeGood: PLANK,
      takeAmount: 1,
      count: TRADE_LIMIT_NONE,
    });
    sim.step();
    attach(sim, trader, home);
    attach(sim, trader, postHouse);
    sim.enqueue(
      playerCommand(HUMAN, {
        kind: 'setTradeOffer',
        entity: trader,
        offer: { source: 'player', id: 1 },
      }),
    );
    sim.run(RUN_TICKS);

    expect(stockOf(sim, postHouse, WOOD)).toBe(2);
    expect(stockOf(sim, postHouse, PLANK)).toBe(3);
    expect(stockOf(sim, home, WOOD) + holdOf(sim, trader, WOOD)).toBe(3);
    expect(stockOf(sim, home, PLANK) + holdOf(sim, trader, PLANK)).toBe(0);
    expect(goodsTradedWith(sim.world, HUMAN, NEIGHBOUR)).toBe(3);
    expect(sim.tradeOffersAt(postHouse)).toEqual([
      {
        source: 'player',
        id: 1,
        house: postHouse,
        owner: NEIGHBOUR,
        giveGood: PLANK,
        giveAmount: 1,
        takeGood: WOOD,
        takeAmount: 1,
        remaining: null,
      },
    ]);
  });

  it('waits without a partial exchange while the poster lacks the goods', () => {
    const sim = newSim();
    const home = houseAt(sim, HOME_X, HUMAN, HEADQUARTERS, [[PLANK, 1]]);
    const postHouse = houseAt(sim, POST_X, NEIGHBOUR, WAREHOUSE, [[WOOD, 1]]);
    const trader = traderAt(sim, HOME_X);
    befriend(sim, HUMAN, NEIGHBOUR);
    sim.step();
    post(sim, NEIGHBOUR, postHouse, {
      giveGood: WOOD,
      giveAmount: 2,
      takeGood: PLANK,
      takeAmount: 1,
      count: 1,
    });
    sim.step();
    attach(sim, trader, home);
    attach(sim, trader, postHouse);
    sim.enqueue(
      playerCommand(HUMAN, {
        kind: 'setTradeOffer',
        entity: trader,
        offer: { source: 'player', id: 1 },
      }),
    );
    sim.run(RUN_TICKS);

    expect(stockOf(sim, postHouse, WOOD)).toBe(1);
    expect(stockOf(sim, postHouse, PLANK)).toBe(0);
    expect(goodsTradedWith(sim.world, HUMAN, NEIGHBOUR)).toBe(0);
    expect(sim.tradeOffersAt(postHouse)[0]?.remaining).toBe(1);

    sim.world.mut(postHouse, Stockpile).amounts.set(WOOD, 5);
    sim.run(RUN_TICKS);

    expect(stockOf(sim, postHouse, WOOD)).toBe(3);
    expect(stockOf(sim, postHouse, PLANK)).toBe(1);
    expect(stockOf(sim, home, WOOD) + holdOf(sim, trader, WOOD)).toBe(2);
    expect(goodsTradedWith(sim.world, HUMAN, NEIGHBOUR)).toBe(2);
    expect(sim.tradeOffersAt(postHouse)).toEqual([]);
  });

  it('waits when the cart cannot carry one whole exchange', () => {
    const sim = newSim();
    const home = houseAt(sim, HOME_X, HUMAN, HEADQUARTERS, [[PLANK, 5]]);
    const postHouse = houseAt(sim, POST_X, NEIGHBOUR, WAREHOUSE, [[WOOD, 20]]);
    const trader = traderAt(sim, HOME_X);
    befriend(sim, HUMAN, NEIGHBOUR);
    sim.step();
    post(sim, NEIGHBOUR, postHouse, {
      giveGood: WOOD,
      giveAmount: HANDCART_HOLD + 1,
      takeGood: PLANK,
      takeAmount: 1,
      count: 1,
    });
    sim.step();
    attach(sim, trader, home);
    attach(sim, trader, postHouse);
    sim.enqueue(
      playerCommand(HUMAN, {
        kind: 'setTradeOffer',
        entity: trader,
        offer: { source: 'player', id: 1 },
      }),
    );
    sim.run(RUN_TICKS);

    expect(stockOf(sim, postHouse, WOOD)).toBe(20);
    expect(stockOf(sim, postHouse, PLANK)).toBe(0);
    expect(goodsTradedWith(sim.world, HUMAN, NEIGHBOUR)).toBe(0);
    expect(sim.tradeOffersAt(postHouse)[0]?.remaining).toBe(1);
  });

  it('brings give goods above the offer amount home before exchanging', () => {
    const sim = newSim();
    const home = houseAt(sim, HOME_X, HUMAN, WAREHOUSE, [[PLANK, 0]]);
    const postHouse = houseAt(sim, POST_X, NEIGHBOUR, WAREHOUSE, [[WOOD, 20]]);
    const trader = traderAt(sim, HOME_X);
    befriend(sim, HUMAN, NEIGHBOUR);
    sim.step();
    post(sim, NEIGHBOUR, postHouse, {
      giveGood: WOOD,
      giveAmount: 10,
      takeGood: PLANK,
      takeAmount: 1,
      count: 1,
    });
    sim.step();
    attach(sim, trader, home);
    attach(sim, trader, postHouse);
    sim.enqueue(
      playerCommand(HUMAN, {
        kind: 'setTradeOffer',
        entity: trader,
        offer: { source: 'player', id: 1 },
      }),
    );
    sim.step();
    const cart = sim.world.tryGet(trader, HaulingCart)?.vehicle;
    if (cart === undefined) throw new Error('trader has no cart');
    stockVehicleGoods(sim.world, cart, sim.content, PLANK, 12);
    sim.run(RUN_TICKS * 2);

    expect(stockOf(sim, postHouse, WOOD)).toBe(10);
    expect(stockOf(sim, postHouse, PLANK)).toBe(1);
    expect(stockOf(sim, home, PLANK)).toBe(11);
    expect(holdOf(sim, trader, PLANK) + holdOf(sim, trader, WOOD)).toBe(0);
    expect(goodsTradedWith(sim.world, HUMAN, NEIGHBOUR)).toBe(10);
    expect(sim.tradeOffersAt(postHouse)).toEqual([]);
  });

  it('does not sell below the poster storage minimum', () => {
    const sim = newSim();
    const home = houseAt(sim, HOME_X, HUMAN, WAREHOUSE, [[PLANK, 5]]);
    const postHouse = houseAt(sim, POST_X, NEIGHBOUR, WAREHOUSE, [[WOOD, 10]]);
    const trader = traderAt(sim, HOME_X);
    befriend(sim, HUMAN, NEIGHBOUR);
    sim.step();
    sim.enqueue(
      playerCommand(NEIGHBOUR, {
        kind: 'setStorageMinimum',
        player: NEIGHBOUR,
        goodType: WOOD,
        amount: 9,
      }),
    );
    post(sim, NEIGHBOUR, postHouse, {
      giveGood: WOOD,
      giveAmount: 2,
      takeGood: PLANK,
      takeAmount: 1,
      count: 1,
    });
    sim.step();
    attach(sim, trader, home);
    attach(sim, trader, postHouse);
    sim.enqueue(
      playerCommand(HUMAN, {
        kind: 'setTradeOffer',
        entity: trader,
        offer: { source: 'player', id: 1 },
      }),
    );
    sim.run(RUN_TICKS);
    expect(stockOf(sim, postHouse, WOOD)).toBe(10);
    expect(stockOf(sim, postHouse, PLANK)).toBe(0);
    expect(goodsTradedWith(sim.world, HUMAN, NEIGHBOUR)).toBe(0);

    sim.enqueue(
      playerCommand(NEIGHBOUR, {
        kind: 'setStorageMinimum',
        player: NEIGHBOUR,
        goodType: WOOD,
        amount: 8,
      }),
    );
    sim.run(RUN_TICKS * 2);
    expect(stockOf(sim, postHouse, WOOD)).toBe(8);
    expect(stockOf(sim, postHouse, PLANK)).toBe(1);
    expect(stockOf(sim, home, PLANK) + holdOf(sim, trader, PLANK)).toBe(4);
    expect(stockOf(sim, home, WOOD) + holdOf(sim, trader, WOOD)).toBe(2);
    expect(goodsTradedWith(sim.world, HUMAN, NEIGHBOUR)).toBe(2);
  });

  it('does not set out while the home store has no room for the returned goods', () => {
    const sim = newSim();
    const home = houseAt(sim, HOME_X, HUMAN, WAREHOUSE, [[PLANK, 5]]);
    sim.world.mut(home, Stockpile).amounts.set(WOOD, stockCapacity(sim.world, ctxOf(sim), home, WOOD));
    const postHouse = houseAt(sim, POST_X, NEIGHBOUR, WAREHOUSE, [[WOOD, 5]]);
    const trader = traderAt(sim, HOME_X);
    befriend(sim, HUMAN, NEIGHBOUR);
    sim.step();
    post(sim, NEIGHBOUR, postHouse, {
      giveGood: WOOD,
      giveAmount: 2,
      takeGood: PLANK,
      takeAmount: 1,
      count: 1,
    });
    sim.step();
    attach(sim, trader, home);
    attach(sim, trader, postHouse);
    sim.enqueue(
      playerCommand(HUMAN, {
        kind: 'setTradeOffer',
        entity: trader,
        offer: { source: 'player', id: 1 },
      }),
    );
    sim.run(RUN_TICKS);
    expect(stockOf(sim, postHouse, WOOD)).toBe(5);
    expect(stockOf(sim, postHouse, PLANK)).toBe(0);
    expect(stockOf(sim, home, PLANK)).toBe(5);
    expect(holdOf(sim, trader, PLANK)).toBe(0);
    expect(goodsTradedWith(sim.world, HUMAN, NEIGHBOUR)).toBe(0);

    sim.world.mut(home, Stockpile).amounts.set(WOOD, 0);
    sim.run(RUN_TICKS * 2);
    expect(stockOf(sim, postHouse, WOOD)).toBe(3);
    expect(stockOf(sim, postHouse, PLANK)).toBe(1);
    expect(stockOf(sim, home, PLANK) + holdOf(sim, trader, PLANK)).toBe(4);
    expect(stockOf(sim, home, WOOD) + holdOf(sim, trader, WOOD)).toBe(2);
    expect(goodsTradedWith(sim.world, HUMAN, NEIGHBOUR)).toBe(2);
  });

  it('keeps a storehouse either shared or with offers', () => {
    const sim = newSim();
    const house = houseAt(sim, HOME_X, HUMAN, WAREHOUSE, [[WOOD, 5]]);
    befriend(sim, HUMAN, NEIGHBOUR);
    sim.step();
    const spec = { giveGood: WOOD, giveAmount: 2, takeGood: PLANK, takeAmount: 1, count: 1 };
    share(sim, HUMAN, house, NEIGHBOUR, true);
    sim.step();
    post(sim, HUMAN, house, spec);
    sim.step();
    expect(playerTradeOffers(sim.world)).toEqual([]);

    share(sim, HUMAN, house, NEIGHBOUR, false);
    post(sim, HUMAN, house, spec);
    share(sim, HUMAN, house, NEIGHBOUR, true);
    sim.step();
    expect(playerTradeOffers(sim.world)).toHaveLength(1);
    expect(storeSharedWith(sim.world, house)).toBe(0);
  });

  for (const moment of ['on the way there', 'after the last exchange'] as const) {
    it(`carries its goods home when the poster shares the house ${moment}`, () => {
      const sim = newSim();
      const home = houseAt(sim, HOME_X, HUMAN, WAREHOUSE, [[PLANK, 12]]);
      const postHouse = houseAt(sim, POST_X, NEIGHBOUR, WAREHOUSE, [[WOOD, 20]]);
      const trader = traderAt(sim, HOME_X);
      befriend(sim, HUMAN, NEIGHBOUR);
      sim.step();
      post(sim, NEIGHBOUR, postHouse, {
        giveGood: WOOD,
        giveAmount: 4,
        takeGood: PLANK,
        takeAmount: 12,
        count: 1,
      });
      sim.step();
      attach(sim, trader, home);
      attach(sim, trader, postHouse);
      choose(sim, trader, 1);
      const exchanged = moment === 'after the last exchange';
      const reached = (): boolean =>
        exchanged
          ? stockOf(sim, postHouse, PLANK) === 12
          : holdOf(sim, trader, PLANK) === 12 &&
            sim.world.get(trader, Position).x > fx.fromInt((HOME_X + POST_X) / 2);
      for (let tick = 0; tick < RUN_TICKS && !reached(); tick++) sim.step();
      expect(reached()).toBe(true);

      if (!exchanged) {
        sim.enqueue(playerCommand(NEIGHBOUR, { kind: 'withdrawTradeOffer', house: postHouse, offer: 1 }));
      }
      share(sim, NEIGHBOUR, postHouse, HUMAN, true);
      sim.run(RUN_TICKS);

      expect(storeSharedWith(sim.world, postHouse)).not.toBe(0);
      expect([stockOf(sim, home, PLANK), stockOf(sim, home, WOOD)]).toEqual(exchanged ? [0, 4] : [12, 0]);
      expect([stockOf(sim, postHouse, PLANK), stockOf(sim, postHouse, WOOD)]).toEqual(
        exchanged ? [12, 16] : [0, 20],
      );
      // Its goods home, the trader works the shared house like any other lent one.
      expect(sim.traderView(trader)?.offer).toBeNull();
      expect(sim.traderView(trader)?.stops.map((stop) => stop.lent)).toEqual([false, true]);
    });
  }

  it('takes a surplus along when home is full of it', () => {
    const sim = newSim();
    const home = houseAt(sim, HOME_X, HUMAN, WAREHOUSE);
    const full = stockCapacity(sim.world, ctxOf(sim), home, PLANK);
    sim.world.mut(home, Stockpile).amounts.set(PLANK, full);
    const postHouse = houseAt(sim, POST_X, NEIGHBOUR, WAREHOUSE, [[WOOD, 20]]);
    const trader = traderAt(sim, HOME_X);
    befriend(sim, HUMAN, NEIGHBOUR);
    sim.step();
    post(sim, NEIGHBOUR, postHouse, {
      giveGood: WOOD,
      giveAmount: 3,
      takeGood: PLANK,
      takeAmount: 2,
      count: 1,
    });
    sim.step();
    attach(sim, trader, home);
    attach(sim, trader, postHouse);
    choose(sim, trader, 1);
    const cart = sim.world.tryGet(trader, HaulingCart)?.vehicle;
    if (cart === undefined) throw new Error('trader has no cart');
    stockVehicleGoods(sim.world, cart, sim.content, PLANK, 5);
    sim.run(RUN_TICKS * 2);

    expect(stockOf(sim, postHouse, PLANK)).toBe(2);
    expect(stockOf(sim, home, WOOD)).toBe(3);
    expect(stockOf(sim, home, PLANK)).toBe(full);
    expect(holdOf(sim, trader, PLANK)).toBe(3);
  });

  it('sets out for a full settlement stop when an empty storehouse of it has room', () => {
    const sim = newSim();
    const home = houseAt(sim, HOME_X, HUMAN, WAREHOUSE, [[PLANK, 5]]);
    const full = stockCapacity(sim.world, ctxOf(sim), home, WOOD);
    sim.world.mut(home, Stockpile).amounts.set(WOOD, full);
    const second = houseAt(sim, HOME_X + 2, HUMAN, WAREHOUSE);
    const postHouse = houseAt(sim, POST_X, NEIGHBOUR, WAREHOUSE, [[WOOD, 5]]);
    const trader = traderAt(sim, HOME_X);
    befriend(sim, HUMAN, NEIGHBOUR);
    sim.step();
    post(sim, NEIGHBOUR, postHouse, {
      giveGood: WOOD,
      giveAmount: 2,
      takeGood: PLANK,
      takeAmount: 1,
      count: 1,
    });
    sim.step();
    attach(sim, trader, home);
    attach(sim, trader, postHouse);
    choose(sim, trader, 1);
    sim.enqueue(playerCommand(HUMAN, { kind: 'setTradeSettlement', entity: trader, house: home, on: true }));
    sim.run(RUN_TICKS * 2);

    expect(stockOf(sim, postHouse, PLANK)).toBe(1);
    expect(stockOf(sim, second, WOOD)).toBe(2);
  });

  it.each([
    ['', false],
    [' and posted an offer at', true],
  ])(
    'drops a lent home stop its owner closed%s, instead of walking between the two houses',
    (_name, posts) => {
      const sim = newSim();
      const lentHome = houseAt(sim, HOME_X, OUTSIDER, WAREHOUSE, [[PLANK, 5]]);
      const postHouse = houseAt(sim, POST_X, NEIGHBOUR, WAREHOUSE, [[WOOD, 5]]);
      const trader = traderAt(sim, HOME_X);
      befriend(sim, HUMAN, NEIGHBOUR);
      befriend(sim, HUMAN, OUTSIDER);
      sim.step();
      share(sim, OUTSIDER, lentHome, HUMAN, true);
      post(sim, NEIGHBOUR, postHouse, {
        giveGood: WOOD,
        giveAmount: 2,
        takeGood: PLANK,
        takeAmount: 2,
        count: 0,
      });
      sim.step();
      attach(sim, trader, lentHome);
      attach(sim, trader, postHouse);
      choose(sim, trader, 1);
      for (let tick = 0; tick < RUN_TICKS && holdOf(sim, trader, PLANK) < 2; tick++) sim.step();
      expect(holdOf(sim, trader, PLANK)).toBe(2);
      share(sim, OUTSIDER, lentHome, HUMAN, false);
      if (posts) {
        post(sim, OUTSIDER, lentHome, {
          giveGood: PLANK,
          giveAmount: 1,
          takeGood: WOOD,
          takeAmount: 1,
          count: 1,
        });
      }
      sim.run(RUN_TICKS);

      expect(sim.traderView(trader)?.stops.map((stop) => stop.house)).toEqual([postHouse]);
    },
  );

  it('returns goods in transit home when the poster withdraws', () => {
    const sim = newSim();
    const home = houseAt(sim, HOME_X, HUMAN, HEADQUARTERS, [[PLANK, 5]]);
    const postHouse = houseAt(sim, POST_X, NEIGHBOUR, WAREHOUSE, [[WOOD, 5]]);
    const trader = traderAt(sim, HOME_X);
    befriend(sim, HUMAN, NEIGHBOUR);
    sim.step();
    post(sim, NEIGHBOUR, postHouse, {
      giveGood: WOOD,
      giveAmount: 2,
      takeGood: PLANK,
      takeAmount: 1,
      count: 5,
    });
    sim.step();
    attach(sim, trader, home);
    attach(sim, trader, postHouse);
    sim.enqueue(
      playerCommand(HUMAN, {
        kind: 'setTradeOffer',
        entity: trader,
        offer: { source: 'player', id: 1 },
      }),
    );
    for (let i = 0; i < RUN_TICKS; i += 1) {
      sim.step();
      if (holdOf(sim, trader, PLANK) > 0) break;
    }
    expect(holdOf(sim, trader, PLANK)).toBeGreaterThan(0);
    expect(goodsTradedWith(sim.world, HUMAN, NEIGHBOUR)).toBe(0);

    sim.enqueue(playerCommand(NEIGHBOUR, { kind: 'withdrawTradeOffer', house: postHouse, offer: 1 }));
    sim.step();
    expect(sim.tradeOffersAt(postHouse)).toEqual([]);
    expect(sim.traderView(trader)?.agreementHolds).toBe(false);
    sim.run(RUN_TICKS);

    expect(stockOf(sim, postHouse, WOOD)).toBe(5);
    expect(stockOf(sim, postHouse, PLANK)).toBe(0);
    expect(stockOf(sim, home, PLANK)).toBe(5);
    expect(holdOf(sim, trader, PLANK)).toBe(0);
    expect(goodsTradedWith(sim.world, HUMAN, NEIGHBOUR)).toBe(0);
  });

  it('drops an offer when its house is destroyed, changes owner or stops storing', () => {
    const sim = newSim();
    const destroyed = houseAt(sim, 1, HUMAN, WAREHOUSE);
    const changed = houseAt(sim, 3, HUMAN, WAREHOUSE);
    const retyped = houseAt(sim, 5, HUMAN, WAREHOUSE);
    const spec = {
      giveGood: WOOD,
      giveAmount: 1,
      takeGood: PLANK,
      takeAmount: 1,
      count: 1,
    } as const;
    post(sim, HUMAN, destroyed, spec);
    post(sim, HUMAN, changed, spec);
    post(sim, HUMAN, retyped, spec);
    sim.step();
    expect(playerTradeOffers(sim.world)).toHaveLength(3);

    sim.world.destroy(destroyed);
    sim.world.mut(changed, Owner).player = OUTSIDER;
    retypeHouse(sim.content, sim.world.mut(retyped, Building), TEMPLE);
    sim.step();

    expect(playerTradeOffers(sim.world)).toEqual([]);
  });

  it('pauses an offer through an upgrade and resumes it after the upgrade is cancelled', () => {
    const sim = newSim(upgradableHeadquartersContent());
    const house = houseAt(sim, HOME_X, HUMAN, HEADQUARTERS, [[WOOD, 10]]);
    post(sim, HUMAN, house, {
      giveGood: WOOD,
      giveAmount: 1,
      takeGood: PLANK,
      takeAmount: 1,
      count: 1,
    });
    sim.step();
    expect(sim.tradeOffersAt(house)).toHaveLength(1);

    sim.enqueue(playerCommand(HUMAN, { kind: 'upgradeBuilding', building: house }));
    sim.step();
    expect(sim.world.has(house, Upgrading)).toBe(true);
    expect(sim.world.has(house, UnderConstruction)).toBe(true);
    sim.step();
    expect(playerTradeOffers(sim.world)).toHaveLength(1);
    expect(sim.tradeOffersAt(house)).toEqual([]);

    sim.enqueue(playerCommand(HUMAN, { kind: 'cancelUpgrade', building: house }));
    sim.step();
    expect(sim.tradeOffersAt(house)).toHaveLength(1);
  });

  it('keeps the route and the offer choice through a save and back', () => {
    const sim = newSim();
    const home = houseAt(sim, HOME_X, HUMAN, HEADQUARTERS, [[PLANK, 5]]);
    const postHouse = houseAt(sim, POST_X, NEIGHBOUR, WAREHOUSE, [[WOOD, 5]]);
    const trader = traderAt(sim, HOME_X);
    befriend(sim, HUMAN, NEIGHBOUR);
    sim.step();
    post(sim, NEIGHBOUR, postHouse, {
      giveGood: WOOD,
      giveAmount: 1,
      takeGood: PLANK,
      takeAmount: 1,
      count: 2,
    });
    sim.step();
    attach(sim, trader, home);
    attach(sim, trader, postHouse);
    sim.enqueue(
      playerCommand(HUMAN, {
        kind: 'setTradeOffer',
        entity: trader,
        offer: { source: 'player', id: 1 },
      }),
    );
    sim.step();
    const saved = serializeSaveGame(exportSaveGame(sim));
    const restored = restoreSimulation(parseSaveGame(JSON.parse(saved)), {
      content: testContent(),
      map: grassMap(MAP_W, MAP_H),
    });
    expect(restored.tradeOffersAt(postHouse)).toEqual(sim.tradeOffersAt(postHouse));
    expect(restored.traderView(trader)?.offer).toEqual({ source: 'player', id: 1 });
  });
});
