import {
  CARRY_CAPACITY,
  CargoRun,
  Carrying,
  CurrentAtomic,
  consumePlayerTradeOffer,
  HaulingCart,
  isForeignHouse,
  ownerOf,
  Position,
  Rider,
  recordGoods,
  recordGoodsShared,
  recordGoodsTraded,
  setStockAmount,
  TradeRoute,
  type TradeRouteView,
  TradeShip,
  Vehicle,
  VehicleStock,
  vehicleLoad,
  vehiclePassengers,
  vehicleStockEntries,
} from '../../components/index.js';
import { contentIndex } from '../../core/content-index.js';
import type { Entity, World } from '../../ecs/world.js';
import type { ContentContext, SystemContext } from '../context.js';
import { roomFor, stockOf } from '../missions/stock.js';
import { grantTradeExperience } from '../progression/index.js';
import { edibleGoodFormOf } from '../readviews/food.js';
import { addCarry, shrinkCarry } from '../settlers/atomics/effects/goods/carry.js';
import { reapEmptyLoosePile } from '../settlers/atomics/effects/goods/piles.js';
import { cappedByStorageMinimum } from '../settlers/targets/stores/storage-reserve.js';
import { accessibleStockAmounts, bankedSlot, setAccessibleStockAmount } from '../stores/index.js';
import { abandonCargoRun } from '../vehicles/cargo.js';
import { pinnedTraderOf } from '../vehicles/crew.js';
import { isCartType } from '../vehicles/drag.js';
import { carriesBetweenCartAndDoor } from '../vehicles/hauling-cart.js';
import { tradeVehicleStock, vehicleLineCap, vehicleStockGood } from '../vehicles/stock.js';
import { activeOffer, type TradeOffer } from './agreements.js';
import { sameFoodClass } from './goods.js';
import { routeCrossesSea } from './ship.js';

// Where a trader's route goods ride: the hold of the hauling cart it pulls as its tool, else its own
// hands, one unit a trip (owner's choice; the original's trader commands a cart and idles without one).
// A trader whose cart stands by a house carries each unit between the cart and the door, so its hands
// are part of the hold the decisions read.
// A unit in the hands is a load like any other, so a hungry trader eats a food unit it carries. On a sea
// crossing its pinned ship's hold counts too (`FerryHold`).

/** How close to the stop's door the trader's hold must be before it works the stop, in map-point steps:
 *  the standing cart's anchor, or the trader itself while the cart travels with it or it goes on foot
 *  (original behavior: a hexagon distance over 5 moves the cart). */
export const TRADE_CART_HOUSE_DISTANCE = 5;

/** Units one agreement exchange at a foreign stop moves. */
const EXCHANGE_UNITS = 1;

/**
 * A trader's hold as the trade decisions read it: the goods in it, ascending by good, and the room left.
 * `cart` is the hauling cart whose hold it is, null for the trader's hands.
 */
export interface TraderHold {
  readonly cart: Entity | null;
  /** `[good, units]` for every good held with at least one unit. */
  readonly entries: ReadonlyArray<readonly [number, number]>;
  readonly load: number;
  readonly room: number;
  /** The most units the hold takes at once, its load included. */
  readonly capacity: number;
  amount(good: number): number;
  /** Whether the hold takes `good` at all: a cart by its `logicgood` list, dishes through their edible
   *  form; the hands take any good. */
  carries(good: number): boolean;
  /** The units a pinned ship's helpers have under way at the current stop. */
  readonly helpers: HelperFlight;
}

/** What the helpers of a pinned ship have under way, by good: units in neither the ship nor the house. */
export interface HelperFlight {
  /** Units bound for the stop's house, on a helper's back or on its run to lift them out of the ship. */
  toHouse(good: number): number;
  /** Units a helper walks to lift, still on the house's shelf. */
  toLift(good: number): number;
}

export const NO_HELPERS: HelperFlight = { toHouse: () => 0, toLift: () => 0 };

/**
 * The route's goods on a sea crossing, in the pinned ship and the near hold together: the decisions read
 * one hold, the ship's share as booked by its helpers' runs, while units move through the near hold alone
 * (`loadTraderHold`, `unloadTraderHold`). A good rides only if both can take it, and a ship's good the
 * near hold refuses stays out of `entries`, since no lift could bring it ashore.
 */
