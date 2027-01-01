import {
  Building,
  Carrying,
  dropFallenTradeStops,
  isForeignHouse,
  isStoreLentTo,
  ownerOf,
  Position,
  playerOfferHouseOf,
  Rider,
  removeTradeStop,
  Settler,
  Stockpile,
  sameSideAs,
  setTradeOffer,
  TRADE_LIMIT_NONE,
  TRADE_ROUTE_HOUSES,
  type TradeImportMark,
  TradeRoute,
  type TradeRouteView,
  TradeShip,
  type TradeStop,
  VehicleStock,
  vehicleLoad,
} from '../../components/index.js';
import { contentIndex } from '../../core/content-index.js';
import { ONE } from '../../core/fixed.js';
import type { DeepReadonly, Entity, World } from '../../ecs/world.js';
import { type HalfCellNode, hexDistance, nodeOfPosition } from '../../nav/halfcell.js';
import type { NodeId, TerrainGraph } from '../../nav/terrain/index.js';
import type { ContentContext, SystemContext } from '../context.js';
import { interactionNode, vehicleAnchor } from '../footprint/index.js';
import { interactionNodeId } from '../footprint/interaction.js';
import { countsAsOwnStock, roomFor, stockOf, typeStoresGood } from '../missions/stock.js';
import { atomicDuration } from '../readviews/animations.js';
import { edibleGoodFormOf } from '../readviews/food.js';
import { isTraderJob } from '../readviews/jobs.js';
import {
  atOrWalk,
  cartStandOrCell,
  collectAtomicOf,
  PILEUP_ATOMIC_ID,
  startAtomic,
  startCartHalt,
  startRefillWait,
} from '../settlers/atomics/start.js';
import { fetchAtCart, fetchHaulingCart, stowAtCart } from '../settlers/drives/economy/hauling-cart.js';
import type { PlannerContext } from '../settlers/planner/context.js';
import { QUALIFIES } from '../settlers/targets/cell-index.js';
import { interactionCell, unclaimedStockOf } from '../settlers/targets/index.js';
import {
  cappedByStorageMinimum,
  LendableTally,
  storageLendable,
} from '../settlers/targets/stores/storage-reserve.js';
import { isUnreachableGoal, unreachableGoals } from '../settlers/unreachable-goals.js';
import { navigationLimitFor, rankFromNode } from '../signposts/index.js';
import { settlementReachAt } from '../signposts/settlement-reach.js';
import type { RankFrom } from '../spatial/walk-rank.js';
import {
  isShareableStoreType,
  keepsOwnStock,
  lowestStockedGood,
  mayFetchGoodFrom,
  type SupplyTally,
} from '../stores/index.js';
import {
  carriesBetweenCartAndDoor,
  haulingCartLiftTicks,
  parkHaulingCart,
} from '../vehicles/hauling-cart.js';
import { activeOffer, offersAt, type TradeOffer } from './agreements.js';
import { planCrossing, planShipOrder, seaLegOf, takeStopAtHand } from './ferry.js';
import { sameFoodClass } from './goods.js';
import {
  cartStands,
  type FerryHold,
  NO_HELPERS,
  TRADE_CART_HOUSE_DISTANCE,
  type TraderHold,
  traderHoldOf,
} from './hold.js';
import { isSettlementAnchor, settlementHouses, standsForSettlement } from './settlement.js';
import { type HoldingBandOf, type SettlementGround, settlementGround } from './settlement-ground.js';
import { routeCrossesSea, stopContinent } from './ship.js';

/** A unit the trader moves at a stop: loaded out of `from` or unloaded into `into`, the stop's house or
 *  a house of its settlement. */
type StopWork =
  | { readonly kind: 'load'; readonly good: number; readonly from: Entity }
  | { readonly kind: 'unload'; readonly good: number; readonly into: Entity };

type NextStop = { readonly kind: 'next' };

/** What the trader does next at its current stop. */
type TradeAction = StopWork | NextStop | { readonly kind: 'wait' };

const NEXT: NextStop = { kind: 'next' };
const WAIT: TradeAction = { kind: 'wait' };

/** The stop the trader loads at, with what choosing a source there reads. `exclude` is the other stop's
 *  house, which a settlement never loads out of. `countsSettlement` and `otherCountsSettlement` say
 *  whether this stop and the other one stand for their settlements in this decision; `members` and
 *  `grounds` hold the settlement houses and ground read so far, by anchor and good, so one decision reads
 *  each settlement once per good. */
interface LoadScope {
  readonly world: World;
  readonly ctx: SystemContext;
  readonly terrain: TerrainGraph;
  readonly trader: Entity;
  readonly hold: TraderHold;
  readonly stop: DeepReadonly<TradeStop>;
  readonly exclude: Entity;
  readonly countsSettlement: boolean;
  readonly otherCountsSettlement: boolean;
  readonly supply: SupplyTally;
  readonly holding: HoldingBandOf;
  /** The stores with room for a good, which a settlement stop's full house spills into. */
  readonly sinks: HoldingBandOf;
  members: Map<string, readonly Entity[]> | undefined;
  grounds: Map<string, SettlementGround> | undefined;
}

/**
 * TRADER - a trader with a valid route works it on foot, a unit in its hands a trip, or with the hauling
 * cart it pulls as its tool: at each stop it stands the cart within {@link TRADE_CART_HOUSE_DISTANCE} of
 * the door, unloads what the stop takes and loads what the other stop wants, then takes the cart up and
 * walks it over. Between the player's own houses the import marks decide what moves; at a foreign house
 * the chosen agreement does, give first, then take. A trader with fewer than two standing houses, a
 * foreign stop with no valid agreement, or a seat on a vehicle is left to the rungs below; so is a unit in
 * its hands that neither own stop takes, which the delivery rung banks elsewhere. Original
 * behavior of the trader's job, except that the original's trader commands its cart and idles without
 * one (owner's choice). The trader carries every unit between the house and the cart, lifting
 * it at the cart and handing it over inside the house (original behavior; the lift at the cart lasts
 * what the cart's kind sets, a named addition). A route across the sea with a pinned ship goes by that ship (`ferry.ts`), and a
 * pinned ship holding the player's order takes its trader off everything else.
 */
