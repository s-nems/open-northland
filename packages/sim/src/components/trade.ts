import { MAP_TRADE_AGREEMENTS_MAX } from '@open-northland/data';
import { type DeepReadonly, defineComponent, type Entity, type World } from '../ecs/world.js';
import { defineWorldSingleton } from '../ecs/world-singleton.js';
import { Building } from './economy/infrastructure.js';
import { storeSharedWith } from './economy/store-sharing.js';
import { playerBit } from './match.js';
import { Position } from './movement.js';
import { MAX_PLAYERS, ownerOf } from './players/ownership.js';

/** A trader's route holds two houses (reading: the original's merchant data has two house slots). */
export const TRADE_ROUTE_HOUSES = 2;

/** The limit value that sets no limit: a mark whose `upTo` holds it fills the destination without a
 *  ceiling, one whose `keep` holds it leaves nothing behind. */
export const TRADE_LIMIT_NONE = 0;

/** Which offer a trader's route trades on: a map agreement or a player's posted offer. */
export interface TradeOfferChoice {
  readonly source: 'map' | 'player';
  readonly id: number;
}

/** The offer a route trades on, with the house it was chosen at. */
export interface TradeRouteOffer extends TradeOfferChoice {
  readonly house: Entity;
}

/** One trade offer a player posted at a finished storehouse, in the poster's view: the house gives
 *  `giveGood` of `giveAmount` and receives `takeGood` of `takeAmount`; `remaining` is null while
 *  unlimited, else the number of full exchanges left. */
export interface PlayerTradeOffer {
  readonly id: number;
  readonly house: Entity;
  readonly owner: number;
  readonly giveGood: number;
  readonly giveAmount: number;
  readonly takeGood: number;
  readonly takeAmount: number;
  remaining: number | null;
}

/** Most offers open in one match; the table is walked every tick. A guess, far above what a match posts. */
const PLAYER_TRADE_OFFERS_MAX = 256;

const playerTradeOfferTable = defineWorldSingleton<{
  nextId: number;
  offers: PlayerTradeOffer[];
}>('PlayerTradeOffers', 'economy', () => ({ nextId: 1, offers: [] }));

export function playerTradeOffers(world: World): DeepReadonly<PlayerTradeOffer[]> {
  return playerTradeOfferTable.read(world).offers;
}

export function addPlayerTradeOffer(
  world: World,
  offer: Omit<PlayerTradeOffer, 'id'>,
): PlayerTradeOffer | undefined {
  const table = playerTradeOfferTable.read(world);
  if (table.offers.length >= PLAYER_TRADE_OFFERS_MAX) return undefined;
  const id = table.nextId;
  playerTradeOfferTable.write(world, (live) => {
    live.offers.push({ ...offer, id });
    live.nextId = id + 1;
  });
  return { ...offer, id };
}

export function removePlayerTradeOffer(world: World, id: number): boolean {
  const offers = playerTradeOfferTable.read(world).offers;
  if (!offers.some((offer) => offer.id === id)) return false;
  playerTradeOfferTable.write(world, (live) => {
    live.offers = live.offers.filter((offer) => offer.id !== id);
  });
  return true;
}

export function removePlayerTradeOffers(world: World, ids: readonly number[]): void {
  if (ids.length === 0) return;
  const drop = new Set(ids);
  const offers = playerTradeOfferTable.read(world).offers;
  if (!offers.some((offer) => drop.has(offer.id))) return;
  playerTradeOfferTable.write(world, (live) => {
    live.offers = live.offers.filter((offer) => !drop.has(offer.id));
  });
}

/** One completed exchange against player offer `id`: a finite count falls by one and removes the offer
 *  at zero; an unlimited offer stays. */
