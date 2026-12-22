import { describe, expect, it } from 'vitest';
import {
  aiControlEntity,
  Building,
  Carrying,
  ComputerColony,
  Female,
  Position,
  Rider,
  Settler,
  SettlerNeeds,
  setStockAmount,
  Vehicle,
  VehicleStock,
} from '../../../../../src/components/index.js';
import { ONE } from '../../../../../src/core/fixed.js';
import type { Entity } from '../../../../../src/ecs/world.js';
import {
  exportSaveGame,
  nodeOfPosition,
  parseSaveGame,
  restoreSimulation,
  type Simulation,
  serializeSaveGame,
} from '../../../../../src/index.js';
import { COMPUTER_DECISION_INTERVAL_TICKS } from '../../../../../src/systems/ai-shared/cadence.js';
import { colonyHeldShips, homeBuildings } from '../../../../../src/systems/ai-shared/home-roster.js';
import { seatBaseOf } from '../../../../../src/systems/computer-player/base.js';
import { abandonColony } from '../../../../../src/systems/computer-player/colony/abandon.js';
import { colonyEnv } from '../../../../../src/systems/computer-player/colony/env.js';
import { spareMen } from '../../../../../src/systems/computer-player/colony/party.js';
import { holdLoad } from '../../../../../src/systems/computer-player/colony/sea/cargo.js';
import { fittingOut, returning } from '../../../../../src/systems/computer-player/colony/voyage/voyage.js';
import { minutesToTicks } from '../../../../../src/systems/computer-player/game-phase.js';
import { freeShips } from '../../../../../src/systems/computer-player/sea-ships.js';
import { placing } from '../../../../fixtures/buildings.js';
import {
  BIG_SHIP,
  colonyContent,
  colonyIslands,
  colonyState,
  colonyWorld,
  editColony,
  FOOD,
  mooredShip,
  SHIP_AT,
  SMALL_SHIP,
  stepUntil,
} from '../../../../fixtures/colony-islands.js';
import { ctxOf } from '../../../../fixtures/context.js';
import { CIVILIST, JOINERY_TYPE, SEAT, STOCK_TYPE, VIKING, WOOD } from '../../support.js';

const SITE_DUE_TICKS = minutesToTicks(2);
/** The failed voyages a seat gives one colony. */
const FAILURES_ALLOWED = 2;
/** Past one survey beat. */
const SURVEY_TICKS = minutesToTicks(2);
const SCOUT_DUE_TICKS = minutesToTicks(12);
const UNLOAD_TICKS = 4;
const DECISION_TICKS = COMPUTER_DECISION_INTERVAL_TICKS + 1;
const FIT_OUT_TICKS = minutesToTicks(21);
const LOAD_DUE_TICKS = minutesToTicks(8);
const SAIL_DUE_TICKS = minutesToTicks(6);
const UNLOAD_DUE_TICKS = minutesToTicks(6);
const AFTER_SAVE_TICKS = minutesToTicks(1);
const PARTY_LEAST = 8;
const SHORE_DX = 8;
const SEED = 7;
const TRADE_SHIP_SEATS = 10;
const SECOND_SHIP_AT = { x: 90, y: 100 };
/** A home warehouse site on the west island, south of the headquarters. */
const HOME_SITE_AT = { x: 72, y: 84 };
/** A joinery beside it. */
const JOINERY_AT = { x: 84, y: 84 };
/** The wood a colony's first store costs, by the fixture, both warehouse tiers it is raised through: the
 *  manifest's only wood. */
const STORE_BILL_WOOD = 4;

function freeShipsOf(sim: Simulation): Entity[] {
  const ctx = ctxOf(sim);
  const terrain = ctx.terrain;
  if (terrain === undefined) return [];
  const home = terrain.componentOf(terrain.nodeAt(SHIP_AT.x - SHORE_DX, SHIP_AT.y));
  return freeShips({ world: sim.world, ctx, terrain, seat: SEAT }, home);
}

