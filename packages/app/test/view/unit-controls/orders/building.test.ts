import { BUILD_HOUSE_ATOMIC } from '@open-northland/content/catalog/atomics';
import {
  BUILDING_BARRACKS,
  BUILDING_HOME_00,
  BUILDING_WATCHTOWER,
  GOOD_BOW_SHORT,
  VEHICLE_HANDCART,
} from '@open-northland/content/catalog/ids/index';
import { JOB_BUILDER, JOB_JOINER, JOB_SOLDIER, JOB_TRADER } from '@open-northland/content/catalog/jobs';
import { type ContentSet, lastByTypeId } from '@open-northland/data';
import type { TargetFlashTone } from '@open-northland/render';
import type { Command, Entity, Fixed, GroupWorker, PlayerCommand, WorldSnapshot } from '@open-northland/sim';
import { components, fx, ONE, playerCommand, Simulation, systems } from '@open-northland/sim';
import { HUMAN_PLAYER, PRIMARY_TRIBE } from '@open-northland/world/game/rules';
import { sandboxContent, spawnVehicleDirect } from '@open-northland/world/game/sandbox/index';
import type { Pickable } from '@open-northland/world-view/picking';
import { describe, expect, it } from 'vitest';
import { standingHouse } from '../../../../../sim/test/fixtures/buildings.js';
import { sitePick } from '../../../../src/view/unit-controls/highlights/own-building-picks.js';
import { createAnsweredOrders } from '../../../../src/view/unit-controls/orders/answered.js';
import {
  createUnitOrderController,
  type UnitOrderDeps,
} from '../../../../src/view/unit-controls/orders/controller.js';
import { withPointHits } from '../../../support/point-hits.js';
import { rightClickRiders, rightClickSettlers } from '../../../support/right-click.js';
import { STILL_CAMERA } from '../../../support/still-camera.js';

/**
 * The right-click ladder over an own building. A construction site is hired into by the rules of the
 * building it will become, with one rung on top: a builder joins its crew instead, as it joins a damaged
 * building's repair crew while that has room. A family may reserve a home before it stands; drilling
 * still requires a completed building.
 */

const {
  addPerson,
  Building,
  Damaged,
  HaulingCart,
  Health,
  MissionObjectId,
  Owner,
  Position,
  Rider,
  Stockpile,
  UnderConstruction,
  Vehicle,
} = components;

/** Another tribe's player, and the mission id the map stamps on its trading house. */
const NEIGHBOUR = HUMAN_PLAYER + 1;
const TRADING_POST_ID = 700;

/** A bakery - the workplace whose craft slot the click should hire into. */
const BAKERY = 'work_bakery_00';
/** A joinery - a workplace whose own craft trade exposes the hammer atomic in content. */
const JOINERY = 'work_joinery_00';

function buildingAt(sim: Simulation, buildingType: number, built: Fixed): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(4), y: fx.fromInt(4) });
  sim.world.add(e, Building, { ...standingHouse(sim.content, buildingType, PRIMARY_TRIBE), built, level: 0 });
  sim.world.add(e, Stockpile, { amounts: new Map<number, number>() });
  sim.world.add(e, Owner, { player: HUMAN_PLAYER });
  return e;
}

/** A standing building of `buildingType` a blow has taken hitpoints off. */
function damagedAt(sim: Simulation, buildingType: number): Entity {
  const e = buildingAt(sim, buildingType, ONE);
  sim.world.add(e, Health, { hitpoints: 10, max: 100 });
  sim.world.add(e, Damaged, { lastHitTick: 0 });
  return e;
}

/** A foundation of `buildingType`: no labor in it yet, and carrying the mark the ladder branches on. */
function siteAt(sim: Simulation, buildingType: number): Entity {
  const e = buildingAt(sim, buildingType, fx.fromInt(0));
  sim.world.add(e, UnderConstruction, { labor: fx.fromInt(0) });
  return e;
}

function settlerAt(sim: Simulation, jobType: number | null): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(2), y: fx.fromInt(4) });
  addPerson(sim.world, e, {
    tribe: PRIMARY_TRIBE,
    jobType,
    hunger: ONE,
    fatigue: ONE,
    piety: ONE,
    enjoyment: ONE,
  });
  sim.world.add(e, Owner, { player: HUMAN_PLAYER });
  return e;
}