export function consumePlayerTradeOffer(world: World, id: number): void {
  const offer = playerTradeOfferTable.read(world).offers.find((entry) => entry.id === id);
  if (offer === undefined) return;
  if (offer.remaining === null) return;
  if (offer.remaining <= 1) {
    removePlayerTradeOffer(world, id);
    return;
  }
  playerTradeOfferTable.write(world, (live) => {
    const found = live.offers.find((entry) => entry.id === id);
    if (found !== undefined && found.remaining !== null) found.remaining -= 1;
  });
}

export function sameTradeOfferChoice(a: TradeOfferChoice | null, b: TradeOfferChoice | null): boolean {
  return a === b || (a !== null && b !== null && a.source === b.source && a.id === b.id);
}

/** One good the player marked for import into a stop, with its two per-good limits in units. */
export interface TradeImportMark {
  readonly good: number;
  /** Units the destination stop is filled up to; {@link TRADE_LIMIT_NONE} means no ceiling. */
  readonly upTo: number;
  /** Units left untouched in the other stop when loading this good; {@link TRADE_LIMIT_NONE} keeps none. */
  readonly keep: number;
}

/** One stop of a trader's route. */
export interface TradeStop {
  /** Which of the route's {@link TRADE_ROUTE_HOUSES} slots the stop fills, from 0. */
  readonly slot: number;
  readonly house: Entity;
  /** The goods the player marked for import into this house, ascending by good. */
  imports: TradeImportMark[];
  /** An own storehouse stop that stands for its whole settlement, the storehouses and workshops its
   *  goods search reaches: it loads out of them, and its limits count their stock. What the route
   *  brings in still goes into the house. */
  settlement: boolean;
}

/** Whether `house` is a stop the exchange happens at: another player's house, but for a storehouse its
 *  owner opened to the trader's player, which the route plies like one of its own. Read off the live
 *  owners and sharing, since either can change mid-route; a house that is gone belongs to nobody. The
 *  house of a chosen player offer stays foreign even once shared, so goods carried for the exchange are
 *  never unloaded there for nothing. */
export function isForeignHouse(world: World, trader: Entity, house: Entity): boolean {
  if (!world.isAlive(house) || isOwnHouse(world, trader, house)) return false;
  return !isStoreLentTo(world, trader, house) || playerOfferHouseOf(world, trader) === house;
}

/** Whether `house`'s owner opened it to the trader's player. */
export function isStoreLentTo(world: World, trader: Entity, house: Entity): boolean {
  const player = ownerOf(world, trader);
  return player !== undefined && (storeSharedWith(world, house) & playerBit(player)) !== 0;
}

/** The house whose posted offer the trader's route chose, ended or not; undefined with none chosen. */
export function playerOfferHouseOf(world: World, trader: Entity): Entity | undefined {
  const offer = world.tryGet(trader, TradeRoute)?.offer;
  return offer?.source === 'player' ? offer.house : undefined;
}

/** Whether `house` stands and belongs to the trader's player, as only a stop standing for its settlement
 *  must. */
export function isOwnHouse(world: World, trader: Entity, house: Entity): boolean {
  return world.isAlive(house) && ownerOf(world, house) === ownerOf(world, trader);
}

/** The route's stop at another player's house, or undefined for a route between the trader's own houses. */
function foreignStopOf(
  world: World,
  trader: Entity,
  route: DeepReadonly<{ stops: TradeStop[] }>,
): DeepReadonly<TradeStop> | undefined {
  return route.stops.find((stop) => isForeignHouse(world, trader, stop.house));
}

/**
 * A trader's route: the two houses it plies between, the stop it is at, the agreement it trades on at
 * a foreign stop, and how far the current exchange has come. `given`/`received` count the units of the
 * agreement's goods handed over and taken at the foreign house since the last completed exchange
 * (reading of the merchant counters). The goods ride in the trader's hold, the hauling cart it pulls or its
 * hands (`systems/trade/hold.ts`), never on the route itself.
 */