export function planTrader(plan: PlannerContext): boolean {
  const { world, ctx, entity: e } = plan;
  if (!isTraderJob(ctx.content, plan.jobType) || world.has(e, Rider)) return false;
  if (planShipOrder(plan, waitWithLoad)) return true;
  if (!world.has(e, TradeRoute) || !routeStandsFinished(world, ctx, e)) return false;
  if (world.get(e, TradeRoute).current < 0) world.mut(e, TradeRoute).current = 0;
  releaseLentOfferHouse(plan);
  takeStopAtHand(plan);
  const current = world.get(e, TradeRoute);
  const stop = current.stops[current.current];
  const other = current.stops[1 - current.current];
  if (stop === undefined || other === undefined) return false;

  const hold = traderHoldOf(world, ctx, e);
  // A unit in the hands of a trader with a cart is on its way between the cart and a door; one the cart
  // has no line for, or one held with the cart in hand, goes to the delivery rung first.
  const inHand = hold.cart === null ? undefined : world.tryGet(e, Carrying);
  if (inHand !== undefined && (!cartStands(world, hold) || !hold.carries(inHand.goodType))) return false;
  const leg = seaLegOf(plan, current);
  if (leg !== null) {
    const here = (held: TraderHold): LoadScope => loadScope(plan, held, stop, other);
    return planCrossing(plan, leg, hold, {
      decide: (held) => decide(here(held), current, held, other),
      setsOut: (held) => setsOutForOtherStop(plan, held, stop, other),
      sailsWithoutLoad: (held) => sailsWithoutLoad(plan, held, current, stop, other),
      work: (near, action) => workStop(plan, near, action),
      wait: (near) => waitWithLoad(plan, near),
    });
  }
  const action = decide(loadScope(plan, hold, stop, other), current, hold, other);
  if (routeCrossesSea(world, ctx, plan.terrain, e)) {
    // No ship is pinned to the crossing: what the hold carries for this island's stop still lands, but
    // nothing is loaded for a stop no walk reaches, and the trader idles.
    const onIsland = stopContinent(world, ctx, plan.terrain, stop) === plan.terrain.componentOf(plan.here);
    if (onIsland && action.kind === 'unload') return workStop(plan, hold, action);
    return stowAtCart(plan);
  }
  switch (action.kind) {
    case 'wait':
      return waitWithLoad(plan, hold);
    case 'load':
    case 'unload':
      return workStop(plan, hold, action);
    case 'next':
      break;
  }
  if (!isForeignHouse(world, e, stop.house) && !isForeignHouse(world, e, other.house)) {
    // Original behavior: an own stop with nothing to move hands the turn to the other one, and the trader
    // sets out only once that stop has a unit to load or unload.
    const there = decideDomestic(loadScope(plan, hold, other, stop), hold, stop);
    // With nothing to move at either stop, a unit still in its hands goes back into the cart.
    if (there.kind === 'next') return stowAtCart(plan);
    world.mut(e, TradeRoute).current = 1 - current.current;
    return workStop(plan, hold, there);
  }
  // The cart goes along: one standing at this stop is taken up before the trader sets out, a unit still
  // in its hands set into it first.
  if (cartStands(world, hold)) return stowAtCart(plan) || fetchHaulingCart(plan);
  if (failedToReach(plan, other.house)) return waitWithLoad(plan, hold);
  world.mut(e, TradeRoute).current = 1 - current.current;
  walkTo(plan, other.house, () => {});
  return true;
}

/** Whether a stop done with its work hands over to the other stop now: an own route once work waits
 *  there, a foreign route at once. */
function setsOutForOtherStop(
  plan: PlannerContext,
  hold: TraderHold,
  stop: DeepReadonly<TradeStop>,
  other: DeepReadonly<TradeStop>,
): boolean {
  const { world, entity: e } = plan;
  if (isForeignHouse(world, e, stop.house) || isForeignHouse(world, e, other.house)) return true;
  // The helpers work this stop; the question is about the other one.
  const there = { ...hold, helpers: NO_HELPERS };
  return decideDomestic(loadScope(plan, there, other, stop), there, stop).kind !== 'next';
}

/** Whether a trader called to sail leaves what it could still load behind: on an own route once work waits
 *  at the other stop, on a foreign one once the goods of an exchange are aboard. What a foreign house still
 *  owes is never left. */
function sailsWithoutLoad(
  plan: PlannerContext,
  hold: TraderHold,
  route: TradeRouteView,
  stop: DeepReadonly<TradeStop>,
  other: DeepReadonly<TradeStop>,
): boolean {
  const { world, ctx, entity: e } = plan;
  if (isForeignHouse(world, e, stop.house)) return false;
  if (!isForeignHouse(world, e, other.house)) return setsOutForOtherStop(plan, hold, stop, other);
  const offer = activeOffer(world, ctx, e, route);
  return offer !== undefined && exchangeAboard(ctx, hold, offer);
}

function loadScope(
  plan: PlannerContext,
  hold: TraderHold,
  stop: DeepReadonly<TradeStop>,
  other: DeepReadonly<TradeStop>,
): LoadScope {
  return scopeAt(plan, plan.entity, hold, stop, other);
}

function scopeAt(
  plan: PlannerContext,
  trader: Entity,
  hold: TraderHold,
  stop: DeepReadonly<TradeStop>,
  other: DeepReadonly<TradeStop>,
): LoadScope {
  const { world, ctx, terrain, supply, targets } = plan;
  return {
    world,
    ctx,
    terrain,
    supply,
    holding: (good) => targets.bands.holding(good),
    sinks: (good) => targets.bands.sinksFor(good, true),
    trader,
    hold,
    stop,
    exclude: other.house,
    countsSettlement: countsSettlement(world, ctx, terrain, trader, stop),
    otherCountsSettlement: countsSettlement(world, ctx, terrain, trader, other),
    members: undefined,
    grounds: undefined,
  };
}

/** Whether `at` stands for its settlement in this decision; a stop without the flag reads nothing. */
function countsSettlement(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  trader: Entity,
  at: DeepReadonly<TradeStop>,
): boolean {
  if (!at.settlement) return false;
  const stops = world.get(trader, TradeRoute).stops;
  const index = stops.findIndex((s) => s.house === at.house);
  return standsForSettlement(world, ctx, terrain, trader, stops, index);
}

/** Move one unit at the house it moves at: a cart standing away from that house is taken up first, one
 *  in hand is stood beside it on arrival. With the cart at a house the unit goes through the trader's
 *  hands ({@link carryToDoor}). */
function workStop(plan: PlannerContext, hold: TraderHold, work: StopWork): boolean {
  const { world, ctx, entity: e } = plan;
  const house = work.kind === 'load' ? work.from : work.into;
  if (cartStands(world, hold) && !holdNearHouse(world, ctx, e, hold, house)) return fetchHaulingCart(plan);
  if (failedToReach(plan, house)) return waitWithLoad(plan, hold);
  if (hold.cart !== null && carriesBetweenCartAndDoor(world, house))
    return carryToDoor(plan, hold, work, house);
  walkTo(plan, house, () => {
    parkHaulingCart(world, ctx, e);
    if (work.kind === 'load') {
      const atomicId = collectAtomicOf(world, ctx, house);
      startAtomic(
        world,
        e,
        atomicId,
        { kind: 'tradeLoad', from: house, goodType: work.good },
        haulingCartLiftTicks(world, ctx.content, e, atomicDuration(ctx.content, plan.identity, atomicId)),
        house,
        atomicDuration(ctx.content, plan.identity, atomicId),
      );
      return;
    }
    startAtomic(
      world,
      e,
      PILEUP_ATOMIC_ID,
      { kind: 'tradeUnload', store: work.into, goodType: work.good },
      haulingCartLiftTicks(
        world,
        ctx.content,
        e,
        atomicDuration(ctx.content, plan.identity, PILEUP_ATOMIC_ID),
      ),
      work.into,
      atomicDuration(ctx.content, plan.identity, PILEUP_ATOMIC_ID),
    );
  });
  return true;
}