describe('a colony scouts its site', () => {
  it('takes the man hungry the least to the helm of its empty hold', () => {
    const sim = colonyWorld();
    expect(stepUntil(sim, SITE_DUE_TICKS, () => colonyState(sim) !== undefined)).toBe(true);
    const men = spareMen(sim.world, ctxOf(sim), SEAT);
    // A man of no trade: a builder the build order puts to a site leaves the spare men before the claim.
    const fed = men.filter((e) => sim.world.get(e, Settler).jobType === CIVILIST).at(-1);
    if (fed === undefined) throw new Error('no men');
    // Every other settler, not only the men spare now: who is spare when the ship is claimed is the
    // workforce's and the build order's timing.
    for (const e of [...sim.world.query(SettlerNeeds)])
      if (e !== fed) sim.world.mut(e, SettlerNeeds).hunger = ONE;
    mooredShip(sim);
    expect(stepUntil(sim, SITE_DUE_TICKS, () => colonyState(sim)?.phase === 'scouting')).toBe(true);
    expect(colonyState(sim)?.scout?.helm).toBe(fed);
  });

  it('claims the second free ship for the colony and lets the scout ship go, or at the fit-out limit carries on in the first', () => {
    const scouted = () => {
      const sim = colonyWorld();
      stepUntil(sim, SITE_DUE_TICKS, () => colonyState(sim) !== undefined);
      const ship = mooredShip(sim);
      stepUntil(sim, SCOUT_DUE_TICKS, () => colonyState(sim)?.phase === 'fittingOut');
      return { sim, ship };
    };
    const twoShips = scouted();
    const second = mooredShip(twoShips.sim, SMALL_SHIP, SECOND_SHIP_AT);
    stepUntil(twoShips.sim, DECISION_TICKS, () => colonyState(twoShips.sim)?.ship !== null);
    expect(colonyState(twoShips.sim)?.ship).toBe(second);
    expect(colonyState(twoShips.sim)?.scout).toBeNull();
    expect(colonyHeldShips(twoShips.sim.world, SEAT)).toEqual([second]);
    const oneShip = scouted();
    const { sim } = oneShip;
    expect(colonyState(sim)?.ship).toBeNull();
    // As if the fit-out had begun its whole limit ago.
    editColony(sim).since -= FIT_OUT_TICKS;
    expect(stepUntil(sim, DECISION_TICKS, () => colonyState(sim)?.ship !== null)).toBe(true);
    expect(colonyState(sim)?.ship).toBe(oneShip.ship);
    expect(colonyState(sim)?.scout).toBeNull();
  });
});

/** The people of `list` standing on the east island. */
function ashoreEast(sim: Simulation, list: readonly Entity[]): Entity[] {
  const ctx = ctxOf(sim);
  const terrain = ctx.terrain;
  const land = colonyState(sim)?.land;
  return list.filter((e) => {
    const p = sim.world.tryGet(e, Position);
    if (p === undefined || terrain === undefined) return false;
    const { hx, hy } = nodeOfPosition(p.x, p.y);
    return terrain.componentOf(terrain.nodeAt(hx, hy)) === land;
  });
}