export const TradeRoute = defineComponent<{
  stops: TradeStop[];
  /** Index into `stops` of the house the trader serves now, or -1 before the first stop. */
  current: number;
  /** The offer the route trades on at its foreign stop, or null while none is chosen. */
  offer: TradeRouteOffer | null;
  given: number;
  received: number;
  /** The player's limits on the agreement, in units: the give good the home stop keeps back, and the
   *  take good it is filled up to before no further batch starts ({@link TRADE_LIMIT_NONE}: no limit). */
  giveKeep: number;
  takeUpTo: number;
}>('TradeRoute', 'settlers');

export type TradeRouteState = NonNullable<(typeof TradeRoute)['__value']>;
export type TradeRouteView = DeepReadonly<TradeRouteState>;

export function tradeRouteOf(world: World, e: Entity): TradeRouteView | undefined {
  return world.tryGet(e, TradeRoute);
}

/** Ensure the trader carries a route record; a fresh one has no stops. */
function ensureTradeRoute(world: World, e: Entity): void {
  if (world.has(e, TradeRoute)) return;
  world.add(e, TradeRoute, {
    stops: [],
    current: -1,
    offer: null,
    given: 0,
    received: 0,
    giveKeep: TRADE_LIMIT_NONE,
    takeUpTo: TRADE_LIMIT_NONE,
  });
}

/**
 * Add a stop; refused for a house already on the route. The house takes the first free slot; on a full
 * route it takes the first slot's place (the original refuses a full route; this build replaces, owner's
 * choice), and the trader starts over from the first stop. A route trades with one foreign house at most:
 * another player's house takes the place of the foreign stop already on it. `stops` stays in slot order, so a full route
 * reads as `[first, second]`. The import flags of every stop are cleared, as the original does on any
 * route change.
 */
export function addTradeStop(world: World, e: Entity, house: Entity): boolean {
  ensureTradeRoute(world, e);
  dropFallenTradeStops(world, e);
  const route = world.get(e, TradeRoute);
  if (route.stops.some((s) => s.house === house)) return false;
  const foreignStop = isForeignHouse(world, e, house) ? foreignStopOf(world, e, route) : undefined;
  const live = world.mut(e, TradeRoute);
  let slot = 0;
  while (slot < TRADE_ROUTE_HOUSES && live.stops.some((s) => s.slot === slot)) slot++;
  if (foreignStop !== undefined) slot = foreignStop.slot;
  else if (slot === TRADE_ROUTE_HOUSES) slot = 0;
  const dropped = live.stops.find((s) => s.slot === slot);
  if (dropped !== undefined) {
    live.stops = live.stops.filter((s) => s !== dropped);
    if (isForeignHouse(world, e, dropped.house)) live.offer = null;
  }
  live.stops.push({ slot, house, imports: [], settlement: false });
  live.stops.sort((a, b) => a.slot - b.slot);
  for (const stop of live.stops) stop.imports = [];
  live.current = -1;
  live.given = 0;
  live.received = 0;
  return true;
}

/** Whether a stop's house still stands on the map, finished or a site. */
function houseStands(world: World, house: Entity): boolean {
  return world.isAlive(house) && world.has(house, Position) && world.has(house, Building);
}

/**
 * Drop every stop whose house fell, starting the route over; a route left with no foreign stop drops its
 * agreement. A house being upgraded stands and stays, as its workers keep their bindings.
 */
export function dropFallenTradeStops(world: World, e: Entity): void {
  const route = world.tryGet(e, TradeRoute);
  if (route === undefined || route.stops.every((stop) => houseStands(world, stop.house))) return;
  const live = world.mut(e, TradeRoute);
  live.stops = live.stops.filter((stop) => houseStands(world, stop.house));
  live.current = -1;
  live.given = 0;
  live.received = 0;
  if (foreignStopOf(world, e, live) === undefined) live.offer = null;
}