export interface FerryHold extends TraderHold {
  readonly ship: Entity;
  /** The cart or hands, as {@link traderHoldOf} reads them. */
  readonly near: TraderHold;
  /** The ship's hold alone, `cart` naming the ship: the units physically aboard. */
  readonly aboard: TraderHold;
  /** The ship's hold as booked: aboard, plus the helpers' `load` runs, less their `unload` runs. A pinned
   *  ship's own lines keep `reserved` on `current`; the seated helpers' runs are the one record. */
  readonly booked: TraderHold;
  /** The units of `good` a lift may take out of the ship: aboard and on no helper's run. */
  liftable(good: number): number;
  /** Whether a seated helper ashore is on a trip, a run or a unit in hand. The trader waits it out rather
   *  than sail with a unit booked and not yet moved; a helper holding a unit finishes its trip, through a
   *  need if one takes it first, so the wait is bounded, and it stands in for the ship waiting for that
   *  helper at departure. An empty-handed helper gives its run back when a need takes it. */
  readonly helpersOnTrips: boolean;
}

/** The trader's own hauling cart with a hold, or null for a trader on foot. */
function haulingCartOf(world: World, ctx: ContentContext, trader: Entity): Entity | null {
  const vehicle = world.tryGet(trader, HaulingCart)?.vehicle;
  if (vehicle === undefined || !world.has(vehicle, VehicleStock)) return null;
  const type = contentIndex(ctx.content).vehicles.get(world.get(vehicle, Vehicle).vehicleType);
  return type !== undefined && isCartType(type) ? vehicle : null;
}

/** A detached read of the trader's hold for one decision. */
export function traderHoldOf(world: World, ctx: ContentContext, trader: Entity): TraderHold {
  const cart = haulingCartOf(world, ctx, trader);
  if (cart === null) {
    const held = world.tryGet(trader, Carrying);
    const load = held?.amount ?? 0;
    return {
      cart,
      entries: held !== undefined && load > 0 ? [[held.goodType, load]] : [],
      load,
      room: Math.max(0, CARRY_CAPACITY - load),
      capacity: CARRY_CAPACITY,
      amount: (good) => (held?.goodType === good ? load : 0),
      carries: () => true,
      helpers: NO_HELPERS,
    };
  }
  return withHands(vehicleHoldOf(world, ctx, cart), world.tryGet(trader, Carrying));
}

/** `hold`, a cart's, with the unit the trader carries to or from it counted in. */
function withHands(hold: TraderHold, held: { goodType: number; amount: number } | undefined): TraderHold {
  if (held === undefined || held.amount <= 0) return hold;
  const units = new Map<number, number>(hold.entries);
  units.set(held.goodType, (units.get(held.goodType) ?? 0) + held.amount);
  return {
    ...hold,
    entries: [...units].sort(([a], [b]) => a - b),
    load: hold.load + held.amount,
    room: Math.max(0, hold.room - held.amount),
    amount: (good) => units.get(good) ?? 0,
  };
}

/** A detached read of `vehicle`'s own hold, as a hold of `cart` naming it. */
function vehicleHoldOf(world: World, ctx: ContentContext, vehicle: Entity): TraderHold {
  const type = contentIndex(ctx.content).vehicles.get(world.get(vehicle, Vehicle).vehicleType);
  const stock = world.get(vehicle, VehicleStock);
  const entries = vehicleStockEntries(stock).flatMap(
    ([good, line]): Array<readonly [number, number]> => (line.current > 0 ? [[good, line.current]] : []),
  );
  const load = vehicleLoad(stock);
  const capacity = type === undefined ? 0 : vehicleLineCap(type);
  return {
    cart: vehicle,
    entries,
    load,
    room: Math.max(0, capacity - load),
    capacity,
    amount: (good) => stock.lines.get(good)?.current ?? 0,
    carries: (good) => type !== undefined && vehicleStockGood(ctx.content, type, good) !== null,
    helpers: NO_HELPERS,
  };
}

/** `aboard` as the helpers' runs book it, `runs` by hold line. A line a meal emptied under a run books
 *  no less than nothing. */
function bookedHoldOf(aboard: TraderHold, runs: ReadonlyMap<number, number>): TraderHold {
  const units = new Map<number, number>(aboard.entries);
  for (const [good, run] of runs) units.set(good, Math.max(0, (units.get(good) ?? 0) + run));
  const entries = [...units].filter(([, held]) => held > 0).sort(([a], [b]) => a - b);
  const load = entries.reduce((sum, [, held]) => sum + held, 0);
  return {
    ...aboard,
    entries,
    load,
    room: Math.max(0, aboard.capacity - load),
    amount: (good) => units.get(good) ?? 0,
  };
}