describe('a colony sails', () => {
  it('takes one party and the manifest over the strait in a second small ship, across a save at sea, kept for the trade route', () => {
    const sim = colonyWorld();
    stepUntil(sim, SITE_DUE_TICKS, () => colonyState(sim) !== undefined);
    const first = mooredShip(sim);
    stepUntil(sim, SCOUT_DUE_TICKS, () => colonyState(sim)?.phase === 'fittingOut');
    const ship = mooredShip(sim, SMALL_SHIP, SECOND_SHIP_AT);
    expect(stepUntil(sim, LOAD_DUE_TICKS, () => colonyState(sim)?.phase === 'sailing')).toBe(true);
    expect(colonyState(sim)?.scout).toBeNull();
    const people = colonyState(sim)?.people ?? [];
    expect(people.length).toBeGreaterThanOrEqual(PARTY_LEAST);
    expect(holdLoad(sim.world, ship)).toBeGreaterThan(0);
    const wanted = [...(sim.world.get(ship, VehicleStock).lines.values() ?? [])];
    expect(wanted.some((line) => line.wanted === 0)).toBe(false);
    expect(stepUntil(sim, LOAD_DUE_TICKS, () => !sim.world.get(ship, Vehicle).moored)).toBe(true);
    const saved = parseSaveGame(JSON.parse(serializeSaveGame(exportSaveGame(sim))));
    const copy = restoreSimulation(saved, { content: colonyContent(), map: colonyIslands() });
    expect(colonyState(copy)?.phase).toBe('sailing');
    for (let t = 0; t < AFTER_SAVE_TICKS; t++) {
      sim.step();
      copy.step();
    }
    expect(copy.hashState()).toBe(sim.hashState());
    expect(stepUntil(sim, SAIL_DUE_TICKS, () => colonyState(sim)?.phase === 'founding')).toBe(true);
    expect(stepUntil(sim, UNLOAD_DUE_TICKS, () => holdLoad(sim.world, ship) === 0)).toBe(true);
    expect(stepUntil(sim, UNLOAD_DUE_TICKS, () => (colonyState(sim)?.route?.ship ?? null) === ship)).toBe(
      true,
    );
    const riding = (): Entity[] =>
      sim.world.get(ship, Vehicle).passengers.flatMap((seat) => (seat === null ? [] : [seat.entity]));
    expect(stepUntil(sim, UNLOAD_TICKS, () => riding().length === 1)).toBe(true);
    const helm = riding()[0] as Entity;
    expect(sim.world.has(helm, Female)).toBe(false);
    const settlers = people.filter((e) => e !== helm);
    expect(stepUntil(sim, UNLOAD_TICKS, () => ashoreEast(sim, settlers).length === settlers.length)).toBe(
      true,
    );
    expect(colonyHeldShips(sim.world, SEAT)).toContain(ship);
    expect(sim.world.get(first, Vehicle).passengers.every((seat) => seat === null)).toBe(true);
    expect(freeShipsOf(sim)).toContain(first);
  });

  it('sends ten and the manifest in a trade ship and the rest in the scout ship, which sails home', () => {
    const sim = colonyWorld(SEED, colonyContent(true));
    stepUntil(sim, SITE_DUE_TICKS, () => colonyState(sim) !== undefined);
    const scout = mooredShip(sim);
    stepUntil(sim, SCOUT_DUE_TICKS, () => colonyState(sim)?.phase === 'fittingOut');
    const trade = mooredShip(sim, BIG_SHIP, SECOND_SHIP_AT);
    expect(stepUntil(sim, LOAD_DUE_TICKS, () => colonyState(sim)?.phase === 'sailing')).toBe(true);
    expect(colonyState(sim)?.ship).toBe(trade);
    const people = [...(colonyState(sim)?.people ?? [])];
    const rest = [...(colonyState(sim)?.rest ?? [])];
    expect(people).toHaveLength(TRADE_SHIP_SEATS);
    expect(rest.length).toBeGreaterThan(0);
    const helm = rest[0] as Entity;
    expect(sim.world.has(helm, Female)).toBe(false);
    expect(stepUntil(sim, SAIL_DUE_TICKS, () => colonyState(sim)?.scout === null)).toBe(true);
    expect(ashoreEast(sim, rest.slice(1))).toHaveLength(rest.length - 1);
    expect(colonyHeldShips(sim.world, SEAT)).toEqual([trade]);
    expect(stepUntil(sim, UNLOAD_TICKS, () => !sim.world.has(helm, Rider))).toBe(true);
    expect(ashoreEast(sim, [helm])).toEqual([]);
    expect(freeShipsOf(sim)).toContain(scout);
  });
});

describe('a failed voyage', () => {
  /** The seat's colony back home after `failures` failed voyages, with `ship` claimed for the party or
   *  none. */
  function failedOnce(ship: 'claimed' | 'none', failures = 1) {
    const sim = colonyWorld();
    stepUntil(sim, SITE_DUE_TICKS, () => colonyState(sim) !== undefined);
    const live = editColony(sim);
    live.phase = 'returning';
    live.failures = failures;
    live.ship = ship === 'claimed' ? mooredShip(sim) : null;
    const ctx = ctxOf(sim);
    const carrier = aiControlEntity(sim.world, SEAT);
    if (ctx.terrain === undefined || carrier === null) throw new Error('setup: no terrain or AI seat');
    const env = { world: sim.world, ctx, terrain: ctx.terrain, seat: SEAT, carrier };
    const colony = sim.world.get(carrier, ComputerColony).colonies[0];
    if (colony === undefined) throw new Error('setup: no colony');
    returning(colonyEnv(env, colony), colony);
    return { retryAt: sim.world.get(carrier, ComputerColony).retryAt, tick: ctx.tick, phase: colony.phase };
  }

  it('gives the colony up at its last allowed failure and holds the next voyage', () => {
    const { retryAt, tick, phase } = failedOnce('none', FAILURES_ALLOWED);
    expect(phase).toBe('abandoned');
    expect(retryAt).toBeGreaterThan(tick);
  });
});

