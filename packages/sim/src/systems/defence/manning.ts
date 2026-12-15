import { Position, Resting, Sheltering } from '../../components/index.js';
import type { ChangeFeed, Entity, World } from '../../ecs/world.js';
import { isInside } from '../settlers/indoors.js';

/**
 * The shelter `e` is manning: the defence-mode building it claimed and reached, rather than one it is still
 * running to. A manned settler sits the fight out and is not a target itself, and its building fires for
 * it; a claimant still crossing the ground is an ordinary civilian.
 */
export function mannedShelter(world: World, e: Entity): Entity | null {
  const shelter = reachedShelter(world, e);
  // A claim outlives a razed building until the DefenceSystem sheds it, so reading a gone shelter as
  // unmanned keeps every reader that wants the building's Position off that ordering.
  return shelter !== null && world.has(shelter, Position) ? shelter : null;
}

export function isManningShelter(world: World, e: Entity): boolean {
  return mannedShelter(world, e) !== null;
}

/** The shelter `e` claimed and stands inside, whether or not the building still stands. */
function reachedShelter(world: World, e: Entity): Entity | null {
  const claim = world.tryGet(e, Sheltering);
  return claim !== undefined && isInside(world, e, claim.shelter) ? claim.shelter : null;
}

/** Each world's claimants inside their shelters, counted per shelter and kept by the writes to the two
 *  stores a claimant's {@link reachedShelter} reads. */
interface ShelterRoster {
  readonly feed: ChangeFeed;
  /** The shelter each counted claimant stands inside. */
  readonly inside: Map<Entity, Entity>;
  /** Counted claimants per shelter, a shelter with none absent. */
  readonly counts: Map<Entity, number>;
}

const rosters = new WeakMap<World, ShelterRoster>();

/** How many settlers each defence-mode building holds right now: the arrived claimants only, since one
 *  still crossing the field adds nothing to the building's fire. Costs the claims written since the last
 *  call and the occupied shelters, not every claim. */
export function shelterOccupancy(world: World): ReadonlyMap<Entity, number> {
  const roster = rosterOf(world);
  const counts = roster.counts;
  if (roster.feed.drain((e) => recount(world, roster, e))) {
    roster.inside.clear();
    counts.clear();
    for (const e of world.query(Sheltering)) recount(world, roster, e);
  }
  for (const shelter of counts.keys()) {
    if (!world.has(shelter, Position)) return standingOnly(world, counts);
  }
  return counts;
}

function rosterOf(world: World): ShelterRoster {
  let roster = rosters.get(world);
  if (roster === undefined) {
    roster = {
      feed: world.watchChanges([Sheltering, Resting], [Sheltering, Resting]),
      inside: new Map(),
      counts: new Map(),
    };
    rosters.set(world, roster);
    for (const e of world.query(Sheltering)) recount(world, roster, e);
    world.registerCacheVerifier('shelterOccupancy', () => verifyOccupancy(world));
  }
  return roster;
}

/** Move `e`'s count to the shelter it stands inside now, if any. */
function recount(world: World, roster: ShelterRoster, e: Entity): void {
  const was = roster.inside.get(e);
  const now = reachedShelter(world, e);
  if (was === now || (was === undefined && now === null)) return;
  if (was !== undefined) {
    const left = (roster.counts.get(was) ?? 0) - 1;
    if (left > 0) roster.counts.set(was, left);
    else roster.counts.delete(was);
    roster.inside.delete(e);
  }
  if (now !== null) {
    roster.counts.set(now, (roster.counts.get(now) ?? 0) + 1);
    roster.inside.set(e, now);
  }
}

/** `counts` without the shelters that no longer stand, whose claims the DefenceSystem has yet to shed. */
function standingOnly(world: World, counts: ReadonlyMap<Entity, number>): Map<Entity, number> {
  const standing = new Map<Entity, number>();
  for (const [shelter, count] of counts) if (world.has(shelter, Position)) standing.set(shelter, count);
  return standing;
}

/** The held occupancy against a fresh walk over every claim. */
function verifyOccupancy(world: World): string[] {
  const held = shelterOccupancy(world);
  const fresh = new Map<Entity, number>();
  for (const e of world.query(Sheltering)) {
    const shelter = mannedShelter(world, e);
    if (shelter !== null) fresh.set(shelter, (fresh.get(shelter) ?? 0) + 1);
  }
  if (fresh.size === held.size && [...fresh].every(([shelter, n]) => held.get(shelter) === n)) return [];
  return ['shelterOccupancy differs from a fresh walk over the claims'];
}