/** Remove `house` from the route; the stop index rewinds so the next plan starts from the first stop. */
export function removeTradeStop(world: World, e: Entity, house: Entity): boolean {
  const route = world.tryGet(e, TradeRoute);
  if (route === undefined || !route.stops.some((s) => s.house === house)) return false;
  const live = world.mut(e, TradeRoute);
  live.stops = live.stops.filter((s) => s.house !== house);
  for (const stop of live.stops) stop.imports = [];
  live.current = -1;
  if (foreignStopOf(world, e, live) === undefined) live.offer = null;
  live.given = 0;
  live.received = 0;
  return true;
}

/** Mark or clear one import; refused on a route with a foreign stop, where the agreement alone decides
 *  what moves. A new mark sets no limit. */
export function setTradeImport(world: World, e: Entity, house: Entity, good: number, on: boolean): boolean {
  const index = domesticStopIndex(world, e, house);
  if (index < 0) return false;
  const has = world.get(e, TradeRoute).stops[index]?.imports.some((mark) => mark.good === good) ?? false;
  if (has === on) return true;
  const stop = world.mut(e, TradeRoute).stops[index];
  if (stop === undefined) return false;
  stop.imports = on
    ? [...stop.imports, { good, upTo: TRADE_LIMIT_NONE, keep: TRADE_LIMIT_NONE }].sort(
        (a, b) => a.good - b.good,
      )
    : stop.imports.filter((mark) => mark.good !== good);
  return true;
}

/** Set the two limits of an existing import mark; refused without that mark or for a limit that is no
 *  non-negative whole number of units. */
export function setTradeImportLimits(
  world: World,
  e: Entity,
  house: Entity,
  good: number,
  upTo: number,
  keep: number,
): boolean {
  if (!isUnitCount(upTo) || !isUnitCount(keep)) return false;
  const index = domesticStopIndex(world, e, house);
  if (index < 0) return false;
  const marks = world.get(e, TradeRoute).stops[index]?.imports ?? [];
  const at = marks.findIndex((mark) => mark.good === good);
  const current = marks[at];
  if (current === undefined) return false;
  if (current.upTo === upTo && current.keep === keep) return true;
  const stop = world.mut(e, TradeRoute).stops[index];
  if (stop === undefined) return false;
  stop.imports = stop.imports.map((mark, i) => (i === at ? { good, upTo, keep } : mark));
  return true;
}

