import { NAMED_SEAT_PLAYER, UNTAGGED_GROUP_NUMBER } from '@open-northland/data';
import {
  AnimalForm,
  Building,
  Health,
  isValidPlayer,
  isWildlife,
  MAX_PLAYERS,
  MissionObjectId,
  Owner,
  ownerOf,
  Person,
  Position,
  Rider,
  Vehicle,
} from '../../components/index.js';
import type { Component, Entity, World } from '../../ecs/world.js';
import { type HalfCellNode, hexDistance, nodeOfPosition } from '../../nav/halfcell.js';
import { ownedSettlers } from '../ai-shared/seat-roster.js';
import { vehicleStandNode } from '../footprint/index.js';
import { vehicleIndex } from '../vehicles/registry.js';
import { missionObjects } from './object-index.js';
import { untaggedAnimals } from './untagged-animals.js';

/** The map point an entity stands on; an entity with no position is nowhere. */
export function entityPoint(world: World, e: Entity): HalfCellNode | undefined {
  const at = world.tryGet(e, Position);
  return at === undefined ? undefined : nodeOfPosition(at.x, at.y);
}

/**
 * The kinds of unit a script names by mission object id, each its own number space: a lookup reads one
 * kind, so a house and an animal of one number are unrelated.
 */
export type MissionKind = 'human' | 'vehicle' | 'house' | 'animal';

export function isMissionAnimal(world: World, e: Entity): boolean {
  return isWildlife(world, e) || world.has(e, AnimalForm);
}

/** Whether `e` is a unit of `kind`. */
const IS_KIND: Readonly<Record<MissionKind, (world: World, e: Entity) => boolean>> = {
  human: (world, e) => world.has(e, Person) && !world.has(e, AnimalForm),
  vehicle: (world, e) => world.has(e, Vehicle),
  house: (world, e) => world.has(e, Building),
  animal: isMissionAnimal,
};
/** The store every untagged human or house is walked from; an untagged vehicle or animal has its own
 *  list. */
const KIND_STORES: Readonly<Record<Exclude<MissionKind, 'vehicle' | 'animal'>, Component<unknown>>> = {
  human: Person,
  house: Building,
};

/** The mission object id `e` carries: {@link UNTAGGED_GROUP_NUMBER} for a unit never given one, which
 *  carries no component. */
export function missionIdOf(world: World, e: Entity): number {
  return world.tryGet(e, MissionObjectId)?.id ?? UNTAGGED_GROUP_NUMBER;
}

const untagged = (world: World, e: Entity): boolean => !world.has(e, MissionObjectId);

/**
 * The units of `kind` a script line's id names, ascending by entity id; a fresh array, so a caller may
 * remove or re-stamp what it got back. Original behavior: every lookup compares the unit's own id with
 * the line's by equality, with no exception for 0 and no player filter, so id 0 names every unit of the
 * kind never given an id, of every player. The id index holds no such unit: the vehicle index keys its
 * untagged vehicles, the untagged animals keep a list of their own, and a human or house store is
 * walked once per lookup.
 */
export function missionMembers(world: World, kind: MissionKind, id: number): Entity[] {
  if (kind === 'vehicle') return [...vehicleIndex(world).withMissionId(id)];
  if (id !== UNTAGGED_GROUP_NUMBER) return missionObjects(world, id).filter((e) => IS_KIND[kind](world, e));
  if (kind === 'animal') return [...untaggedAnimals(world)];
  return world.canonicalQuery(KIND_STORES[kind]).filter((e) => untagged(world, e));
}

/**
 * Whether some unit of `kind` the id names passes `test`, stopping at the first that does; in no
 * particular order, so only for a test whose answer no order changes. Id 0 allocates nothing.
 */
export function someMissionMember(
  world: World,
  kind: MissionKind,
  id: number,
  test: (e: Entity) => boolean,
): boolean {
  if (kind === 'vehicle') return vehicleIndex(world).withMissionId(id).some(test);
  if (id !== UNTAGGED_GROUP_NUMBER) {
    for (const e of missionObjects(world, id)) if (IS_KIND[kind](world, e) && test(e)) return true;
    return false;
  }
  if (kind === 'animal') return untaggedAnimals(world).some(test);
  for (const e of world.query(KIND_STORES[kind])) if (untagged(world, e) && test(e)) return true;
  return false;
}

/** Whether no unit of `kind` carries the id. Id 0 stops at the first untagged unit, which nearly every
 *  map has at once. */
export function missionGroupGone(world: World, kind: MissionKind, id: number): boolean {
  // A person in a scripted animal body still lives: its human group is not gone while any living
  // animal-form member carries the same id (including the untagged group 0).
  if (
    kind === 'human' &&
    someMissionMember(world, 'animal', id, (e) => world.has(e, AnimalForm) && isLiving(world, e))
  ) {
    return false;
  }
  return !someMissionMember(world, kind, id, () => true);
}

/** A unit whose life pool is not drained: one the reaper has yet to take is no member a line reads
 *  or changes. */
export function isLiving(world: World, e: Entity): boolean {
  return (world.tryGet(e, Health)?.hitpoints ?? 0) > 0;
}

export function missionHumans(world: World, id: number): Entity[] {
  return missionMembers(world, 'human', id);
}

const EVERY_SEAT: readonly number[] = Array.from({ length: MAX_PLAYERS }, (_, seat) => seat);