/**
 * One step of a unit's trip between the standing cart and `house`'s door. Unloading, the trader lifts the
 * unit out of the cart, walks to the door and hands it over inside; loading, it takes the unit inside,
 * walks to the cart and sets it in. A unit in its hands that this work does not unload goes into the
 * cart first. The hand-over inside lasts its clip, the lift at the cart what the cart's kind sets.
 */
function carryToDoor(plan: PlannerContext, hold: TraderHold, work: StopWork, house: Entity): boolean {
  const { world, ctx, entity: e } = plan;
  if (!cartStands(world, hold)) {
    const { terrain, here } = plan;
    const stand = cartStandOrCell(plan, house, interactionCell(world, ctx, terrain, house, here));
    atOrWalk(world, e, here, stand, () => startCartHalt(world, e, null));
    return true;
  }
  const inHand = world.tryGet(e, Carrying);
  if (work.kind === 'load') {
    if (inHand !== undefined) return stowAtCart(plan);
    const atomicId = collectAtomicOf(world, ctx, house);
    walkTo(plan, house, () =>
      startAtomic(
        world,
        e,
        atomicId,
        { kind: 'tradeLoad', from: house, goodType: work.good },
        atomicDuration(ctx.content, plan.identity, atomicId),
        house,
      ),
    );
    return true;
  }
  if (inHand === undefined) return fetchAtCart(plan, work.good);
  if (inHand.goodType !== work.good) return stowAtCart(plan);
  walkTo(plan, house, () =>
    startAtomic(
      world,
      e,
      PILEUP_ATOMIC_ID,
      { kind: 'tradeUnload', store: house, goodType: work.good },
      atomicDuration(ctx.content, plan.identity, PILEUP_ATOMIC_ID),
      house,
    ),
  );
  return true;
}

/** A trader waiting at a stop with route goods in its hands keeps them there through the wait, which the
 *  delivery rung below would otherwise carry off to a store; one with a cart sets a unit it carries into
 *  it, and with free hands, or its goods in the cart, is left to the rungs below. */
function waitWithLoad(plan: PlannerContext, hold: TraderHold): boolean {
  if (hold.cart !== null) return stowAtCart(plan);
  if (hold.load <= 0) return false;
  startRefillWait(plan.world, plan.ctx, plan.entity);
  return true;
}

/** The node the trader works `house` from: its door, or a ground pile's own node. */
function houseDoor(world: World, ctx: SystemContext, house: Entity): HalfCellNode | null {
  const door = interactionNode(world, ctx, house);
  if (door !== null) return { hx: door.x, hy: door.y };
  const pile = world.has(house, Building) ? undefined : world.tryGet(house, Position);
  return pile === undefined ? null : nodeOfPosition(pile.x, pile.y);
}

/** Where the trader's hold is: the standing cart's anchor, else the trader's own node. */
function holdPoint(world: World, trader: Entity, hold: TraderHold): HalfCellNode | null {
  if (hold.cart !== null && cartStands(world, hold)) return vehicleAnchor(world, hold.cart);
  const pos = world.tryGet(trader, Position);
  return pos === undefined ? null : nodeOfPosition(pos.x, pos.y);
}

/** Whether the trader's hold is within {@link TRADE_CART_HOUSE_DISTANCE} steps of the house's door. */
function holdNearHouse(
  world: World,
  ctx: SystemContext,
  trader: Entity,
  hold: TraderHold,
  house: Entity,
): boolean {
  const at = holdPoint(world, trader, hold);
  const door = houseDoor(world, ctx, house);
  return at !== null && door !== null && hexDistance(at, door) <= TRADE_CART_HOUSE_DISTANCE;
}

/** Whether a walk to the house's work cell failed lately: the trader waits out its failed-goal memo
 *  there rather than searching the same path again on every stranded retry. */
function failedToReach(plan: PlannerContext, house: Entity): boolean {
  const { world, ctx, terrain, entity: e, here } = plan;
  return isUnreachableGoal(
    unreachableGoals(world, ctx, e),
    interactionCell(world, ctx, terrain, house, here),
  );
}

function walkTo(plan: PlannerContext, house: Entity, start: () => void): void {
  const { world, ctx, terrain, entity: e, here } = plan;
  atOrWalk(world, e, here, interactionCell(world, ctx, terrain, house, here), start);
}

/** Once the last goods carried on a player's offer are home, a house its owner has since shared becomes
 *  an ordinary lent stop: the choice that kept it foreign is dropped. */
function releaseLentOfferHouse(plan: PlannerContext): void {
  const { world, ctx, terrain, entity: e } = plan;
  const house = playerOfferHouseOf(world, e);
  if (house === undefined || !isStoreLentTo(world, e, house)) return;
  // A route on one shore leaves the pinned ship's hold alone.
  const ship = routeCrossesSea(world, ctx, terrain, e) ? world.tryGet(e, TradeShip)?.vehicle : undefined;
  const afloat = ship === undefined ? undefined : world.tryGet(ship, VehicleStock);
  if (traderHoldOf(world, ctx, e).load > 0 || (afloat !== undefined && vehicleLoad(afloat) > 0)) return;
  setTradeOffer(world, e, null);
}

/** Drop the stops at another player's storehouse that trades on nothing: one its owner closed to the
 *  trader's player again, or one that offers neither a map agreement nor a posted player offer. Left on
 *  the route it would hold the trader waiting for an offer no one makes. The house of a chosen player
 *  offer stays when the offer ends, so the trader carries its hold back home; a closed home stop beside
 *  it goes whatever it offers, since a route trades with one foreign house at most. */
function dropClosedTradeStops(world: World, ctx: ContentContext, e: Entity): void {
  const offerHouse = playerOfferHouseOf(world, e);
  const closed = world
    .get(e, TradeRoute)
    .stops.filter(
      (stop) =>
        stop.house !== offerHouse &&
        isForeignHouse(world, e, stop.house) &&
        isShareableStoreType(ctx, world.get(stop.house, Building).buildingType) &&
        (offerHouse !== undefined || offersAt(world, stop.house).length === 0),
    );
  for (const stop of closed) removeTradeStop(world, e, stop.house);
}

/** Drop the stops whose house fell and the ones closed to the trader; reports whether a full route of finished houses is left to work. A
 *  house being upgraded holds the trader until it stands finished again. */