/** What `ship`'s helpers on the map have under way, read off its seats once per decision: `runs` nets
 *  their runs by hold line, `load` adding a unit and `unload` taking one away. */
function helperFlightOf(
  world: World,
  ctx: ContentContext,
  ship: Entity,
): {
  readonly flight: HelperFlight;
  readonly runs: ReadonlyMap<number, number>;
  readonly onTrips: boolean;
} {
  const runs = new Map<number, number>();
  let onTrips = false;
  const toHouse = new Map<number, number>();
  const toLift = new Map<number, number>();
  const count = (units: Map<number, number>, good: number): void => {
    const key = edibleGoodFormOf(ctx.content, good);
    units.set(key, (units.get(key) ?? 0) + 1);
  };
  const state = world.get(ship, Vehicle);
  for (const seat of vehiclePassengers(state)) {
    if (seat.inside || seat.entity === state.hauler) continue;
    const run = world.tryGet(seat.entity, CargoRun);
    const held = world.tryGet(seat.entity, Carrying);
    const loaded = held !== undefined && held.amount > 0;
    onTrips ||= run !== undefined || loaded;
    if (run !== undefined) {
      const net = run.direction === 'load' ? 1 : -1;
      runs.set(run.goodType, (runs.get(run.goodType) ?? 0) + net);
    }
    if (run?.direction === 'load') {
      if (!loaded) count(toLift, run.goodType);
    } else if (run !== undefined) count(toHouse, run.goodType);
    else if (loaded) count(toHouse, held.goodType);
  }
  const unitsIn =
    (units: ReadonlyMap<number, number>) =>
    (good: number): number =>
      units.get(edibleGoodFormOf(ctx.content, good)) ?? 0;
  return { flight: { toHouse: unitsIn(toHouse), toLift: unitsIn(toLift) }, runs, onTrips };
}

/** The trader's hold merged with its pinned `ship`'s, or the near hold alone for a ship with no hold. */
export function ferryHoldOf(
  world: World,
  ctx: ContentContext,
  near: TraderHold,
  ship: Entity,
): FerryHold | null {
  if (!world.has(ship, VehicleStock)) return null;
  const aboard = vehicleHoldOf(world, ctx, ship);
  const { flight, runs, onTrips } = helperFlightOf(world, ctx, ship);
  const booked = bookedHoldOf(aboard, runs);
  const merged = new Map<number, number>(near.entries);
  for (const [good, units] of booked.entries) {
    if (near.carries(good)) merged.set(good, (merged.get(good) ?? 0) + units);
  }
  return {
    cart: near.cart,
    entries: [...merged].sort(([a], [b]) => a - b),
    load: near.load + booked.load,
    room: near.room + booked.room,
    capacity: near.capacity + aboard.capacity,
    amount: (good) => near.amount(good) + booked.amount(good),
    carries: (good) => near.carries(good) && aboard.carries(good),
    helpers: flight,
    ship,
    near,
    aboard,
    booked,
    liftable: (good) => Math.min(aboard.amount(good), booked.amount(good)),
    helpersOnTrips: onTrips,
  };
}

/**
 * {@link ferryHoldOf} as a helper of `trader`'s pinned `ship` reads it. The unit the trader is taking off a
 * shelf or putting on one right then counts as under way, as a helper's would: the shelf moves only once the
 * clip ends, and a helper planning meanwhile would take the same unit for its own.
 */
export function helperHoldOf(
  world: World,
  ctx: ContentContext,
  trader: Entity,
  ship: Entity,
): FerryHold | null {
  const hold = ferryHoldOf(world, ctx, traderHoldOf(world, ctx, trader), ship);
  const effect = world.tryGet(trader, CurrentAtomic)?.effect;
  if (hold === null || (effect?.kind !== 'tradeLoad' && effect?.kind !== 'tradeUnload')) return hold;
  const moved = edibleGoodFormOf(ctx.content, effect.goodType);
  const loading = effect.kind === 'tradeLoad';
  const net = loading ? 1 : -1;
  const units = new Map<number, number>(hold.entries);
  units.set(moved, Math.max(0, hold.amount(moved) + net));
  const underWay = (good: number): number => (edibleGoodFormOf(ctx.content, good) === moved ? 1 : 0);
  const { helpers } = hold;
  return {
    ...hold,
    entries: [...units].filter(([, held]) => held > 0).sort(([a], [b]) => a - b),
    load: hold.load + net,
    room: Math.max(0, hold.room - net),
    amount: (good) => units.get(good) ?? 0,
    helpers: {
      toHouse: (good) => helpers.toHouse(good) + (loading ? 0 : underWay(good)),
      toLift: (good) => helpers.toLift(good) + (loading ? underWay(good) : 0),
    },
  };
}

