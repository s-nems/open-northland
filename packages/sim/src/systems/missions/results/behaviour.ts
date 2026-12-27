import { MISSION_BEHAVIOUR } from '@open-northland/data';
import {
  type BehaviourRevert,
  Health,
  MissionBehaviour,
  setHouseBehaviour,
  setMissionBehaviour,
  TimedMissionBehaviour,
} from '../../../components/index.js';
import { TICKS_PER_SECOND } from '../../../core/loop.js';
import type { Entity, World } from '../../../ecs/world.js';
import type { MissionPass } from '../pass.js';
import type { MissionResultOp } from '../script.js';
import { everyPerson, missionHouses, missionHumans, ownedBy, peopleOfSeat, withinRange } from '../targets.js';

/** The shift-count mask a 32-bit word imposes: the original uses only the index's low five bits,
 *  so an out-of-range index wraps rather than clearing the word. */
const BIT_INDEX_MASK = 31;

/** Set or clear a mask on every human with the id. */
export function setHumansBehaviour(pass: MissionPass, id: number, mask: number, on: boolean): void {
  for (const e of missionHumans(pass.world, id)) writeScriptBehaviour(pass.world, e, mask, on);
}

/** Set or clear a mask on every human the player owns right now. Humans it gains later do not inherit
 *  it: the original applies the mask once and keeps no per-player copy. */
export function setPlayerBehaviour(pass: MissionPass, player: number, mask: number, on: boolean): void {
  const { world } = pass;
  for (const e of everyPerson(world)) {
    if (ownedBy(world, e, player)) writeScriptBehaviour(world, e, mask, on);
  }
}

/**
 * Our line: set or clear a mask on every living person of the player, or of every player for script
 * player 20, within `range` of the point; for good at 0 seconds. Timed, each bit goes back at the first
 * pass at least `seconds` after this one, so the time rounds up to the pass period.
 */
export function setHumansBehaviourInArea(
  pass: MissionPass,
  op: Extract<MissionResultOp, { opcode: 'SetHumansBehaviourInArea' }>,
): void {
  const { world } = pass;
  const endsAt = op.seconds > 0 ? pass.clock + op.seconds * TICKS_PER_SECOND : undefined;
  for (const e of peopleOfSeat(world, op.player)) {
    if ((world.tryGet(e, Health)?.hitpoints ?? 0) <= 0) continue;
    if (withinRange(world, e, op.point, op.range)) writeScriptBehaviour(world, e, op.amount, op.flag, endsAt);
  }
}

/** The import marker, the one bit with a result of its own. */
export function setImportMarker(pass: MissionPass, id: number, on: boolean): void {
  setHumansBehaviour(pass, id, MISSION_BEHAVIOUR.IMPORTED, on);
}

/** Set or clear one bit on every house with the object id. This line names a bit index where the human
 *  ones name a mask. */
export function setHousesBehaviourBit(pass: MissionPass, id: number, index: number, on: boolean): void {
  const mask = 1 << (index & BIT_INDEX_MASK);
  for (const e of missionHouses(pass.world, id)) setHouseBehaviour(pass.world, e, mask, on);
}

/**
 * Write `mask` on a human as a script line does. The line takes over its bits from any timed line still
 * pending on them: written for good, nothing puts them back; written until mission clock `endsAt`, each
 * goes back then to what it held before the first timed line that changed it.
 */
function writeScriptBehaviour(world: World, e: Entity, mask: number, on: boolean, endsAt?: number): void {
  const bits = mask >>> 0;
  const taken = takeReverts(world, e, bits);
  const before = world.tryGet(e, MissionBehaviour)?.flags ?? 0;
  const changed = (on ? ~before & bits : before & bits) >>> 0;
  setMissionBehaviour(world, e, bits, on);
  if (endsAt === undefined) return;
  const fresh = (changed & ~(taken.set | taken.clear)) >>> 0;
  const revert: BehaviourRevert = {
    set: (taken.set | (on ? 0 : fresh)) >>> 0,
    clear: (taken.clear | (on ? fresh : 0)) >>> 0,
    endsAt,
  };
  if ((revert.set | revert.clear) === 0) return;
  const pending = world.tryGet(e, TimedMissionBehaviour)?.reverts ?? [];
  world.add(e, TimedMissionBehaviour, { reverts: [...pending.map((each) => ({ ...each })), revert] });
}

/** Take `bits` out of the reverts pending on `e`, returning what they would have put back. */
function takeReverts(world: World, e: Entity, bits: number): { set: number; clear: number } {
  const taken = { set: 0, clear: 0 };
  const pending = world.tryGet(e, TimedMissionBehaviour)?.reverts;
  if (pending === undefined || !pending.some((each) => ((each.set | each.clear) & bits) !== 0)) return taken;
  const kept: BehaviourRevert[] = [];
  for (const each of pending) {
    taken.set |= each.set & bits;
    taken.clear |= each.clear & bits;
    const rest = { set: (each.set & ~bits) >>> 0, clear: (each.clear & ~bits) >>> 0, endsAt: each.endsAt };
    if ((rest.set | rest.clear) !== 0) kept.push(rest);
  }
  setReverts(world, e, kept);
  return { set: taken.set >>> 0, clear: taken.clear >>> 0 };
}

/**
 * Put back what every timed line due by mission clock `clock` changed. Walks only the humans with a
 * revert pending, so a world without one pays nothing.
 */
export function expireTimedBehaviour(world: World, clock: number): void {
  const due: Entity[] = [];
  for (const e of world.query(TimedMissionBehaviour)) {
    if (world.get(e, TimedMissionBehaviour).reverts.some((each) => each.endsAt <= clock)) due.push(e);
  }
  for (const e of due) {
    const pending = world.get(e, TimedMissionBehaviour).reverts;
    const kept = pending.filter((each) => each.endsAt > clock).map((each) => ({ ...each }));
    for (const each of pending) {
      if (each.endsAt > clock) continue;
      if (each.set !== 0) setMissionBehaviour(world, e, each.set, true);
      if (each.clear !== 0) setMissionBehaviour(world, e, each.clear, false);
    }
    setReverts(world, e, kept);
  }
}

function setReverts(world: World, e: Entity, reverts: BehaviourRevert[]): void {
  if (reverts.length === 0) world.remove(e, TimedMissionBehaviour);
  else world.add(e, TimedMissionBehaviour, { reverts });
}