export function routeStandsFinished(world: World, ctx: ContentContext, e: Entity): boolean {
  dropFallenTradeStops(world, e);
  dropClosedTradeStops(world, ctx, e);
  const { stops } = world.get(e, TradeRoute);
  return (
    stops.length === TRADE_ROUTE_HOUSES &&
    stops.every((stop) => world.get(stop.house, Building).built === ONE)
  );
}

function decide(
  scope: LoadScope,
  route: TradeRouteView,
  hold: TraderHold,
  other: DeepReadonly<TradeStop>,
): TradeAction {
  const { world, ctx, trader, stop } = scope;
  const foreign = isForeignHouse(world, trader, stop.house);
  if (!foreign && !isForeignHouse(world, trader, other.house)) return decideDomestic(scope, hold, other);
  const offer = activeOffer(world, ctx, trader, route);
  if (offer === undefined)
    return carryHomeWhileNoAgreement(scope, hold, foreign, route.offer?.source === 'player');
  if (offer.source === 'player') {
    return foreign
      ? decidePlayerExchange(world, ctx, hold, stop.house, offer)
      : decidePlayerPreparation(scope, hold, offer);
  }
  return foreign
    ? decideExchange(world, ctx, trader, route, hold, stop.house, offer)
    : decidePreparation(scope, route, hold, offer);
}

/**
 * A route whose map agreement does not hold waits for it, its goods kept aboard a cart. A trader on
 * foot brings what its hands hold home first, so the unit is not held through the wait; a chosen player
 * offer that ended or was withdrawn brings its cart load home as well.
 */
function carryHomeWhileNoAgreement(
  scope: LoadScope,
  hold: TraderHold,
  foreign: boolean,
  bringCartHome: boolean,
): TradeAction {
  if (hold.entries.length === 0 || (hold.cart !== null && !bringCartHome)) return WAIT;
  if (foreign) return NEXT;
  for (const [good] of hold.entries) {
    const unload = unloadAtHome(scope, good);
    if (unload !== null) return unload;
  }
  return WAIT;
}

/**
 * Whether the hold is too small for one whole exchange, the give goods out or the take goods back (the
 * hands; a small cart against a large agreement): the trader then shuttles the exchange over several
 * trips, the route's `given` and `received` carrying it from one to the next (owner's choice; the
 * original's trader waits for room it never gets).
 */
function shuttles(hold: TraderHold, offer: TradeOffer): boolean {
  return hold.capacity < Math.max(offer.giveAmount, offer.takeAmount);
}

/** Whether the hold has the give goods of one exchange aboard, or any of them for a {@link shuttles} hold. */
function exchangeAboard(ctx: ContentContext, hold: TraderHold, offer: TradeOffer): boolean {
  return aboardOfClass(ctx, hold, offer.giveGood) >= (shuttles(hold, offer) ? 1 : offer.giveAmount);
}

/**
 * At the player's own house before a foreign trip: clear the hold of everything but the give good into
 * the house, then load give goods while the hold has room for the whole exchange and the house (or its
 * settlement) has spare; leave once a batch is aboard. Original behavior (reading): the room test keeps
 * space for the take goods every aboard batch will bring back. A {@link shuttles} hold loads what the
 * exchange still lacks as far as it fits, and leaves empty while take goods are still owed. The player's
 * two limits are this build's own (owner's choice): the give goods load only above `giveKeep`, and no
 * batch starts once the take goods at home plus what the batches aboard bring back reach `takeUpTo`.
 * What a full home cannot take waits aboard, and no batch starts while home has no room for the take good.
 * Every limit counts what a pinned ship's helpers have under way.
 */
function decidePreparation(
  scope: LoadScope,
  route: TradeRouteView,
  hold: TraderHold,
  agreement: TradeOffer,
): TradeAction {
  const { world, ctx, stop } = scope;
  const strays = hold.entries.filter(([good]) => !sameFoodClass(ctx, good, agreement.giveGood));
  for (const [good] of strays) {
    const unload = unloadAtHome(scope, good);
    if (unload !== null) return unload;
  }
  // Goods home cannot take wait aboard until it can.
  if (strays.length > 0) return WAIT;
  const aboard = aboardOfClass(ctx, hold, agreement.giveGood);
  const shuttle = shuttles(hold, agreement);
  if (shuttle && route.given >= agreement.giveAmount) return NEXT;
  const give = Math.max(1, agreement.giveAmount);
  const extra = Math.max(0, agreement.takeAmount - agreement.giveAmount);
  const batchesAboard = Math.floor(aboard / give);
  const toCompleteBatch = give - (aboard % give);
  const fits = shuttle
    ? hold.room > 0 && route.given + aboard < agreement.giveAmount
    : (batchesAboard + 1) * extra + toCompleteBatch <= hold.room;
  const startsBatch = shuttle ? route.given + aboard === 0 : aboard % give === 0;
  const filled =
    startsBatch &&
    ((route.takeUpTo !== TRADE_LIMIT_NONE &&
      homeStockOf(scope, agreement.takeGood) +
        hold.helpers.toHouse(agreement.takeGood) +
        batchesAboard * agreement.takeAmount >=
        route.takeUpTo) ||
      unloadAtHome(scope, edibleGoodFormOf(ctx.content, agreement.takeGood)) === null);
  if (fits && !filled && !keepsOwnStock(world, ctx, stop.house, agreement.giveGood)) {
    const source = loadSourceOf(
      scope,
      agreement.giveGood,
      route.giveKeep + hold.helpers.toLift(agreement.giveGood),
    );
    if (source !== undefined && hold.carries(source.good)) return { kind: 'load', ...source };
  }
  return exchangeAboard(ctx, hold, agreement) ? NEXT : WAIT;
}

/**
 * At the foreign house: hand the give goods over one by one, then take the agreed goods aboard, then
 * start over while another batch is aboard; go home when the hold runs out or fills up. A
 * {@link shuttles} hold hands over whatever give goods it holds. The map's agreement itself takes and
 * pays each unit, whatever the house holds or has shelves for (`hold.ts`), so nothing here waits on the
 * house; an offer paid out of a house's stock would need that check here as well as there. A hold that
 * cannot carry the take good would hand the give goods over for nothing: with only give goods aboard
 * the trader waits there, with anything else aboard it carries that home first.
 */
