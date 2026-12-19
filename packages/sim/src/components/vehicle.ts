import type { MapNode } from '@open-northland/data';
import type { Command } from '../core/commands/index.js';
import { type DeepReadonly, defineComponent, type Entity, type World } from '../ecs/world.js';
import type { HalfCellNode } from '../nav/halfcell.js';
import type { AiOrderOrigin } from './ai/order.js';
import { Position, type RouteLegs, WALK_DIRECTION, type WalkDirection } from './movement.js';

/** The tasks the original's vehicle window shows, in its numbering 0..6. */
export const VEHICLE_TASKS = [
  'none',
  'docks',
  'attacks',
  'waitsForHuman',
  'waitsForAnimal',
  'interrupted',
  'boardsShip',
] as const;
export type VehicleTask = (typeof VEHICLE_TASKS)[number];

/** The facing a fresh vehicle takes. Approximation: neither `setvehicle` nor a yard authors one. */
export const VEHICLE_SPAWN_FACING: WalkDirection = WALK_DIRECTION.E;

/** A siege vehicle's stances, the original's 1 attack / 2 defence / 3 hold; a fresh vehicle holds. */
export const VEHICLE_STANCES = ['attack', 'defence', 'hold'] as const;
export type VehicleStance = (typeof VEHICLE_STANCES)[number];

/** What a vehicle's weapon is aimed at: a unit, house or vehicle it tracks, or a map point. */
export type VehicleAttackTarget =
  | { readonly kind: 'entity'; readonly entity: Entity }
  | { readonly kind: 'ground'; readonly hx: number; readonly hy: number };

/**
 * A vehicle's standing attack: `ordered` is a player's `attackWithVehicle`, kept until the target is
 * gone; an auto-acquired one is re-judged every scan.
 */
export interface VehicleAttack {
  target: VehicleAttackTarget;
  ordered: boolean;
}

/**
 * An attack-move: a siege vehicle drives to `goal` in the attack stance, fights what its scan finds on
 * the way, then drives on. `restUntil` is the tick before which it drives without scanning, set when a
 * chase could not reach its find. `behindFight` holds a march ordered while the vehicle was shooting:
 * it fights on under its own stance, and the march starts once it holds no target.
 * Null under every other order.
 */
export interface VehicleMarch {
  goal: HalfCellNode;
  restUntil: number;
  behindFight: boolean;
}

/** One occupied slot: who holds it, and whether the rider is aboard (off the map) rather than still
 *  walking to the door. */
export interface VehicleSeat {
  entity: Entity;
  inside: boolean;
}

/**
 * A cart, ship or catapult: one movable entity class, as in the original. Beside it ride `Position`
 * (the anchor node), `Health` (the type's pool), `VehicleStock`, `Owner` and an optional
 * `MissionObjectId`. `passengers` is `passengerSlots + 1` long with the commander in the last slot;
 * `vehicles` is `vehicleSlots` long. A null slot is free.
 */
export const Vehicle = defineComponent<{
  vehicleType: number;
  tribe: number;
  task: VehicleTask;
  /** One of the eight walk headings, N and S included, which the drawn frames cover. Deviation (owner's
   *  choice): the original steers a vehicle through the six map-point directions only and shows its
   *  N/S frames mid-turn. */
  facing: WalkDirection;
  /** A ship lying at a shore; its door is then `mooring`, the shore point it docked at. A ship under
   *  the `docks` task carries the point it sails toward here before it moors. */
  moored: boolean;
  mooring: HalfCellNode | null;
  /** A cart whose draught animal has arrived: it took its type's `transformVehicleType` and never
   *  recruits again. */
  harnessed: boolean;
  /** The ship carrying this vehicle, or null while it stands on the map. */
  carrier: Entity | null;
  /** The posted carrier or trader this cart is the hauling cart of ({@link HaulingCart}), set from the order so
   *  nobody else takes or boards it meanwhile, or the trader this ship is pinned to ({@link TradeShip});
   *  null for a vehicle nobody holds. */
  hauler: Entity | null;
  passengers: (VehicleSeat | null)[];
  vehicles: (VehicleSeat | null)[];
  /** The point an order holds while the vehicle boards its crew, a goto under `waitsForHuman` or a
   *  dock under `docks`; the drive starts once everyone is inside. */
  heldGoal: HalfCellNode | null;
  /** The dock node a held dock order names for the ship to lie at, or null for its ring's first. */
  heldDock: HalfCellNode | null;
  stance: VehicleStance;
  /** The position a holding or defending siege vehicle scans around: where it stood when its stance was
   *  set or its last goto ended. A chase, ordered or scanned, leaves it behind (original behavior).
   *  Approximation: the original's goto writes its goal as the drive starts; whether its stance order
   *  writes it is not read. */
  guard: HalfCellNode | null;
  attack: VehicleAttack | null;
  /** The tick the attack clip under way began, null between clips: the shot's release and the clip's end
   *  are ticks counted from it, so nothing writes the vehicle each tick. It stands apart from `attack`
   *  because the clip is the weapon's only reload: a new order or a lost target must not restart it.
   *  Approximation: a goto starts at once, the rest of the clip a reload without its frames, though the
   *  clip is not interruptible. */
  attackClipStart: number | null;
  march: VehicleMarch | null;
}>('Vehicle', 'movement');