/** The seats a line of a seat's own reaches by `player`: every seat for {@link NAMED_SEAT_PLAYER}, the
 *  one seat, or none for a slot outside the table, which the line reports. */
export function seatsOfLine(player: number): readonly number[] {
  if (player === NAMED_SEAT_PLAYER) return EVERY_SEAT;
  return isValidPlayer(player) ? [player] : [];
}

/** The people a line names by `player`: a seat's off its roster, every seat's for
 *  {@link NAMED_SEAT_PLAYER} or the ownerless off the person store, ascending by id either way. */
export function peopleOfSeat(world: World, player: number): readonly Entity[] {
  if (isValidPlayer(player)) return ownedSettlers(world, player);
  const people = [...world.canonicalQuery(Person, Health, Position)];
  return player === NAMED_SEAT_PLAYER ? people : people.filter((e) => ownedBy(world, e, player));
}

export function missionHouses(world: World, id: number): Entity[] {
  return missionMembers(world, 'house', id);
}

export function missionAnimals(world: World, id: number): Entity[] {
  return missionMembers(world, 'animal', id);
}

export function missionVehicles(world: World, id: number): Entity[] {
  return missionMembers(world, 'vehicle', id);
}

/** The kinds of stamped entity a briefing's on-screen callback centres the view on. */
export type MissionGroupKind = Exclude<MissionKind, 'animal'>;

/** The mean map point of the `kind` entities stamped with mission object `id`, each coordinate rounded
 *  toward zero as the original divides; undefined when none stands on the map. The original sums in 16
 *  bits, which wraps for a large group far across a big map; this keeps the true mean (deviation). */
export function missionCentre(world: World, kind: MissionGroupKind, id: number): HalfCellNode | undefined {
  let hx = 0;
  let hy = 0;
  let count = 0;
  for (const e of missionMembers(world, kind, id)) {
    const at = carriedPoint(world, e);
    if (at === undefined) continue;
    hx += at.hx;
    hy += at.hy;
    count++;
  }
  return count === 0 ? undefined : { hx: Math.trunc(hx / count), hy: Math.trunc(hy / count) };
}

/** A rider aboard a vehicle, then a vehicle aboard a ship: the most hops between an entity and the map. */
const MAX_CARRIERS = 2;

/** Where `e` is on the map, as the original reads one carried: a rider aboard stands where its vehicle
 *  stands, a vehicle inside a ship where the ship does. */
export function carriedPoint(world: World, e: Entity): HalfCellNode | undefined {
  const own = entityPoint(world, e);
  if (own !== undefined) return own;
  let at = e;
  for (let hop = 0; hop < MAX_CARRIERS; hop++) {
    const carrier = world.tryGet(at, Rider)?.vehicle ?? world.tryGet(at, Vehicle)?.carrier ?? null;
    if (carrier === null || !world.has(carrier, Vehicle)) return undefined;
    const point = vehicleStandNode(world, carrier);
    if (point !== null) return point;
    at = carrier;
  }
  return undefined;
}

/** Where the group `id` of `kind` stands: the map point of the member longest on the map, one carried
 *  standing where its carrier does; undefined while no member stands on the map. */
export function groupPoint(world: World, kind: MissionKind, id: number): HalfCellNode | undefined {
  const members = kind === 'vehicle' ? vehicleIndex(world).withMissionId(id) : missionObjects(world, id);
  for (const e of members) {
    const at = IS_KIND[kind](world, e) ? carriedPoint(world, e) : undefined;
    if (at !== undefined) return at;
  }
  return undefined;
}

/** Where a mission goal finds `e`: a human aboard counts where its carrier stands, as the original's
 *  human position, commander included; anything else only where it stands itself. */
export function missionPoint(world: World, e: Entity): HalfCellNode | undefined {
  return world.has(e, Person) ? carriedPoint(world, e) : entityPoint(world, e);
}

/** Everything `player` owns within `range` map points of `point`, ascending by entity id. Original
 *  behavior: a human aboard a vehicle is found where its carrier stands ({@link missionPoint}). */
export function ownedInRange(world: World, player: number, point: HalfCellNode, range: number): Entity[] {
  return world.canonicalQuery(Owner).filter((e) => {
    if (world.get(e, Owner).player !== player) return false;
    const at = missionPoint(world, e);
    return at !== undefined && hexDistance(at, point) <= range;
  });
}

/** Whether `e` stands within `range` map points of `point`. An entity with no position is nowhere. */
export function withinRange(world: World, e: Entity, point: HalfCellNode, range: number): boolean {
  const at = entityPoint(world, e);
  return at !== undefined && hexDistance(at, point) <= range;
}

/** Whether `e` belongs to the script's `player`: a slot the sim does not know - the wild one above
 *  all - names what it leaves ownerless. */
export function ownedBy(world: World, e: Entity, player: number): boolean {
  const owner = ownerOf(world, e);
  return isValidPlayer(player) ? owner === player : owner === undefined;
}

/** The people {@link ownedBy} `player`: a known slot's off its owner roster, the wild slot's by a walk
 *  over the ownerless. */
export function peopleOwnedBy(world: World, player: number): Iterable<Entity> {
  return isValidPlayer(player) ? ownedSettlers(world, player) : ownerlessPeople(world);
}

function* ownerlessPeople(world: World): Generator<Entity> {
  for (const e of world.query(Person)) if (!world.has(e, Owner)) yield e;
}