function decideExchange(
  world: World,
  ctx: SystemContext,
  trader: Entity,
  route: TradeRouteView,
  hold: TraderHold,
  house: Entity,
  agreement: TradeOffer,
): TradeAction {
  const aboard = aboardOfClass(ctx, hold, agreement.giveGood);
  const batch = shuttles(hold, agreement) ? 1 : agreement.giveAmount;
  const taken = edibleGoodFormOf(ctx.content, agreement.takeGood);
  if (route.given < agreement.giveAmount) {
    if (aboard + route.given < Math.min(batch + route.given, agreement.giveAmount)) return NEXT;
    if (!hold.carries(taken)) {
      const otherAboard = hold.entries.some(([good]) => !sameFoodClass(ctx, good, agreement.giveGood));
      return otherAboard ? NEXT : WAIT;
    }
    // The hold keeps a dish as its edible, so the unit handed over is whichever aboard good the
    // agreement's give good matches.
    const giving = hold.entries.find(([good]) => sameFoodClass(ctx, good, agreement.giveGood));
    if (giving === undefined) return NEXT;
    return { kind: 'unload', good: giving[0], into: house };
  }
  if (route.received < agreement.takeAmount) {
    if (hold.room <= 0) return NEXT;
    if (!hold.carries(taken)) {
      resetExchange(world, trader);
      return NEXT;
    }
    return { kind: 'load', good: agreement.takeGood, from: house };
  }
  resetExchange(world, trader);
  return aboard >= batch
    ? decideExchange(world, ctx, trader, world.get(trader, TradeRoute), hold, house, agreement)
    : NEXT;
}

/** At the player's own house before a trip to a posted offer: clear everything but the give good into
 *  the house, return any give good above the offer's amount, then load the whole `giveAmount` once the
 *  hold can carry both sides of the exchange and the home store can take the whole returned amount.
 *  A surplus home has no room for goes along while the swap fits beside it. No shuttling, partial
 *  exchange or hidden reserve: the swap is atomic. */
function decidePlayerPreparation(scope: LoadScope, hold: TraderHold, offer: TradeOffer): TradeAction {
  const { world, ctx, stop } = scope;
  const strays = hold.entries.filter(([good]) => !sameFoodClass(ctx, good, offer.giveGood));
  for (const [good] of strays) {
    const unload = unloadAtHome(scope, good);
    if (unload !== null) return unload;
  }
  if (strays.length > 0) return WAIT;
  const need = offer.giveAmount;
  if (hold.capacity < Math.max(need, offer.takeAmount)) return WAIT;
  const taken = edibleGoodFormOf(ctx.content, offer.takeGood);
  if (!hold.carries(taken)) return WAIT;
  const aboard = aboardOfClass(ctx, hold, offer.giveGood);
  if (aboard > need) {
    const giving = hold.entries.find(([good]) => sameFoodClass(ctx, good, offer.giveGood));
    const unload = giving === undefined ? null : unloadAtHome(scope, giving[0]);
    if (unload !== null) return unload;
    if (!swapFits(hold, offer)) return WAIT;
  }
  if (!homeRoomFor(scope, taken, offer.takeAmount + hold.helpers.toHouse(taken))) return WAIT;
  if (aboard >= need) return NEXT;
  if (hold.room <= 0 || keepsOwnStock(world, ctx, stop.house, offer.giveGood)) return WAIT;
  const source = loadSourceOf(scope, offer.giveGood, hold.helpers.toLift(offer.giveGood));
  if (source !== undefined && hold.carries(source.good)) return { kind: 'load', ...source };
  return WAIT;
}

/** Whether the hold takes the offer's goods in place of the ones handed over, whatever else is aboard. */
function swapFits(hold: TraderHold, offer: TradeOffer): boolean {
  return hold.load - offer.giveAmount + offer.takeAmount <= hold.capacity;
}

/** At the foreign house: hand the whole exchange over in one atomic completion when the hold carries
 *  the offer's give amount, the house holds every take unit above its owner's storage minimum and has
 *  room for the give units. A hold with strays, or with a surplus the taken goods do not fit beside,
 *  goes home first; one short of give goods goes home to fetch them. */
function decidePlayerExchange(
  world: World,
  ctx: SystemContext,
  hold: TraderHold,
  house: Entity,
  offer: TradeOffer,
): TradeAction {
  const need = offer.giveAmount;
  if (hold.capacity < Math.max(need, offer.takeAmount)) return WAIT;
  const strays = hold.entries.some(([good]) => !sameFoodClass(ctx, good, offer.giveGood));
  if (strays) return NEXT;
  const aboard = aboardOfClass(ctx, hold, offer.giveGood);
  if (aboard < need || !swapFits(hold, offer)) return NEXT;
  if (!hold.carries(edibleGoodFormOf(ctx.content, offer.takeGood))) return WAIT;
  const houseTake = stockOf(world, house, offer.takeGood);
  if (houseTake < offer.takeAmount) return WAIT;
  if (cappedByStorageMinimum(world, ctx, house, offer.takeGood, houseTake) < offer.takeAmount) {
    return WAIT;
  }
  if (roomFor(world, ctx, house, offer.giveGood) < need) return WAIT;
  const giving = hold.entries.find(([good]) => sameFoodClass(ctx, good, offer.giveGood));
  if (giving === undefined) return NEXT;
  return { kind: 'unload', good: giving[0], into: house };
}

/** The units aboard that answer for `good`: the good itself, or a dish's edible form of its class. */
function aboardOfClass(ctx: ContentContext, hold: TraderHold, good: number): number {
  let total = 0;
  for (const [aboard, amount] of hold.entries) if (sameFoodClass(ctx, aboard, good)) total += amount;
  return total;
}

function resetExchange(world: World, trader: Entity): void {
  const live = world.mut(trader, TradeRoute);
  live.given = 0;
  live.received = 0;
}

/**
 * Between the player's own houses the import marks decide what moves (original behavior, except where
 * noted):
 * - A good marked at this stop and not at the other is unloaded here; one marked at the other stop only
 *   stays aboard for it; one neither stop marks is unloaded at the first stop that stores it.
 * - A good marked at the other stop only is loaded while this stop has a spare unit and the other has
 *   room for it beside what is aboard.
 * - A good both stops mark is balanced: it is loaded while this stop holds more than the other plus
 *   what is aboard, and unloaded while the other stop holds more (score `(here - there - aboard) / 2`).
 * - A mark limits the flow into its own stop: nothing is unloaded there once the stop holds `upTo`
 *   units, nothing is loaded for it once its stock plus what is aboard reaches `upTo`, and loading for
 *   it leaves `keep` units in the other stop, each counting what a pinned ship's helpers have under way.
 *   A balanced good is two such flows, each limited by the mark at the stop it flows into.
 *   Approximation: `keep` stands in for the original's per-house minimum stock setting, and the `upTo`
 *   ceiling is this build's own addition (owner's choice).
 * - A stop standing for its settlement (our own extension) loads out of the whole settlement, and its
 *   stock in every rule above is the settlement's, the goods lying loose on its ground included (owner
 *   ruling); what it takes in goes into its house, and once that is full into the settlement's
 *   nearest storehouse with room ({@link storeTaking}).
 * - A good no store of the stop takes stays aboard: a full store stops the flow into it (owner ruling).
 * - With no mark on either stop nothing moves. The original then balances every good; this build waits
 *   for the player's marks instead (owner's choice).
 * Food is never taken out of a home. Approximations: the original ranks candidates by the houses'
 * request counters, which this build does not keep, so the emptiest mark loads first ({@link loadOrder});
 * and it keeps "home enhancer" goods out of a home, a good class the content does not flag.
 */