/** The vehicle order kinds a Shift-click may line up behind a vehicle's current order; each carries
 *  `queued`. */
export const QUEUEABLE_VEHICLE_ORDER_KINDS = [
  'moveVehicle',
  'dockVehicle',
  'attackWithVehicle',
  'loadIntoVehicle',
  'unloadPeople',
] as const;

export type QueueableVehicleOrderCommand = Extract<
  Command,
  { kind: (typeof QUEUEABLE_VEHICLE_ORDER_KINDS)[number] }
>;

export type QueuedVehicleOrder = QueueableVehicleOrderCommand & { readonly aiOrder?: AiOrderOrigin };

/**
 * The orders a vehicle carries out one after another once its current order is done, oldest first;
 * `vehicleOrderQueueSystem` starts the next, at most `ORDER_QUEUE_LIMIT` waiting. Any other order to the
 * vehicle drops them, and so does a hand-over (`owner` as a settler's `OrderQueue` keeps it). Named
 * addition, the vehicle twin of a settler's `OrderQueue`.
 */
export const VehicleOrderQueue = defineComponent<{ orders: QueuedVehicleOrder[]; owner: number }>(
  'VehicleOrderQueue',
  'movement',
);

/** A vehicle's march along a route a map script sent it on ({@link RouteLegs}), each leg its goto to the
 *  next point. Any other order to the vehicle ends it ({@link supersedeVehicleOrders}). */
export const VehicleRouteMarch = defineComponent<RouteLegs>('VehicleRouteMarch', 'movement', {
  simOnly: true,
});

/** The route a vehicle drove to its end on a march that stays there: a line that sends it along again
 *  leaves it there. Any other order to the vehicle drops it. */
export const VehicleRouteDriven = defineComponent<{ points: MapNode[] }>('VehicleRouteDriven', 'movement', {
  simOnly: true,
});

/** Where `ship` lies moored, or null. */
export function mooringOf(world: World, ship: Entity): DeepReadonly<HalfCellNode> | null {
  const state = world.tryGet(ship, Vehicle);
  return state?.moored === true ? state.mooring : null;
}

/** Drop the drives `e` queued behind its current order. */
export function dropVehicleOrderQueue(world: World, e: Entity): void {
  world.remove(e, VehicleOrderQueue);
}

/** Drop every standing order that would drive `e` on later: its queued drives and its route march, with
 *  the end of a route it drove. Every vehicle order that takes it at once does; a march's own leg order
 *  puts the march back. */
export function supersedeVehicleOrders(world: World, e: Entity): void {
  dropVehicleOrderQueue(world, e);
  world.remove(e, VehicleRouteMarch);
  world.remove(e, VehicleRouteDriven);
}

/** A script's detach taken while the rider's ship lay at sea, carried out the moment the ship moors;
 *  `to` is the point a walk line of the same pass then sends the rider to, or null for none. */
export interface RiderLeaving {
  to: HalfCellNode | null;
}

/**
 * A settler attached to a vehicle, from the attach order until it is detached. The seat it holds says
 * whether it is inside; `boarding` is the vehicle's request to step in, which the rider answers on the
 * door node, and `leaving` a held {@link RiderLeaving}, null while none holds. An aboard rider has no
 * `Position`: it stands nowhere on the map until it is set down.
 */
export const Rider = defineComponent<{ vehicle: Entity; boarding: boolean; leaving: RiderLeaving | null }>(
  'Rider',
  'movement',
);