/** A soldier holding a short bow, played as the archer a watchtower's slots take. */
function archerAt(sim: Simulation): Entity {
  const e = settlerAt(sim, JOB_SOLDIER);
  sim.world.add(e, components.Equipment, {
    boots: null,
    tool: null,
    weapon: { goodType: GOOD_BOW_SHORT, degreeOfUse: fx.fromInt(0) },
    armor: null,
    misc: Array.from({ length: components.MISC_EQUIP_SLOTS }, () => null),
  });
  return e;
}

/** Right-click `building` with `settlers` selected and return the commands it enqueued. `content` overrides
 *  the sim's own content set - the routing decision is a pure function of (snapshot, content). */
async function rightClick(
  sim: Simulation,
  settlers: readonly Entity[],
  building: Entity,
  content: ContentSet = sim.content,
  owned = true,
  click: 'settlers' | 'riders' | 'marker' = 'settlers',
  shiftKey = false,
): Promise<Command[]> {
  return (await pressRightClick(sim, settlers, building, content, owned, click, shiftKey)).issued;
}

/** {@link rightClick} with the press's own verdict, which decides whether the click confirms. The orders
 *  a trader's route toggle waits on the sim for are in once its answer landed. */
async function pressRightClick(
  sim: Simulation,
  settlers: readonly Entity[],
  building: Entity,
  content: ContentSet = sim.content,
  owned = true,
  click: 'settlers' | 'riders' | 'marker' = 'settlers',
  shiftKey = false,
): Promise<{
  issued: Command[];
  ordered: boolean;
  flashed: [number, TargetFlashTone][];
  tradeRefused: number[];
}> {
  const issued: Command[] = [];
  const tradeRefused: number[] = [];
  const flashed: [number, TargetFlashTone][] = [];
  const snapshot = sim.snapshot();
  const pickable: Pickable = { ref: building, x: 0, y: 0 };
  const targets = withPointHits({
    owned: (kind) => (kind === 'building' && owned ? [pickable] : []),
    buildings: () => [pickable],
    enemies: () => [],
    flags: () => [],
    signposts: () => [],
    chests: () => [],
    goods: () => [],
    resources: () => [],
    wildlife: () => [],
    claimableLivestock: () => [],
    ownedSettlersIn: () => settlers.map((ref) => ({ ref, x: 0, y: 0 })),
  });
  const deps = {
    answered: createAnsweredOrders(),
    camera: STILL_CAMERA,
    selected: () => new Set<number>(settlers),
    targets,
    snapshot: (): WorldSnapshot => snapshot,
    content,
    mapSize: { width: 16, height: 16 },
    toWorld: () => ({ x: 0, y: 0 }),
    enqueue: (command) => issued.push(command),
    selectOwnSettler: () => {},
    openActions: () => {},
    askAttachTradeHouse: (trader, house) =>
      Promise.resolve(sim.canAttachTradeHouse(trader as Entity, house as Entity)),
    onTradeRefused: (house) => tradeRefused.push(house),
    flashTarget: (entity, tone) => flashed.push([entity, tone]),
  } satisfies UnitOrderDeps;
  const controller = createUnitOrderController(deps);
  const event = { ...CLICK, shiftKey } as MouseEvent;
  const ordered =
    click === 'settlers'
      ? rightClickSettlers(controller, deps, event)
      : click === 'marker'
        ? rightClickSettlers(controller, deps, event, building)
        : rightClickRiders(controller, deps, event, () => undefined);
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { issued, ordered, flashed, tradeRefused };
}

/** The sandbox watchtower's short-bow seats (`logicworker 40 3`). */
const TOWER_SHORT_BOW_POSTS = 3;

/** The click itself carries no information here - `toWorld` above pins the world point, and the
 *  controller reads nothing else off the event. Node has no DOM to mint a real one. */
const CLICK = { clientX: 0, clientY: 0 } as MouseEvent;

/** The sandbox catalog with `jobType` also exposing the hammer atomic. */
function alsoBuilds(sim: Simulation, jobType: number): ContentSet {
  const content = sim.content;
  return {
    ...content,
    jobs: content.jobs.map((job) =>
      job.typeId === jobType ? { ...job, allowedAtomics: [...job.allowedAtomics, BUILD_HOUSE_ATOMIC] } : job,
    ),
  };
}

/** A sandbox workplace by its stable id: its typeId and its first craft slot's job - what a hire into it
 *  must bind. Read off the content rather than assumed, since the sandbox rebases some slot job ids. */
function workplace(sim: Simulation, id: string): { typeId: number; craftJob: number } {
  const def = [...lastByTypeId(sim.content.buildings).values()].find((b) => b.id === id);
  const craftJob = def?.workers[0]?.jobType;
  if (def === undefined || craftJob === undefined) throw new Error(`${id} has no worker slot`);
  return { typeId: def.typeId, craftJob };
}