function decideDomestic(
  scope: LoadScope,
  hold: TraderHold,
  other: DeepReadonly<TradeStop>,
): StopWork | NextStop {
  const { world, ctx, stop } = scope;
  const markOf = (at: DeepReadonly<TradeStop>, good: number): TradeImportMark | undefined => {
    const edible = edibleGoodFormOf(ctx.content, good);
    return at.imports.find((mark) => mark.good === good || mark.good === edible);
  };
  const hereType = world.get(stop.house, Building).buildingType;
  const { helpers } = hold;

  for (const [good, aboard] of hold.entries) {
    const slot = storableFormAt(world, ctx, stop.house, good);
    const coming = helpers.toHouse(good);
    if (slot === undefined) continue;
    const wantedHere = markOf(stop, good);
    const wantedThere = markOf(other, good);
    if (wantedThere !== undefined && wantedHere === undefined) continue;
    const held =
      (wantedHere !== undefined && scope.countsSettlement
        ? homeStockOf(scope, good)
        : stockOf(world, stop.house, slot)) + coming;
    if (wantedHere !== undefined && reachesCeiling(wantedHere, held)) continue;
    if (wantedHere !== undefined && wantedThere !== undefined) {
      const there = storableFormAt(world, ctx, other.house, good);
      const shortfall = (there === undefined ? 0 : otherStockOf(scope, other, good)) - held;
      if (there !== undefined && Math.floor((aboard + shortfall) / 2) <= 0) continue;
    }
    const into = storeTaking(scope, stop.house, scope.exclude, scope.countsSettlement, good, coming);
    if (into !== null) return { kind: 'unload', good, into };
  }

  if (hold.room <= 0) return NEXT;
  for (const candidate of loadOrder(scope, hold, other, ownGoodsOf(ctx, hereType), markOf)) {
    const { good, carried, mark: wantedThere, filled } = candidate;
    // An open mark has no ceiling to reach.
    if (filled !== null && reachesCeiling(wantedThere, filled)) continue;
    const leaving = helpers.toLift(carried);
    if (markOf(stop, good) !== undefined) {
      const bound = filled ?? otherStockOf(scope, other, carried) + candidate.aboard;
      if (scope.countsSettlement) {
        // A balanced good weighs the two settlements, so the load may come out of any of this one's houses.
        if (Math.floor((homeStockOf(scope, good) - leaving - bound) / 2) <= 0) continue;
        const source = loadSourceOf(scope, good, wantedThere.keep + leaving);
        if (source !== undefined) return { kind: 'load', ...source };
        continue;
      }
      if (spareOf(world, ctx, stop.house, good) - wantedThere.keep - leaving <= 0) continue;
      if (Math.floor((stockOf(world, stop.house, good) - leaving - bound) / 2) <= 0) continue;
      return { kind: 'load', good, from: stop.house };
    }
    const source = loadSourceOf(scope, good, wantedThere.keep + leaving);
    if (source !== undefined) return { kind: 'load', ...source };
  }
  return NEXT;
}

/**
 * What a helper of `trader`'s pinned ship moves at `stop`, an own house, or null. Only goods aboard the ship
 * are its to unload: what lies in the trader's cart is the trader's to move. Before a foreign trip the cart's
 * goods still count toward the exchange, so a load is decided over the whole hold.
 */
export function decideForHelper(
  plan: PlannerContext,
  trader: Entity,
  hold: FerryHold,
  stop: DeepReadonly<TradeStop>,
  other: DeepReadonly<TradeStop>,
): StopWork | null {
  const { world } = plan;
  const route = world.get(trader, TradeRoute);
  const decideOver = (held: TraderHold): TradeAction =>
    decide(scopeAt(plan, trader, held, stop, other), route, held, other);
  const inShip = decideOver({ ...hold, entries: hold.entries.filter(([good]) => hold.liftable(good) > 0) });
  if (inShip.kind === 'unload') return inShip;
  const action = isForeignHouse(world, trader, other.house) ? decideOver(hold) : inShip;
  return action.kind === 'load' ? action : null;
}

/** A house to load one unit of a good out of, and the form it holds the good in. */
interface LoadSource {
  readonly from: Entity;
  readonly good: number;
}

/**
 * Where the stop loads a unit of `good` while `keep` units stay at home: out of the stop's house while it
 * spares one, else, at a settlement stop, out of the settlement house nearest the hold that spares one
 * (ties by id), skipping houses the trader failed to reach. A settlement keeps `keep` summed over its
 * houses, and a house the hold already stands at goes first, so a unit dropped into the storehouse
 * meanwhile does not call the trader back from a settlement house it is still emptying. Undefined when
 * nothing may leave.
 */
function loadSourceOf(scope: LoadScope, good: number, keep: number): LoadSource | undefined {
  const { world, ctx, terrain, trader, hold, stop } = scope;
  const homeSpare = spareOf(world, ctx, stop.house, good);
  const homeForm = stockedFormAt(world, ctx, stop.house, good);
  const fromHome = homeForm === undefined ? undefined : { from: stop.house, good: homeForm };
  if (!scope.countsSettlement) return homeSpare - keep >= 1 ? fromHome : undefined;
  const atHome = holdNearHouse(world, ctx, trader, hold, stop.house);
  if (homeSpare - keep >= 1 && atHome) return fromHome;
  const members = membersOf(scope, stop.house, scope.exclude, good);
  const settlementSpare = new LendableTally(world, ctx);
  tallyStock(world, ctx, settlementSpare, stop.house, good);
  for (const house of members) tallyStock(world, ctx, settlementSpare, house, good);
  const ground = groundOf(scope, stop.house, good);
  // A ground pile holds no storehouse stock, so no storage minimum binds it.
  if (settlementSpare.total() + ground.units() - keep < 1) return undefined;
  if (homeSpare >= 1 && atHome) return fromHome;
  const anchor = holdPoint(world, trader, hold);
  const failed = unreachableGoals(world, ctx, trader);
  const reachable = (source: Entity): HalfCellNode | null => {
    const door = houseDoor(world, ctx, source);
    return door === null || isUnreachableGoal(failed, terrain.nodeAtClamped(door.hx, door.hy)) ? null : door;
  };
  let best: { readonly house: Entity; readonly distance: number } | undefined;
  // Houses, then ground piles, each ascending by id, so a later source wins only when strictly nearer.
  for (const house of members) {
    const door = spareOf(world, ctx, house, good) < 1 ? null : reachable(house);
    if (door === null) continue;
    const distance = anchor === null ? 0 : hexDistance(anchor, door);
    if (best === undefined || distance < best.distance) best = { house, distance };
  }
  const { piles, nodes } = ground;
  for (let i = 0; i < piles.length; i++) {
    const pile = piles[i] as Entity;
    const at = { hx: nodes[2 * i] as number, hy: nodes[2 * i + 1] as number };
    const distance = anchor === null ? 0 : hexDistance(anchor, at);
    // The distance first: the spare and the failed-goal memo are read only for a pile that would win.
    if (best !== undefined && distance >= best.distance) continue;
    if (pileSpareOf(scope, pile, good) < 1 || reachable(pile) === null) continue;
    best = { house: pile, distance };
  }
  const form = best === undefined ? undefined : sourceFormAt(world, ctx, best.house, good);
  const fromMember = best === undefined || form === undefined ? undefined : { from: best.house, good: form };
  if (best !== undefined && best.distance <= TRADE_CART_HOUSE_DISTANCE) return fromMember;
  return homeSpare >= 1 ? fromHome : fromMember;
}