/**
 * A lift a carrier makes with its hauling cart standing beside it, one lift a unit the way a trader loads
 * its cart: units off `from`'s shelf or heap into the hold, or the hold's units of one good onto
 * `store`'s shelf.
 */
export type HaulingLift =
  | {
      readonly kind: 'load';
      readonly from: Entity;
      readonly goodType: number;
      /** Units still to lift: the lift ends at zero, short of the room, so a workshop input fetch stops
       *  at the slot's shortfall. */
      readonly units: number;
    }
  | {
      readonly kind: 'unload';
      readonly store: Entity;
      readonly goodType: number;
      /** The store refused a unit of the good: this lift is over, another good may follow at the door. */
      readonly refused: boolean;
    };

/**
 * A posted carrier's or a trader's hauling cart (named addition, owner's choice; the original's carrier
 * only ever serves a cart's hold from outside, and its trader commands the cart): the cart it pulls on its
 * hauls or its route, its lifts filling the cart's hold instead of its hands. `taken`, the cart leaves the
 * map (no `Position`) and travels with the puller, a carrier's load riding as its `Carrying` and a
 * trader's staying in the hold; `parked`, the puller has set it down for a `lift` beside a heap or a
 * shelf, a trader's stop or a break and comes back for it; neither from the order until the first take,
 * the puller walking to the cart where the order found it.
 */
export const HaulingCart = defineComponent<{
  vehicle: Entity;
  taken: boolean;
  parked: boolean;
  lift: HaulingLift | null;
}>('HaulingCart', 'economy');

/** Where a trade ship sails once its trader calls it off: `onward` for the other stop, `round` to the stop's
 *  own mooring. */
export type TradeDeparture = 'onward' | 'round';

/**
 * The ship a player pinned to a trader's sea route (owner's choice, not original behavior), the ship's
 * `Vehicle.hauler` naming the trader back so nobody boards or loads it but the carriers assigned to help
 * (`trade/helpers.ts`). The route owns the ship's hold. `dockRetryAt` is the tick before which a failed
 * voyage is not tried again, `failedDock` the mooring point the last voyage could not take, docking nowhere
 * or beside it, so a ship already on that shore stays where it lies.
 */
export const TradeShip = defineComponent<{
  vehicle: Entity;
  dockRetryAt: number;
  failedDock: HalfCellNode | null;
  /** Held from the trader's call to sail until it boards: no new unit is loaded meanwhile, so the helpers'
   *  trips run out rather than a trickle of fresh spare keeping the ship where it lies. */
  departure: TradeDeparture | null;
}>('TradeShip', 'economy');

/**
 * An animal a cart recruited as its draught animal, from the pick until it is consumed at the cart's
 * door or released when the cart is gone. Owns the animal against the herd, graze and farm-visit drives
 * the way `LivestockVisit` does.
 */
export const DraughtAnimal = defineComponent<{ vehicle: Entity }>('DraughtAnimal', 'movement');

/** Whether `e` is attached to a vehicle and inside it: off the map, owned by its seat. */
export function isAboardVehicle(world: World, e: Entity): boolean {
  return world.has(e, Rider) && !world.has(e, Position);
}

export type VehicleState = NonNullable<(typeof Vehicle)['__value']>;
export type VehicleStateView = DeepReadonly<VehicleState>;

/** A node crossing is complete at this much progress: the original's per-node counter reaches 10000. */
export const NODE_PROGRESS_FULL = 10000;

/** A ship's helm on a drive: the heading its hull swings toward, its way in parts of
 *  `SHIP_FULL_WAY` of the leg's rate, and the ticks until the hull swings one more heading step. */
export interface ShipHelm {
  heading: WalkDirection;
  way: number;
  swing: number;
}

/**
 * A vehicle's drive to `goal`, the movement twin of a settler's `PathFollow`. `step` indexes the next node
 * of its {@link VehicleRoute} to enter; `Position` already stands on the node of the current leg, and
 * `from` is the node that leg left (null between legs), so the renderer interpolates from it to
 * `Position` by `progress / NODE_PROGRESS_FULL`. `increment` is the progress a tick adds at full way,
 * fixed when the leg starts. A land vehicle's `progress` starts below zero while it turns on `from`, so
 * readers clamp it; a ship turns under way through its `helm` instead (null for a land vehicle).
 */