describe('a seat whose colonies are all lost', () => {
  it('chooses a site on another land once its retry has passed', () => {
    const sim = colonyWorld(SEED, colonyContent(), [], true);
    expect(stepUntil(sim, SITE_DUE_TICKS, () => colonyState(sim) !== undefined)).toBe(true);
    const ctx = ctxOf(sim);
    const carrier = aiControlEntity(sim.world, SEAT);
    const lost = colonyState(sim);
    if (ctx.terrain === undefined || carrier === null || lost === undefined)
      throw new Error('setup: no colony');
    abandonColony(colonyEnv({ world: sim.world, ctx, terrain: ctx.terrain, seat: SEAT, carrier }, lost));
    const retryAt = sim.world.get(carrier, ComputerColony).retryAt;
    expect(retryAt).toBeGreaterThan(sim.tick);
    const chosen = (): boolean => colonyState(sim, 1) !== undefined;
    expect(stepUntil(sim, SURVEY_TICKS, chosen)).toBe(false);
    sim.world.mut(carrier, ComputerColony).retryAt = sim.tick;
    expect(stepUntil(sim, SURVEY_TICKS, chosen)).toBe(true);
    expect(colonyState(sim, 1)?.land).not.toBe(lost.land);
  });
});

describe('a colony fitting out', () => {
  /** The phase after one fitting-out decision beside a new home warehouse site holding `siteWood` of its
   *  bill, with `storeWood` in the headquarters, `shelfWood` kept for its recipe by a built joinery beside it
   *  and no wood anywhere else at home. With `food`, home holds that much food alone, in the headquarters. */
  function fitOutBesideSite(
    storeWood: number,
    siteWood: number,
    shelfWood = 0,
    food?: number,
  ): string | undefined {
    const sim = colonyWorld();
    stepUntil(sim, SITE_DUE_TICKS, () => colonyState(sim) !== undefined);
    const before = new Set(homeBuildings(sim.world, ctxOf(sim), SEAT));
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, STOCK_TYPE, VIKING),
      ...HOME_SITE_AT,
      owner: SEAT,
      force: true,
      underConstruction: true,
    });
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, JOINERY_TYPE, VIKING),
      ...JOINERY_AT,
      owner: SEAT,
      force: true,
      underConstruction: false,
    });
    sim.step();
    const base = seatBaseOf(sim.world, ctxOf(sim), SEAT);
    const joinery = homeBuildings(sim.world, ctxOf(sim), SEAT).find(
      (e) => !before.has(e) && sim.world.get(e, Building).buildingType === JOINERY_TYPE,
    );
    if (joinery === undefined) throw new Error('setup: no joinery');
    for (const e of homeBuildings(sim.world, ctxOf(sim), SEAT))
      setStockAmount(
        sim.world,
        e,
        WOOD,
        e === joinery ? shelfWood : !before.has(e) ? siteWood : e === base ? storeWood : 0,
      );
    // Nor in any hand: what the seat's men carry at this tick is its timing's, not the case's.
    for (const e of [...sim.world.query(Carrying)])
      if (sim.world.get(e, Carrying).goodType === WOOD) sim.world.remove(e, Carrying);
    if (food !== undefined)
      for (const e of homeBuildings(sim.world, ctxOf(sim), SEAT))
        setStockAmount(sim.world, e, FOOD, e === base ? food : 0);
    const live = editColony(sim);
    live.phase = 'fittingOut';
    live.since = sim.tick;
    live.ship = mooredShip(sim);
    const ctx = ctxOf(sim);
    const carrier = aiControlEntity(sim.world, SEAT);
    if (ctx.terrain === undefined || carrier === null) throw new Error('setup: no terrain or AI seat');
    const env = { world: sim.world, ctx, terrain: ctx.terrain, seat: SEAT, carrier };
    const colony = sim.world.get(carrier, ComputerColony).colonies[0];
    if (colony === undefined) throw new Error('setup: no colony');
    fittingOut(colonyEnv(env, colony), colony);
    return colonyState(sim)?.phase;
  }

  it("waits while the manifest's goods lie only in home's sites, which spend them", () => {
    // The manifest's wood lies in the new site alone: all the store's bill, which the site spends itself.
    expect(fitOutBesideSite(0, STORE_BILL_WOOD)).toBe('fittingOut');
  });

  it('loads what home stores while its sites still lack the same goods, so open sites never hold the party', () => {
    // The headquarters holds the manifest's wood, and the empty site lacks as much again.
    expect(fitOutBesideSite(STORE_BILL_WOOD, 0)).toBe('loading');
  });

  it("sails with the store's bill without waiting for the party's food", () => {
    expect(fitOutBesideSite(STORE_BILL_WOOD, 0, 0, 0)).toBe('loading');
  });
});