/** Whether the trader's hauling cart stands on the map rather than travelling in its hands. */
export function cartStands(world: World, hold: TraderHold): boolean {
  return hold.cart !== null && world.has(hold.cart, Position);
}

/** Whether a unit the trader moves at `house` passes through its hands: its cart stands and `house` has
 *  a door to carry the unit through ({@link carriesBetweenCartAndDoor}). */
function carriesToCart(world: World, ctx: ContentContext, trader: Entity, house: Entity): boolean {
  const cart = haulingCartOf(world, ctx, trader);
  return cart !== null && world.has(cart, Position) && carriesBetweenCartAndDoor(world, house);
}

/** Move `units` of `good` into the trader's hold (negative: out of it); the units actually moved. A
 *  unit leaving comes out of the hands of a trader carrying it from its cart before the cart's hold. */
function moveThroughHold(
  world: World,
  ctx: ContentContext,
  trader: Entity,
  good: number,
  units: number,
): number {
  const cart = haulingCartOf(world, ctx, trader);
  const held = world.tryGet(trader, Carrying);
  if (cart !== null) {
    if (units >= 0 || held === undefined || held.goodType !== good || held.amount < -units) {
      return tradeVehicleStock(world, cart, ctx.content, good, units);
    }
    shrinkCarry(world, trader, held, -units);
    return units;
  }
  if (units > 0) {
    if (held !== undefined && (held.goodType !== good || held.amount + units > CARRY_CAPACITY)) return 0;
    addCarry(world, trader, good, units);
    return units;
  }
  if (held === undefined || held.goodType !== good || held.amount < -units) return 0;
  shrinkCarry(world, trader, held, -units);
  return units;
}

/** Whether `lifter` works `ship`, the pinned ship of a trader or a helper's, lying moored so its door
 *  takes a unit. */
function liftsAtShip(world: World, lifter: Entity, ship: Entity): boolean {
  if (world.tryGet(ship, Vehicle)?.moored !== true) return false;
  if (world.tryGet(lifter, TradeShip)?.vehicle === ship) return true;
  return world.tryGet(lifter, Rider)?.vehicle === ship && pinnedTraderOf(world, ship) !== null;
}

/** Resolve one completed `tradeShipStow`: one unit of `goodType` out of the near hold into the pinned
 *  ship's, ending a helper's run. A unit the ship refuses stays where it is. */
export function stowIntoTradeShip(
  world: World,
  ctx: ContentContext,
  lifter: Entity,
  ship: Entity,
  goodType: number,
): void {
  if (!liftsAtShip(world, lifter, ship) || traderHoldOf(world, ctx, lifter).amount(goodType) <= 0) return;
  abandonCargoRun(world, lifter);
  if (tradeVehicleStock(world, ship, ctx.content, goodType, 1) === 1) {
    moveThroughHold(world, ctx, lifter, goodType, -1);
  }
}

/** Resolve one completed `tradeShipFetch`: one unit of `goodType` out of the pinned ship's hold into the
 *  near hold, ending a helper's run. A unit the near hold has no room for stays aboard. */
export function fetchFromTradeShip(
  world: World,
  ctx: ContentContext,
  lifter: Entity,
  ship: Entity,
  goodType: number,
): void {
  if (!liftsAtShip(world, lifter, ship)) return;
  const near = traderHoldOf(world, ctx, lifter);
  if (near.room <= 0 || !near.carries(goodType)) return;
  abandonCargoRun(world, lifter);
  if (tradeVehicleStock(world, ship, ctx.content, goodType, -1) !== -1) return;
  if (moveThroughHold(world, ctx, lifter, goodType, 1) !== 1) {
    tradeVehicleStock(world, ship, ctx.content, goodType, 1);
  }
}