export const VehicleDrive = defineComponent<{
  goal: HalfCellNode;
  step: number;
  from: HalfCellNode | null;
  progress: number;
  increment: number;
  helm: ShipHelm | null;
  /** Set once the combat pass dropped the target this drive was closing on: the drive stops on the node
   *  it is crossing, and its end leaves the guard position where the chase found it. */
  chaseLost?: true | undefined;
}>('VehicleDrive', 'movement', {
  // Read views draw the leg from `from` by `progress`; the rest steers the drive.
  simOnlyFields: ['goal', 'step', 'increment', 'helm', 'chaseLost'],
});

/**
 * The nodes a {@link VehicleDrive} enters in order, present while it is, and while a standing vehicle's
 * goto waits for its crew (the route it will then drive). Written only when a route is found, held or
 * cut, so a drive's per-tick progress does not re-clone a route that may cross a whole sea into every
 * snapshot delta and sync digest.
 */
export const VehicleRoute = defineComponent<{ nodes: readonly HalfCellNode[] }>('VehicleRoute', 'movement');

/** The rest of an attack-move's route to `goal` that a fight cut short, kept so the march rejoins it
 *  nearby instead of routing to a goal that may lie a whole continent away again. Present only while the
 *  march is. */
export const VehicleMarchRoute = defineComponent<{ goal: HalfCellNode; nodes: readonly HalfCellNode[] }>(
  'VehicleMarchRoute',
  'movement',
);

/**
 * Storage is a byte per allowed good in the original: `current` units aboard, `wanted` units the player
 * asks for, and `reserved`, the original's future amount: the units aboard plus the ones carriers have
 * booked to bring. A booked unit's arrival raises `current` and leaves `reserved` as it is; a carrier
 * fetches while `wanted > reserved` and flushes while `wanted < reserved`.
 */
export interface VehicleStockLine {
  current: number;
  wanted: number;
  reserved: number;
}

/** A vehicle's hold: one line per canonical good it has ever been asked for; the type's `stockSlots`
 *  bounds the sum of `current` over every line. Never iterate for a decision; use
 *  {@link vehicleStockEntries}. */
export const VehicleStock = defineComponent<{ lines: Map<number, VehicleStockLine> }>(
  'VehicleStock',
  'economy',
);

/** The largest value a stock byte holds. */
export const VEHICLE_STOCK_BYTE_MAX = 255;

/**
 * A carrier's booking on its vehicle's hold: `load` means one unit of `goodType` (the hold's canonical
 * good) is counted in `reserved` for the unit on the carrier's back, `unload` that one unit was taken
 * off `reserved` for the unit it is about to lift out. Cleared when the atomic at the door applies. A
 * pinned ship's helpers touch no `reserved`: on such a ship the run alone books the unit (`ferryHoldOf`).
 */
export const CargoRun = defineComponent<{
  vehicle: Entity;
  goodType: number;
  direction: 'load' | 'unload';
}>('CargoRun', 'economy', { simOnly: true });

/** Canonical ascending-goodType view of a hold, empty lines included. */
export function vehicleStockEntries(stock: {
  lines: ReadonlyMap<number, DeepReadonly<VehicleStockLine>>;
}): Array<[number, DeepReadonly<VehicleStockLine>]> {
  return [...stock.lines.entries()].sort((a, b) => a[0] - b[0]);
}

/** Units aboard, summed over every good. */
export function vehicleLoad(stock: { lines: ReadonlyMap<number, DeepReadonly<VehicleStockLine>> }): number {
  // `forEach` with a held callback: a carrier's every step reads this, and a for-of over the map
  // allocates an iterator and a result per line.
  loadSum = 0;
  stock.lines.forEach(addLineLoad);
  return loadSum;
}

/** {@link vehicleLoad}'s running sum, reset by each call. */
let loadSum = 0;
const addLineLoad = (line: DeepReadonly<VehicleStockLine>): void => {
  loadSum += line.current;
};

/** Units booked, summed over every good: aboard plus on their way. */
export function vehicleReservedLoad(stock: {
  lines: ReadonlyMap<number, DeepReadonly<VehicleStockLine>>;
}): number {
  let total = 0;
  for (const line of stock.lines.values()) total += line.reserved;
  return total;
}