const bakery = (sim: Simulation): { typeId: number; craftJob: number } => workplace(sim, BAKERY);

/** The members of the one group order a right-click posted at `building`. */
function postedWorkers(issued: readonly Command[], building: Entity): readonly GroupWorker[] {
  expect(issued).toHaveLength(1);
  const order = issued[0];
  if (order?.kind !== 'assignWorkerGroup' || order.building !== building) {
    throw new Error(`expected one worker group order at ${building}, got ${JSON.stringify(issued)}`);
  }
  return order.members;
}

describe('right-clicking a construction site', () => {
  it('puts a builder on the foundation', async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const site = siteAt(sim, bakery(sim).typeId);
    const builder = settlerAt(sim, JOB_BUILDER);

    expect(await rightClick(sim, [builder], site)).toEqual([
      { kind: 'assignBuilder', entity: builder, site },
    ]);
  });

  it('with Shift queues the builder behind its current order and walks the rest there', async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const site = siteAt(sim, BUILDING_HOME_00);
    const builder = settlerAt(sim, JOB_BUILDER);
    const idle = settlerAt(sim, null);

    expect(await rightClick(sim, [builder, idle], site, sim.content, true, 'settlers', true)).toEqual([
      { kind: 'assignBuilder', entity: builder, site, queued: true },
      expect.objectContaining({ kind: 'moveUnit', entity: idle, queued: true }),
    ]);
  });

  it('pins the builders to a road site and walks the rest there, behind the current order with Shift', () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const builder = settlerAt(sim, JOB_BUILDER);
    const idle = settlerAt(sim, null);
    const road = 999 as Entity;
    const snapshot = sim.snapshot();
    const press = (shiftKey: boolean): Command[] => {
      const issued: Command[] = [];
      const deps = {
        answered: createAnsweredOrders(),
        camera: STILL_CAMERA,
        selected: () => new Set<number>([builder, idle]),
        targets: withPointHits({
          owned: (kind) => (kind === 'roadsite' ? [{ ref: road, x: 0, y: 0 }] : []),
          buildings: () => [],
          enemies: () => [],
          flags: () => [],
          signposts: () => [],
          chests: () => [],
          goods: () => [],
          resources: () => [],
          wildlife: () => [],
          claimableLivestock: () => [],
          ownedSettlersIn: () => [builder, idle].map((ref) => ({ ref, x: 0, y: 0 })),
        }),
        snapshot: (): WorldSnapshot => snapshot,
        content: sim.content,
        mapSize: { width: 16, height: 16 },
        toWorld: () => ({ x: 0, y: 0 }),
        enqueue: (command) => issued.push(command),
        selectOwnSettler: () => {},
        openActions: () => {},
      } satisfies UnitOrderDeps;
      rightClickSettlers(createUnitOrderController(deps), deps, { ...CLICK, shiftKey } as MouseEvent);
      return issued;
    };

    expect(press(false)).toMatchObject([
      { kind: 'assignBuilder', entity: builder, site: road },
      { kind: 'moveUnit', entity: idle },
    ]);
    expect(press(true)).toMatchObject([
      { kind: 'assignBuilder', entity: builder, site: road, queued: true },
      { kind: 'moveUnit', entity: idle, queued: true },
    ]);
  });

  it('posts a craft worker into his future workshop to carry its materials', async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const { typeId, craftJob } = workplace(sim, JOINERY);
    const site = siteAt(sim, typeId);
    const joiner = settlerAt(sim, craftJob);

    const [posted] = postedWorkers(await rightClick(sim, [joiner], site, alsoBuilds(sim, craftJob)), site);
    expect(posted?.entity).toBe(joiner);
    expect(posted?.jobPriority[0]).toBe(craftJob);
  });

  it('sends a builder to mend a damaged standing building rather than employing him there', async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const damaged = damagedAt(sim, bakery(sim).typeId);
    const builder = settlerAt(sim, JOB_BUILDER);

    expect(await rightClick(sim, [builder], damaged)).toEqual([
      { kind: 'assignBuilder', entity: builder, site: damaged },
    ]);
  });
});