/** Whether the trader is at the stop of another player's house, where the exchange is counted. */
function atForeignStop(world: World, trader: Entity, house: Entity): boolean {
  const route = world.tryGet(trader, TradeRoute);
  return route?.stops.some((stop) => stop.house === house) === true && isForeignHouse(world, trader, house);
}

/**
 * Resolve one completed `tradeLoad`: one unit of `goodType` leaves `from`'s shelf, or a ground pile that
 * goes once empty, for the trader's hold, in the form it takes outside the house (a dish becomes its
 * edible). Out of a house its cart stands by, the unit lands in the trader's hands for the walk to the
 * cart. At a foreign stop the agreement pays the unit ({@link takeFromAgreement}). A full hold, a good
 * the hold refuses or a shelf already empty moves nothing.
 */
export function loadTraderHold(
  world: World,
  ctx: SystemContext,
  trader: Entity,
  from: Entity,
  goodType: number,
): void {
  const route = world.tryGet(trader, TradeRoute);
  if (route === undefined) return;
  if (atForeignStop(world, trader, from)) {
    takeFromAgreement(world, ctx, trader, route, from, goodType);
    return;
  }
  const stock = accessibleStockAmounts(world, from);
  const have = stock?.get(goodType) ?? 0;
  if (stock === undefined || cappedByStorageMinimum(world, ctx, from, goodType, have) <= 0) return;
  if (!liftIntoHold(world, ctx, trader, from, edibleGoodFormOf(ctx.content, goodType))) return;
  setAccessibleStockAmount(world, from, goodType, have - 1);
  recordGoodsShared(world, ownerOf(world, from), ownerOf(world, trader), goodType, 1);
  reapEmptyLoosePile(world, from);
}

/** One unit of `carried` into the trader's hold, or into its hands for the walk to a cart standing by
 *  `from`; false when the hold or the hands have no room for it. */
function liftIntoHold(
  world: World,
  ctx: SystemContext,
  trader: Entity,
  from: Entity,
  carried: number,
): boolean {
  if (carriesToCart(world, ctx, trader, from)) {
    if (world.has(trader, Carrying)) return false;
    addCarry(world, trader, carried, 1);
    return true;
  }
  return moveThroughHold(world, ctx, trader, carried, 1) === 1;
}

/**
 * At a foreign stop the map's agreement trades, not the house: it pays one unit of its take good into
 * the trader's hold, counted toward the take and the player's trade tally with the house's owner, and
 * {@link handOverToAgreement} takes the give goods, whatever the house holds or has shelves for. Owner
 * ruling: the original pays out of the house's stock, which the computer seat refills, and refuses a
 * good the house type keeps no shelf for, so the corpus's offers on workshops and barracks never trade
 * there. An offer paid out of a house's real stock would be a second kind of agreement.
 */
function takeFromAgreement(
  world: World,
  ctx: SystemContext,
  trader: Entity,
  route: TradeRouteView,
  house: Entity,
  goodType: number,
): void {
  const offer = activeOffer(world, ctx, trader, route);
  if (offer?.source !== 'map' || !sameFoodClass(ctx, goodType, offer.takeGood)) return;
  const received = edibleGoodFormOf(ctx.content, goodType);
  if (!liftIntoHold(world, ctx, trader, house, received)) return;
  world.mut(trader, TradeRoute).received += 1;
  const player = ownerOf(world, trader);
  recordGoods(world, player, 'goodsTradedIn', received, EXCHANGE_UNITS);
  const partner = ownerOf(world, house);
  if (player !== undefined && partner !== undefined) recordGoodsTraded(world, player, partner, 1);
}

/** One unit of the agreement's give good leaves the trader's hold, counted toward the give. It lands on
 *  the house's shelf while one has room, since a mission may count what the house holds, and goes
 *  nowhere otherwise. */
function handOverToAgreement(
  world: World,
  ctx: SystemContext,
  trader: Entity,
  route: TradeRouteView,
  house: Entity,
  goodType: number,
): void {
  const offer = activeOffer(world, ctx, trader, route);
  if (offer?.source !== 'map' || !sameFoodClass(ctx, goodType, offer.giveGood)) return;
  if (moveThroughHold(world, ctx, trader, goodType, -1) !== -1) return;
  recordGoods(world, ownerOf(world, trader), 'goodsTradedOut', goodType, EXCHANGE_UNITS);
  const slot = bankedSlot(world, ctx, house, goodType);
  const have = stockOf(world, house, slot.goodType);
  if (have < slot.capacity) setStockAmount(world, house, slot.goodType, have + 1);
  grantTradeExperience(world, ctx, trader);
  world.mut(trader, TradeRoute).given += 1;
}