/** Units asked for, summed over every good. */
export function vehicleWantedLoad(stock: {
  lines: ReadonlyMap<number, DeepReadonly<VehicleStockLine>>;
}): number {
  let total = 0;
  for (const line of stock.lines.values()) total += line.wanted;
  return total;
}

/** The commander's slot index in a `passengers` array of this capacity. */
export function commanderSlotOf(passengerSlots: number): number {
  return passengerSlots;
}

/** The commander, the rider in the last passenger slot; null while nobody commands. */
export function vehicleCommander(vehicle: VehicleStateView): Entity | null {
  const slot = vehicle.passengers[vehicle.passengers.length - 1];
  return slot === undefined || slot === null ? null : slot.entity;
}

/** Every occupied passenger slot in slot order, the commander last. */
export function vehiclePassengers(vehicle: VehicleStateView): DeepReadonly<VehicleSeat>[] {
  return vehicle.passengers.filter((seat): seat is DeepReadonly<VehicleSeat> => seat !== null);
}

/** Every carried vehicle in slot order. */
export function carriedVehicles(vehicle: VehicleStateView): DeepReadonly<VehicleSeat>[] {
  return vehicle.vehicles.filter((seat): seat is DeepReadonly<VehicleSeat> => seat !== null);
}

/** Whether any passenger slot is free, the commander's included. */
export function hasFreeSeat(vehicle: VehicleStateView): boolean {
  return vehicle.passengers.some((seat) => seat === null);
}

/** Whether an ordinary passenger slot is free, the commander's left out. */
export function hasFreeOrdinarySeat(vehicle: VehicleStateView): boolean {
  const commander = commanderSlotOf(vehicle.passengers.length - 1);
  return vehicle.passengers.some((seat, i) => i !== commander && seat === null);
}

/**
 * Seat `rider` on `vehicle`: the commander slot first, then the lowest free ordinary slot, the original's
 * attach order; a held vehicle keeps the commander slot for its hauler, whom a ship's helpers leave it to.
 * False when every open slot is taken; the caller has already checked the job gate.
 */
export function seatPassenger(world: World, vehicle: Entity, rider: Entity): boolean {
  const current = world.get(vehicle, Vehicle);
  const commander = commanderSlotOf(current.passengers.length - 1);
  const open = current.hauler === null || current.hauler === rider;
  let slot = open && current.passengers[commander] === null ? commander : -1;
  if (slot < 0) slot = current.passengers.findIndex((seat, i) => i !== commander && seat === null);
  if (slot < 0) return false;
  world.mut(vehicle, Vehicle).passengers[slot] = { entity: rider, inside: false };
  return true;
}

/** Mark `rider`'s seat inside or outside; false when the rider holds no seat. */
export function setSeatInside(world: World, vehicle: Entity, rider: Entity, inside: boolean): boolean {
  const slot = world
    .get(vehicle, Vehicle)
    .passengers.findIndex((seat) => seat !== null && seat.entity === rider);
  if (slot < 0) return false;
  const seat = world.mut(vehicle, Vehicle).passengers[slot];
  if (seat !== null && seat !== undefined) seat.inside = inside;
  return true;
}

/** Move the first ordinary passenger into a free commander slot, if any rides. */
export function fillCommanderSeat(world: World, vehicle: Entity): void {
  const current = world.get(vehicle, Vehicle);
  const commander = commanderSlotOf(current.passengers.length - 1);
  if (current.passengers[commander] !== null) return;
  const next = current.passengers.findIndex((seat, i) => i !== commander && seat !== null);
  if (next < 0) return;
  const live = world.mut(vehicle, Vehicle);
  live.passengers[commander] = live.passengers[next] ?? null;
  live.passengers[next] = null;
}

/**
 * Free `rider`'s slot. A departing commander is replaced by the first ordinary passenger (the original
 * promotes the first remaining rider whose job the type allows; the caller applies that gate), but a held
 * vehicle's slot waits for its hauler. False when the rider was not aboard.
 */
export function unseatPassenger(world: World, vehicle: Entity, rider: Entity): boolean {
  const current = world.get(vehicle, Vehicle);
  const slot = current.passengers.findIndex((seat) => seat !== null && seat.entity === rider);
  if (slot < 0) return false;
  const commander = commanderSlotOf(current.passengers.length - 1);
  world.mut(vehicle, Vehicle).passengers[slot] = null;
  if (slot === commander && current.hauler === null) fillCommanderSeat(world, vehicle);
  return true;
}