describe('right-clicking a standing building', () => {
  it('moves the family into a finished home', async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const home = buildingAt(sim, BUILDING_HOME_00, ONE);
    const idle = settlerAt(sim, null);

    expect(await rightClick(sim, [idle], home)).toEqual([
      { kind: 'assignHouseGroup', members: [{ entity: idle }], house: home },
    ]);
  });

  it('sends a whole group to a home as one order, so the sim houses the homeless first', async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const home = buildingAt(sim, BUILDING_HOME_00, ONE);
    const group = [settlerAt(sim, null), settlerAt(sim, null), settlerAt(sim, null)];

    expect(await rightClick(sim, group, home)).toEqual([
      { kind: 'assignHouseGroup', members: group.map((entity) => ({ entity })), house: home },
    ]);
  });

  it('mans a second tower from the selection without pulling the first garrison back', async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const first = buildingAt(sim, BUILDING_WATCHTOWER, ONE);
    const second = buildingAt(sim, BUILDING_WATCHTOWER, ONE);
    const archers = Array.from({ length: 2 * TOWER_SHORT_BOW_POSTS + 1 }, () => archerAt(sim));
    const manAndStep = async (tower: Entity): Promise<void> => {
      for (const command of await rightClick(sim, archers, tower)) {
        sim.enqueue(playerCommand(HUMAN_PLAYER, command as PlayerCommand));
      }
      sim.step();
    };
    const posts = (): (Entity | undefined)[] =>
      archers.map((e) => sim.world.tryGet(e, components.JobAssignment)?.workplace);

    await manAndStep(first);
    await manAndStep(second);

    const manned = posts();
    expect(manned.filter((post) => post === first)).toHaveLength(TOWER_SHORT_BOW_POSTS);
    expect(manned.filter((post) => post === second)).toHaveLength(TOWER_SHORT_BOW_POSTS);
    expect(manned.filter((post) => post === undefined)).toHaveLength(1);
  });
});

describe('right-clicking a barracks with a mixed selection', () => {
  it('enlists the civilian, coin-drills the soldier and takes no hero, all in one envelope', async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    // The sandbox catalog holds no hero trade; the served content names every one of them `hero*`.
    const heroContent = {
      ...sim.content,
      jobs: sim.content.jobs.map((job) =>
        job.typeId === JOB_JOINER
          ? { ...job, id: 'hero_test', plays: { profession: JOB_JOINER, hero: 1 } }
          : job,
      ),
    };
    const barracks = buildingAt(sim, BUILDING_BARRACKS, ONE);
    const coin = systems.drillCoinGood(sim.content);
    if (coin === undefined) throw new Error('the sandbox has no drill coin');
    sim.world.mut(barracks, Stockpile).amounts.set(coin, 1);
    const civilian = settlerAt(sim, null);
    const soldier = settlerAt(sim, JOB_SOLDIER);
    const hero = settlerAt(sim, JOB_JOINER);

    expect(await rightClick(sim, [civilian, soldier, hero], barracks, heroContent)).toEqual([
      {
        kind: 'unitOrdersGroup',
        members: [
          { entity: civilian, actions: [{ kind: 'trainSoldier', house: barracks }] },
          { entity: soldier, actions: [{ kind: 'orderCoinDrill', house: barracks }] },
        ],
      },
    ]);
  });
});

describe('a right-click that orders nobody', () => {
  it('reports the order a building did take and flashes the building green', async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const home = buildingAt(sim, BUILDING_HOME_00, ONE);

    const press = await pressRightClick(sim, [settlerAt(sim, null)], home);
    expect(press.ordered).toBe(true);
    expect(press.flashed).toEqual([[home, 'assign']]);
  });
});

describe("the builder site pick's highlight", () => {
  it("lights the seat's damaged buildings and sites, and drops one once repaired or another seat's", () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const byType = lastByTypeId(sim.content.buildings);
    const home = damagedAt(sim, BUILDING_HOME_00);
    const foundation = siteAt(sim, BUILDING_HOME_00);
    const standing = buildingAt(sim, BUILDING_HOME_00, ONE);
    const foreign = damagedAt(sim, BUILDING_HOME_00);
    sim.world.mut(foreign, Owner).player = NEIGHBOUR;
    const builder = settlerAt(sim, JOB_BUILDER);
    const lit = () => sitePick.highlight(sim.snapshot(), [builder], byType).map((item) => item.id);

    expect(lit()).toEqual([home, foundation]);
    expect(lit()).not.toContain(standing);
    sim.world.remove(home, Damaged);
    expect(lit()).toEqual([foundation]);
  });
});

/** Where {@link riddenVehicle} stands its vehicle; the click never reads it. */
const VEHICLE_AT = { x: 2, y: 2 } as const;