/**
 * Resolve one completed `tradeUnload`: one unit of `goodType` leaves the trader's hold for `store`'s
 * shelf, on the slot the store banks it in. A store gone or filled since the decision refuses it, and the
 * unit stays aboard for the next one: a full store never sends goods onto the ground (owner ruling). At a
 * foreign stop the agreement takes the unit ({@link handOverToAgreement}). A delivery that lands trains
 * the trader.
 * A house under upgrade takes it as a bill delivery into its build hold, the stock its capacity counts.
 */
export function unloadTraderHold(
  world: World,
  ctx: SystemContext,
  trader: Entity,
  store: Entity,
  goodType: number,
): void {
  const route = world.tryGet(trader, TradeRoute);
  if (route === undefined || !world.isAlive(store)) return;
  if (atForeignStop(world, trader, store)) {
    const offer = activeOffer(world, ctx, trader, route);
    if (offer?.source === 'player') {
      settlePlayerOfferExchange(world, ctx, trader, route, store, offer);
      return;
    }
    handOverToAgreement(world, ctx, trader, route, store, goodType);
    return;
  }
  const slot = bankedSlot(world, ctx, store, goodType);
  const have = stockOf(world, store, slot.goodType);
  if (have >= slot.capacity || moveThroughHold(world, ctx, trader, goodType, -1) !== -1) return;
  setStockAmount(world, store, slot.goodType, have + 1);
  recordGoodsShared(world, ownerOf(world, trader), ownerOf(world, store), slot.goodType, 1);
  grantTradeExperience(world, ctx, trader);
}

/** Units of `good`'s food class in `hold`. */
function holdClassUnits(ctx: SystemContext, hold: TraderHold, good: number): number {
  let total = 0;
  for (const [aboard, amount] of hold.entries) if (sameFoodClass(ctx, aboard, good)) total += amount;
  return total;
}

/** The hold a player-offer exchange reads and moves: on a sea-crossing route the pinned ship's hold
 *  with the near hold, matching the hold the trade decisions read; else the near hold alone. */
interface ExchangeHold {
  readonly hold: TraderHold;
  readonly near: TraderHold;
  readonly ship: Entity | null;
  readonly shipHold: TraderHold | null;
}

function exchangeHoldOf(world: World, ctx: SystemContext, trader: Entity): ExchangeHold {
  const near = traderHoldOf(world, ctx, trader);
  const ship = world.tryGet(trader, TradeShip)?.vehicle;
  if (
    ship === undefined ||
    ctx.terrain === undefined ||
    !routeCrossesSea(world, { content: ctx.content, terrain: ctx.terrain }, ctx.terrain, trader)
  ) {
    return { hold: near, near, ship: null, shipHold: null };
  }
  const ferry: FerryHold | null = ferryHoldOf(world, ctx, near, ship);
  if (ferry === null) return { hold: near, near, ship: null, shipHold: null };
  return { hold: ferry, near, ship, shipHold: ferry.aboard };
}

/** Remove `units` of `good`'s class from the trader's hold, hands first, then cart lines, then the
 *  pinned ship's lines. Returns the units actually removed. */
function removeHoldClass(
  world: World,
  ctx: SystemContext,
  trader: Entity,
  ship: Entity | null,
  good: number,
  units: number,
): number {
  const cart = haulingCartOf(world, ctx, trader);
  let remaining = units;
  const held = world.tryGet(trader, Carrying);
  if (held !== undefined && held.amount > 0 && sameFoodClass(ctx, held.goodType, good)) {
    const take = Math.min(remaining, held.amount);
    shrinkCarry(world, trader, held, take);
    remaining -= take;
  }
  if (cart !== null && remaining > 0) {
    remaining -= removeVehicleClass(world, ctx, cart, good, remaining);
  }
  if (ship !== null && remaining > 0) {
    remaining -= removeVehicleClass(world, ctx, ship, good, remaining);
  }
  return units - remaining;
}

