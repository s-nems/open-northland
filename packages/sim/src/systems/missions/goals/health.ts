import { Building, Health, UnderConstruction, Upgrading } from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import type { MissionGoalOp } from '../script.js';
import { type MissionKind, someMissionMember } from '../targets.js';

/** The whole of a unit's hit points, in percent. */
const WHOLE_PCT = 100;

/** The share a health goal compares with, and whether it asks for less than it. */
type HealthShare = Pick<Extract<MissionGoalOp, { opcode: 'HumansHealthAtMost' }>, 'healthPct' | 'comparison'>;

/**
 * Our condition: some living member of group `id` of `kind` has at most `healthPct` percent of its full
 * hit points, or with `comparison` below it, which is the group's weakest member having so. An empty or
 * wholly dead group does not hold. A foundation still rising is no member here: its pool climbs with the
 * build, not with damage. Stops at the first such member, through the id index.
 */
export function groupHealthAtMost(
  world: World,
  kind: Exclude<MissionKind, 'animal'>,
  id: number,
  share: HealthShare,
): boolean {
  return someMissionMember(world, kind, id, (e) => hurtTo(world, e, share));
}

function hurtTo(world: World, e: Entity, { healthPct, comparison }: HealthShare): boolean {
  const health = world.tryGet(e, Health);
  if (health === undefined || health.hitpoints <= 0) return false;
  if (risingFoundation(world, e)) return false;
  const held = health.hitpoints * WHOLE_PCT;
  const share = health.max * healthPct;
  return comparison === 'below' ? held < share : held <= share;
}

/** A building site that is no standing building yet: an upgrade site stands on the building it raises. */
export function risingFoundation(world: World, e: Entity): boolean {
  return world.has(e, Building) && world.has(e, UnderConstruction) && !world.has(e, Upgrading);
}