/** A vehicle of `vehicleType` with `rider` in its first seat, still walking to the door. */
function riddenVehicle(sim: Simulation, vehicleType: number, rider: Entity): Entity {
  const vehicle = spawnVehicleDirect(sim, vehicleType, VEHICLE_AT.x, VEHICLE_AT.y);
  sim.world.mut(vehicle, Vehicle).passengers[0] = { entity: rider, inside: false };
  sim.world.add(rider, Rider, { vehicle, boarding: false, leaving: null });
  return vehicle;
}

/** A standing house of {@link NEIGHBOUR} stamped as the map's trading post, its owner a friend both ways. */
function tradingPost(sim: Simulation): Entity {
  const post = buildingAt(sim, BUILDING_HOME_00, ONE);
  sim.world.mut(post, Owner).player = NEIGHBOUR;
  sim.world.add(post, MissionObjectId, { id: TRADING_POST_ID });
  sim.enqueueSetup({ kind: 'setDiplomacy', from: HUMAN_PLAYER, to: NEIGHBOUR, state: 'friend' });
  sim.enqueueSetup({ kind: 'setDiplomacy', from: NEIGHBOUR, to: HUMAN_PLAYER, state: 'friend' });
  sim.step();
  return post;
}

describe('right-clicking a standing house with a trader', () => {
  it('puts the house on the trade route instead of hiring or housing the trader', async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const home = buildingAt(sim, BUILDING_HOME_00, ONE);
    const trader = settlerAt(sim, JOB_TRADER);

    expect(await rightClick(sim, [trader], home)).toEqual([
      { kind: 'attachTradeHouse', entity: trader, house: home },
    ]);
  });

  it('with Shift walks the trader there queued, a trade stop being a standing setting', async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const home = buildingAt(sim, BUILDING_HOME_00, ONE);
    const trader = settlerAt(sim, JOB_TRADER);

    expect(await rightClick(sim, [trader], home, sim.content, true, 'settlers', true)).toEqual([
      expect.objectContaining({ kind: 'moveUnit', entity: trader, queued: true }),
    ]);
  });

  it('puts the house on the route of the trader pulling a selected cart', async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const home = buildingAt(sim, BUILDING_HOME_00, ONE);
    const trader = settlerAt(sim, JOB_TRADER);
    const cart = spawnVehicleDirect(sim, VEHICLE_HANDCART, VEHICLE_AT.x, VEHICLE_AT.y);
    sim.world.mut(cart, Vehicle).hauler = trader;
    sim.world.add(trader, HaulingCart, { vehicle: cart, taken: false, parked: true, lift: null });

    expect(await rightClick(sim, [cart], home, sim.content, true, 'riders')).toEqual([
      { kind: 'attachTradeHouse', entity: trader, house: home },
    ]);
  });

  it('orders a trader selected together with its cart only once', async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const home = buildingAt(sim, BUILDING_HOME_00, ONE);
    const trader = settlerAt(sim, JOB_TRADER);
    const cart = riddenVehicle(sim, VEHICLE_HANDCART, trader);
    sim.world.remove(trader, Position);
    expect(await rightClick(sim, [trader, cart], home, sim.content, true, 'riders')).toEqual([
      { kind: 'attachTradeHouse', entity: trader, house: home },
    ]);
  });

  it('takes a house the route already names off it', async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const home = buildingAt(sim, BUILDING_HOME_00, ONE);
    const trader = settlerAt(sim, JOB_TRADER);
    components.addTradeStop(sim.world, trader, home);

    expect(await rightClick(sim, [trader], home)).toEqual([
      { kind: 'detachTradeHouse', entity: trader, house: home },
    ]);
  });

  it("walks a trader to another tribe's house that offers no agreement", async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const post = tradingPost(sim);
    const trader = settlerAt(sim, JOB_TRADER);

    const issued = await rightClick(sim, [trader], post, sim.content, false);

    expect(issued.map((order) => order.kind)).toEqual(['moveUnit']);
  });

  it('reports the house a route refused, and nothing when the route took it', async () => {
    const sim = new Simulation({ seed: 1, content: sandboxContent() });
    const post = tradingPost(sim);
    const home = buildingAt(sim, BUILDING_HOME_00, ONE);
    const trader = settlerAt(sim, JOB_TRADER);

    expect((await pressRightClick(sim, [trader], post, sim.content, false)).tradeRefused).toEqual([post]);
    expect((await pressRightClick(sim, [trader], home)).tradeRefused).toEqual([]);
  });
});