function isUnitCount(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

/** The index of `house` among the route's stops, or -1 when it is none or the route has a foreign stop. */
function domesticStopIndex(world: World, e: Entity, house: Entity): number {
  const route = world.tryGet(e, TradeRoute);
  if (route === undefined || foreignStopOf(world, e, route) !== undefined) return -1;
  return route.stops.findIndex((s) => s.house === house);
}

export function clearTradeImports(world: World, e: Entity): void {
  const route = world.tryGet(e, TradeRoute);
  if (route === undefined || route.stops.every((s) => s.imports.length === 0)) return;
  const live = world.mut(e, TradeRoute);
  for (const stop of live.stops) stop.imports = [];
}

/** Another offer trades other goods, so the limits set on the previous one start over. */
export function setTradeOffer(world: World, e: Entity, offer: TradeRouteOffer | null): void {
  const route = world.tryGet(e, TradeRoute);
  if (route === undefined || sameTradeOfferChoice(route.offer, offer)) return;
  const live = world.mut(e, TradeRoute);
  live.offer = offer === null ? null : { ...offer };
  live.given = 0;
  live.received = 0;
  live.giveKeep = TRADE_LIMIT_NONE;
  live.takeUpTo = TRADE_LIMIT_NONE;
}

/** Set the chosen offer's two limits; refused on a route with no offer or for a limit that is no
 *  non-negative whole number of units. */
export function setTradeAgreementLimits(
  world: World,
  e: Entity,
  giveKeep: number,
  takeUpTo: number,
): boolean {
  const route = world.tryGet(e, TradeRoute);
  if (route === undefined || route.offer === null || !isUnitCount(giveKeep) || !isUnitCount(takeUpTo)) {
    return false;
  }
  if (route.giveKeep === giveKeep && route.takeUpTo === takeUpTo) return true;
  const live = world.mut(e, TradeRoute);
  live.giveKeep = giveKeep;
  live.takeUpTo = takeUpTo;
  return true;
}

/** Turn an own stop's settlement flag on or off; the caller checks the house is a storehouse. Refused
 *  for a foreign stop, and turning it on is refused while the other own stop carries the flag and
 *  `sharesSettlement` finds the two settlements share a house: the trader would only shuttle the same
 *  goods between its storehouses. */
export function setTradeSettlement(
  world: World,
  e: Entity,
  house: Entity,
  on: boolean,
  sharesSettlement: (other: Entity) => boolean,
): boolean {
  const route = world.tryGet(e, TradeRoute);
  const index = route?.stops.findIndex((stop) => stop.house === house) ?? -1;
  const stop = route?.stops[index];
  if (route === undefined || stop === undefined || !isOwnHouse(world, e, house)) return false;
  if (stop.settlement === on) return true;
  const refuses = (other: DeepReadonly<TradeStop>): boolean =>
    other !== stop && other.settlement && isOwnHouse(world, e, other.house) && sharesSettlement(other.house);
  if (on && route.stops.some(refuses)) return false;
  const live = world.mut(e, TradeRoute).stops[index];
  if (live === undefined) return false;
  live.settlement = on;
  return true;
}

/** One `tradeagreement` row of a map: at the houses stamped with `missionId`, hand over `giveAmount`
 *  of `giveGood` and receive `takeAmount` of `takeGood`. */
export interface TradeAgreement {
  readonly missionId: number;
  readonly giveGood: number;
  readonly giveAmount: number;
  readonly takeGood: number;
  readonly takeAmount: number;
}

/** The map's agreement table in authored order; an index into it is what a trader's route names. */
const agreementTable = defineWorldSingleton<{ agreements: TradeAgreement[] }>(
  'TradeAgreements',
  'economy',
  () => ({
    agreements: [],
  }),
);

export function tradeAgreements(world: World): DeepReadonly<TradeAgreement[]> {
  return agreementTable.read(world).agreements;
}

/** Register one agreement; a non-positive amount is refused (the exchange could never complete) and a
 *  row past the table's limit is dropped, as the original drops it. */
export function addTradeAgreement(world: World, agreement: TradeAgreement): boolean {
  if (agreement.giveAmount <= 0 || agreement.takeAmount <= 0) return false;
  if (agreementTable.read(world).agreements.length >= MAP_TRADE_AGREEMENTS_MAX) return false;
  agreementTable.write(world, (table) => {
    table.agreements.push({ ...agreement });
  });
  return true;
}

/** What each player has traded with each other player, the tally `NumberOfGoodsTraded` and the diplomacy
 *  window read. Original behavior (byte-level): one per unit of the agreement's take good a trader carries
 *  from the partner's house to its cart, keyed by the trader's player and the house's; the goods it hands
 *  over count nowhere. Approximation: counted as the unit lands in the trader's hold, not as the carry starts. */
const tradeLedger = defineWorldSingleton<{
  /** `player * MAX_PLAYERS + partner` -> units the player's traders received from the partner's houses. */
  received: Map<number, number>;
}>('TradeLedger', 'players', () => ({ received: new Map() }));

function ledgerKey(player: number, partner: number): number {
  return player * MAX_PLAYERS + partner;
}

export function goodsTradedWith(world: World, player: number, partner: number): number {
  return tradeLedger.read(world).received.get(ledgerKey(player, partner)) ?? 0;
}

export function recordGoodsTraded(world: World, player: number, partner: number, units: number): void {
  if (units <= 0) return;
  tradeLedger.write(world, (ledger) => {
    const key = ledgerKey(player, partner);
    ledger.received.set(key, (ledger.received.get(key) ?? 0) + units);
  });
}
