import { HOUSE_BEHAVIOUR } from '@open-northland/data';
import { type Component, defineComponent, type Entity, type World } from '../../ecs/world.js';

/**
 * The 32-bit behaviour mask a placed or scripted human carries (`MISSIONS.md`, "Human behaviour
 * flags"). Stored verbatim, bits without a reader included, because a script may set and clear any of
 * them and a later line reads the whole word back.
 */
export const MissionBehaviour = defineComponent<{ flags: number }>('MissionBehaviour', 'settlers');

/** Bits a timed script line changed on a human, put back once the mission clock reaches `endsAt`:
 *  `set` bits set again, `clear` bits cleared. A bit sits in at most one revert of a human. */
export interface BehaviourRevert {
  readonly set: number;
  readonly clear: number;
  readonly endsAt: number;
}
/** The reverts pending on a human, absent while none is. */
export const TimedMissionBehaviour = defineComponent<{ reverts: BehaviourRevert[] }>(
  'TimedMissionBehaviour',
  'settlers',
  { simOnly: true },
);

/** A house's own mask, written by `SetHouseBehaviourFlag` one bit index at a time. */
const HouseBehaviour = defineComponent<{ flags: number }>('HouseBehaviour', 'economy');

/** Stamps nothing for 0, the value a placement column writes for "no flags". Normalised like a script
 *  write, so one mask hashes the same whichever half of the join delivered it. */
export function stampMissionBehaviour(world: World, e: Entity, flags: number | undefined): void {
  if (flags !== undefined && flags !== 0) world.add(e, MissionBehaviour, { flags: flags >>> 0 });
}

export function hasMissionBehaviour(world: World, e: Entity, bits: number): boolean {
  return ((world.tryGet(e, MissionBehaviour)?.flags ?? 0) & bits) !== 0;
}

export function hasHouseBehaviour(world: World, e: Entity, bits: number): boolean {
  return ((world.tryGet(e, HouseBehaviour)?.flags ?? 0) & bits) !== 0;
}

/** Whether a map script made house `e` indestructible, so no blow ever razes it. Only an order takes one
 *  on: whoever picks a target by itself passes over it. The script is the map's, which every seat knows,
 *  so a house remembered out of sight is judged by it too. */
export function isIndestructible(world: World, e: Entity): boolean {
  return hasHouseBehaviour(world, e, HOUSE_BEHAVIOUR.INDESTRUCTIBLE);
}

/** Set or clear `mask` on a human. An emptied mask drops the component, so a script that gives a bit
 *  and takes it back leaves the world it found. */
export function setMissionBehaviour(world: World, e: Entity, mask: number, on: boolean): void {
  writeFlags(world, e, MissionBehaviour, mask, on);
}

export function setHouseBehaviour(world: World, e: Entity, mask: number, on: boolean): void {
  writeFlags(world, e, HouseBehaviour, mask, on);
}

function writeFlags(
  world: World,
  e: Entity,
  component: Component<{ flags: number }>,
  mask: number,
  on: boolean,
): void {
  const before = world.tryGet(e, component)?.flags ?? 0;
  // `>>> 0` keeps bit 31 out of the negative range the bitwise operators would leave it in.
  const after = (on ? before | mask : before & ~mask) >>> 0;
  if (after === before) return; // re-adding would bump the store generation for nothing
  if (after === 0) world.remove(e, component);
  else world.add(e, component, { flags: after });
}