function removeVehicleClass(
  world: World,
  ctx: SystemContext,
  vehicle: Entity,
  good: number,
  units: number,
): number {
  const stock = world.get(vehicle, VehicleStock);
  let remaining = units;
  for (const [lineGood, line] of vehicleStockEntries(stock)) {
    if (remaining <= 0) break;
    if (line.current <= 0 || !sameFoodClass(ctx, lineGood, good)) continue;
    const take = Math.min(remaining, line.current);
    const moved = tradeVehicleStock(world, vehicle, ctx.content, lineGood, -take);
    remaining -= Math.max(0, -moved);
  }
  return units - remaining;
}

/** Add `units` of `good` to the trader's hold, near hold first, then the pinned ship's lines. */
function addExchangeGoods(
  world: World,
  ctx: SystemContext,
  trader: Entity,
  ship: Entity | null,
  good: number,
  units: number,
): boolean {
  const near = traderHoldOf(world, ctx, trader);
  let remaining = units;
  if (remaining > 0 && near.room > 0 && near.carries(good)) {
    const moved = moveThroughHold(world, ctx, trader, good, Math.min(remaining, near.room));
    remaining -= Math.max(0, moved);
  }
  if (remaining > 0 && ship !== null) {
    const moved = tradeVehicleStock(world, ship, ctx.content, good, remaining);
    remaining -= Math.max(0, moved);
  }
  return remaining === 0;
}

/**
 * Complete one atomic full exchange against a player's posted offer: the trader hands over the whole
 * `giveAmount` of its give good and takes the whole `takeAmount` of the offer's take good; the house's
 * stock loses the take good and gains the give good. Nothing moves unless every check holds. A
 * successful exchange consumes one exchange of the offer, records the goods traded and trains the
 * trader. The hold is the one the trade decisions read, the pinned ship's included on a sea route, and
 * the house's goods stop at its owner's storage minimum.
 */
function settlePlayerOfferExchange(
  world: World,
  ctx: SystemContext,
  trader: Entity,
  route: TradeRouteView,
  house: Entity,
  offered: TradeOffer,
): void {
  const current = activeOffer(world, ctx, trader, route);
  if (current === undefined || current.source !== 'player' || current.id !== offered.id) return;
  const { giveGood, giveAmount, takeGood, takeAmount } = current;
  const { hold, near, ship, shipHold } = exchangeHoldOf(world, ctx, trader);
  if (hold.capacity < Math.max(giveAmount, takeAmount)) return;
  if (hold.load - giveAmount + takeAmount > hold.capacity) return;
  const takenForm = edibleGoodFormOf(ctx.content, takeGood);
  if (!hold.carries(takenForm)) return;
  if (holdClassUnits(ctx, hold, giveGood) < giveAmount) return;
  const houseTake = stockOf(world, house, takeGood);
  if (houseTake < takeAmount) return;
  if (cappedByStorageMinimum(world, ctx, house, takeGood, houseTake) < takeAmount) return;
  if (roomFor(world, ctx, house, giveGood) < giveAmount) return;
  // Physical room after the swap, so nothing moves half way when the load is split with the ship.
  const fromNear = Math.min(giveAmount, holdClassUnits(ctx, near, giveGood));
  const fromShip = giveAmount - fromNear;
  if (fromShip > 0 && (shipHold === null || holdClassUnits(ctx, shipHold, giveGood) < fromShip)) {
    return;
  }
  const roomAfter = near.room + fromNear + (ship === null ? 0 : (shipHold?.room ?? 0) + fromShip);
  if (roomAfter < takeAmount) return;
  const removed = removeHoldClass(world, ctx, trader, ship, giveGood, giveAmount);
  if (removed !== giveAmount) return;
  if (!addExchangeGoods(world, ctx, trader, ship, takenForm, takeAmount)) return;
  setStockAmount(world, house, takeGood, stockOf(world, house, takeGood) - takeAmount);
  setStockAmount(world, house, giveGood, stockOf(world, house, giveGood) + giveAmount);
  consumePlayerTradeOffer(world, current.id);
  const player = ownerOf(world, trader);
  const partner = ownerOf(world, house);
  if (player !== undefined && partner !== undefined) {
    recordGoodsTraded(world, player, partner, takeAmount);
  }
  recordGoods(world, player, 'goodsTradedOut', giveGood, giveAmount);
  recordGoods(world, player, 'goodsTradedIn', takenForm, takeAmount);
  recordGoods(world, partner, 'goodsTradedOut', takeGood, takeAmount);
  recordGoods(world, partner, 'goodsTradedIn', giveGood, giveAmount);
  for (let unit = 0; unit < giveAmount; unit += 1) grantTradeExperience(world, ctx, trader);
}