/** The units of `good` the stop holds at home: in its house, plus its settlement's houses at a stop
 *  standing for its settlement. */
function homeStockOf(scope: LoadScope, good: number): number {
  return stockOfStop(scope, scope.stop.house, scope.exclude, scope.countsSettlement, good);
}

/** {@link homeStockOf} of the route's other stop, whose settlement leaves this stop's house out. */
function otherStockOf(scope: LoadScope, other: DeepReadonly<TradeStop>, good: number): number {
  return stockOfStop(scope, other.house, scope.stop.house, scope.otherCountsSettlement, good);
}

function stockOfStop(
  scope: LoadScope,
  house: Entity,
  exclude: Entity,
  wholeSettlement: boolean,
  good: number,
): number {
  const { world, ctx } = scope;
  const held = (at: Entity, form: number | undefined): number =>
    form === undefined ? 0 : stockOf(world, at, form);
  let total = held(house, storableFormAt(world, ctx, house, good));
  if (!wholeSettlement) return total;
  for (const member of membersOf(scope, house, exclude, good)) {
    total += held(member, stockedFormAt(world, ctx, member, good));
  }
  return total + groundOf(scope, house, good).units();
}

/** {@link settlementHouses} of `anchor` for `good`, walked once per decision. */
function membersOf(scope: LoadScope, anchor: Entity, exclude: Entity, good: number): readonly Entity[] {
  const key = `${anchor}:${good}`;
  scope.members ??= new Map();
  let members = scope.members.get(key);
  if (members === undefined) {
    const { world, ctx, terrain, trader, holding } = scope;
    members = settlementHouses(world, ctx, terrain, trader, anchor, exclude, good, holding);
    scope.members.set(key, members);
  }
  return members;
}

/** {@link settlementGround} of `anchor` for `good`, read once per decision. */
function groundOf(scope: LoadScope, anchor: Entity, good: number): SettlementGround {
  const key = `${anchor}:${good}`;
  scope.grounds ??= new Map();
  let ground = scope.grounds.get(key);
  if (ground === undefined) {
    const { world, ctx, terrain, trader, holding } = scope;
    ground = settlementGround(world, ctx, terrain, trader, anchor, good, holding);
    scope.grounds.set(key, ground);
  }
  return ground;
}

/** Whether `units` in (or bound for) a mark's stop reach the mark's `upTo` ceiling. */
function reachesCeiling(mark: DeepReadonly<TradeImportMark>, units: number): boolean {
  return mark.upTo !== TRADE_LIMIT_NONE && units >= mark.upTo;
}

/**
 * The store a unit of `good` for the stop at `house` goes into: the house while it has room past the
 * `pending` units bound for it, else, at a stop standing for its settlement, the nearest to the house's
 * door of the player's own storehouses in the settlement with that room too, `exclude` (the other stop's
 * house) and those the trader failed to reach left out. Null with none: the unit stays aboard, as a full store never sends goods onto
 * the ground (owner ruling).
 */
function storeTaking(
  scope: LoadScope,
  house: Entity,
  exclude: Entity,
  settlementWide: boolean,
  good: number,
  pending: number,
): Entity | null {
  const { world, ctx, terrain, trader } = scope;
  if (ownRoomFor(scope, house, good) - pending > 0) return house;
  if (!settlementWide) return null;
  const player = ownerOf(world, trader);
  const door = interactionNodeId(world, ctx, terrain, house);
  if (player === undefined || door === null) return null;
  const reach = settlementReachAt(world, ctx.content, terrain, player, door);
  const failed = unreachableGoals(world, ctx, trader);
  const storehouse = (e: Entity) =>
    spillRoomIn(scope, player, house, exclude, e, good) - pending > 0 ? QUALIFIES : null;
  const rank = traderRankFrom(world, ctx, terrain, trader, player, door);
  const veto = (cell: NodeId): boolean => isUnreachableGoal(failed, cell);
  const nearest = scope.sinks(good).nearest(door, rank, storehouse, reach, veto, sameSideAs(world, player));
  return nearest?.entity ?? null;
}

/** The room `house` itself has for `good`; zero without a slot for it. */
function ownRoomFor(scope: LoadScope, house: Entity, good: number): number {
  const slot = storableFormAt(scope.world, scope.ctx, house, good);
  return slot === undefined ? 0 : roomFor(scope.world, scope.ctx, house, slot);
}

/** The room for `good` in `store` as one that `house`, once full, spills into: another storehouse of
 *  `player`'s that is not the route's other stop; zero for any other. */
function spillRoomIn(
  scope: LoadScope,
  player: number,
  house: Entity,
  exclude: Entity,
  store: Entity,
  good: number,
): number {
  const { world, ctx } = scope;
  if (store === house || store === exclude || ownerOf(world, store) !== player) return 0;
  return isSettlementAnchor(world, ctx, store) ? ownRoomFor(scope, store, good) : 0;
}

/** What `trader`, of `player`, ranks the stores round a stop's `door` from: its walk from the door, or the
 *  door, by distance, for a trader nothing confines. */
function traderRankFrom(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  trader: Entity,
  player: number,
  door: NodeId,
): RankFrom {
  if (navigationLimitFor(world, ctx.content, terrain, trader) === null) return door;
  const jobType = world.tryGet(trader, Settler)?.jobType ?? null;
  return rankFromNode(world, ctx.content, terrain, jobType, player, door);
}

/** Unloading `good` at the stop's own house, into the store {@link storeTaking} names past the units helpers
 *  bring there; null with none. */
function unloadAtHome(scope: LoadScope, good: number): StopWork | null {
  const coming = scope.hold.helpers.toHouse(good);
  const into = storeTaking(scope, scope.stop.house, scope.exclude, scope.countsSettlement, good, coming);
  return into === null ? null : { kind: 'unload', good, into };
}

/** Whether the stores {@link storeTaking} unloads into at this stop have room for `units` of `good`
 *  between them: a posted offer's whole returned amount must fit before the trader sets out. */
function homeRoomFor(scope: LoadScope, good: number, units: number): boolean {
  const { world, ctx, terrain, trader, stop, exclude } = scope;
  let room = ownRoomFor(scope, stop.house, good);
  if (room >= units || !scope.countsSettlement) return room >= units;
  const player = ownerOf(world, trader);
  const door = interactionNodeId(world, ctx, terrain, stop.house);
  if (player === undefined || door === null) return false;
  const reach = settlementReachAt(world, ctx.content, terrain, player, door);
  const failed = unreachableGoals(world, ctx, trader);
  scope.sinks(good).forEachDoorIn(reach.bounds, (store) => {
    const spill = spillRoomIn(scope, player, stop.house, exclude, store, good);
    const at = spill > 0 ? interactionNodeId(world, ctx, terrain, store) : null;
    if (at !== null && reach.allowsNode(at) && !isUnreachableGoal(failed, at)) room += spill;
  });
  return room >= units;
}

/** The goods a house type counts as its own stock, ascending: what a trader may take out of it. */
function ownGoodsOf(ctx: ContentContext, buildingType: number): number[] {
  const stored = contentIndex(ctx.content).storedGoodsByBuilding.get(buildingType);
  if (stored === undefined) return [];
  return [...stored].filter((good) => countsAsOwnStock(ctx, buildingType, good)).sort((a, b) => a - b);
}

/** A good the stop may load for the other: its mark there, the form the hold carries, the units of that
 *  aboard, and for a mark with a ceiling the other stop's stock plus those units (null for an open mark). */
interface LoadCandidate {
  readonly good: number;
  readonly carried: number;
  readonly mark: DeepReadonly<TradeImportMark>;
  readonly aboard: number;
  readonly filled: number | null;
  /** The mark's ceiling as the rank's denominator, one for an open mark. */
  readonly of: number;
}

/**
 * The goods marked at `other` among `goods` that the hold carries and the other stop has a slot and room
 * for, the emptiest mark first: by the other stop's stock plus what is aboard over the mark's `upTo`, a mark
 * with no ceiling counting as empty; then the fewest aboard, then the lowest id. So a site's lack outranks
 * a full larder's top-up, and one plentiful good does not fill every trip while another marked good waits
 * (our own rule, as the emptiest workshop input is fetched first). The cheap checks come first, so the
 * other stop's stock is read only for a good that may still load.
 */
function loadOrder(
  scope: LoadScope,
  hold: TraderHold,
  other: DeepReadonly<TradeStop>,
  goods: readonly number[],
  markOf: (at: DeepReadonly<TradeStop>, good: number) => DeepReadonly<TradeImportMark> | undefined,
): LoadCandidate[] {
  const { world, ctx, stop } = scope;
  const ranked: LoadCandidate[] = [];
  for (const good of goods) {
    const mark = markOf(other, good);
    if (mark === undefined || keepsOwnStock(world, ctx, stop.house, good)) continue;
    const carried = edibleGoodFormOf(ctx.content, good);
    if (!hold.carries(carried)) continue;
    if (storableFormAt(world, ctx, other.house, carried) === undefined) continue;
    const aboard = hold.amount(carried);
    if (storeTaking(scope, other.house, stop.house, scope.otherCountsSettlement, carried, aboard) === null)
      continue;
    const open = mark.upTo === TRADE_LIMIT_NONE;
    const filled = open ? null : otherStockOf(scope, other, carried) + aboard;
    ranked.push({ good, carried, mark, aboard, filled, of: open ? 1 : Math.max(1, mark.upTo) });
  }
  // Fill fractions compared by cross-multiplication, so the rank stays in integers.
  ranked.sort(
    (a, b) => (a.filled ?? 0) * b.of - (b.filled ?? 0) * a.of || a.aboard - b.aboard || a.good - b.good,
  );
  return ranked;
}

/** The units of `good` a house can give up: its own stock, none of it while its recipe consumes the
 *  good (the reserve it runs on), and no more than its owner's storage minimum lets go. Approximation of
 *  the original's per-house minimum stock setting. */
function spareOf(world: World, ctx: SystemContext, house: Entity, good: number): number {
  const stocked = fetchableFormAt(world, ctx, house, good);
  if (stocked === undefined) return 0;
  return Math.min(stockOf(world, house, stocked), storageLendable(world, ctx, house, stocked));
}

/** Adds a house's stock of `good` to a settlement's tally, which caps it by the owner's minimum once
 *  across the owner's storehouses rather than once per house as {@link spareOf} does. */
function tallyStock(
  world: World,
  ctx: SystemContext,
  tally: LendableTally,
  house: Entity,
  good: number,
): void {
  const stocked = fetchableFormAt(world, ctx, house, good);
  if (stocked !== undefined) tally.add(house, stocked, stockOf(world, house, stocked));
}

/** The units of `good` a ground pile lends the trader: what no walker claimed there. */
function pileSpareOf(scope: LoadScope, pile: Entity, good: number): number {
  const form = sourceFormAt(scope.world, scope.ctx, pile, good);
  return form === undefined ? 0 : unclaimedStockOf(scope.world, scope.ctx, scope.supply, pile, form);
}

/** {@link stockedFormAt} of a house; of a ground pile, the lowest good of `good`'s class it holds. */
function sourceFormAt(world: World, ctx: ContentContext, source: Entity, good: number): number | undefined {
  if (world.has(source, Building)) return stockedFormAt(world, ctx, source, good);
  const stock = world.tryGet(source, Stockpile);
  return stock === undefined
    ? undefined
    : (lowestStockedGood(stock, (g) => sameFoodClass(ctx, g, good)) ?? undefined);
}

/** {@link stockedFormAt} when the house may give that form up at all. */
function fetchableFormAt(world: World, ctx: SystemContext, house: Entity, good: number): number | undefined {
  const stocked = stockedFormAt(world, ctx, house, good);
  return stocked !== undefined && mayFetchGoodFrom(world, ctx, house, stocked) ? stocked : undefined;
}

/** The good a house answers a request for `good` with out of its own stock: the good itself, else the
 *  first dish of its edible class the house makes (a bakery gives bread for `food_simple`). */
function stockedFormAt(world: World, ctx: ContentContext, house: Entity, good: number): number | undefined {
  const type = world.get(house, Building).buildingType;
  if (countsAsOwnStock(ctx, type, good)) return good;
  const index = contentIndex(ctx.content);
  const stored = index.storedGoodsByBuilding.get(type);
  if (stored === undefined) return undefined;
  for (const candidate of [...stored].sort((a, b) => a - b)) {
    if (countsAsOwnStock(ctx, type, candidate) && sameFoodClass(ctx, candidate, good)) return candidate;
  }
  return undefined;
}

/** The slot a house takes `good` into, on any of its shelves, inputs included; undefined with none. */
export function storableFormAt(
  world: World,
  ctx: ContentContext,
  house: Entity,
  good: number,
): number | undefined {
  const type = world.get(house, Building).buildingType;
  if (typeStoresGood(ctx, type, good)) return good;
  const edible = edibleGoodFormOf(ctx.content, good);
  return edible !== good && typeStoresGood(ctx, type, edible) ? edible : undefined;
}
