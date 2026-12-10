import { HOUSE_BEHAVIOUR, NAMED_SEAT_PLAYER, type ScriptEffect } from '@open-northland/data';
import {
  Age,
  Building,
  FROST_FULL,
  Health,
  hasHouseBehaviour,
  isValidPlayer,
  ownerOf,
  Person,
  Position,
} from '../../../components/index.js';
import { assertNever } from '../../../core/brand.js';
import type { Entity } from '../../../ecs/world.js';
import type { HalfCellNode } from '../../../nav/halfcell.js';
import { ownedSettlers } from '../../ai-shared/seat-roster.js';
import { chill } from '../../conflict/frost.js';
import { isInvulnerableHuman } from '../../conflict/invulnerable.js';
import { markStructureDamaged } from '../../economy/repair.js';
import { woundBearer } from '../../equipment/index.js';
import type { MissionPass } from '../pass.js';
import type { MissionResultOp } from '../script.js';
import { missionHumans, missionIdOf, ownedBy, withinRange } from '../targets.js';
import { hitpointsOf } from './hitpoints.js';

/** How many houses one damage line may hit, whatever it addresses (reading: the original fills a
 *  100-entry buffer and stops). */
const HOUSE_DAMAGE_CAP = 100;

/** Refill every wounded living human standing within `range` of the point up to its max, whoever owns it
 *  (the original heals friend and foe alike; unlike the original, a temple's surplus above `max` is
 *  kept rather than trimmed back). */
export function healHumansInArea(pass: MissionPass, point: HalfCellNode, range: number): void {
  const { world } = pass;
  for (const e of world.query(Person, Health, Position)) {
    const health = world.get(e, Health);
    if (health.hitpoints >= health.max) continue; // mut-on-change: a full or temple-blessed human is untouched
    if (health.hitpoints <= 0) continue; // dead since this pass, the reaper's to take
    if (!withinRange(world, e, point, range)) continue;
    world.mut(e, Health).hitpoints = health.max;
  }
}

/**
 * Take `amount` hit points off the player's houses within `range` of the point, floored at zero; a
 * house drained to zero is razed by the reaper like any other. An indestructible house is skipped.
 * Original behavior: the excepting line spares every house whose id equals its exempt id, so id 0
 * spares every house never given one; the plain line spares none. Our `percent` takes that share of
 * each house's full hit points instead, rounded up, so four lines of 25 raze a house.
 */
export function damageHousesInArea(
  pass: MissionPass,
  op: Extract<MissionResultOp, { opcode: 'RemoveHPsOfHousesInArea' | 'RemoveHPsOfHousesInAreaX' }>,
): void {
  if (op.amount <= 0) return; // a non-positive line would heal what it addresses
  const { world } = pass;
  const spared = (e: Entity): boolean => 'objectId' in op && missionIdOf(world, e) === op.objectId;
  const addressed = world
    .canonicalQuery(Building, Health, Position)
    .filter(
      (e) => ownerOf(world, e) === op.player && withinRange(world, e, op.point, op.range) && !spared(e),
    );
  for (const e of addressed.slice(0, HOUSE_DAMAGE_CAP)) {
    if (hasHouseBehaviour(world, e, HOUSE_BEHAVIOUR.INDESTRUCTIBLE)) continue;
    const health = world.mut(e, Health);
    health.hitpoints = Math.max(0, health.hitpoints - hitpointsOf(health.max, op.amount, op.percent));
    markStructureDamaged(world, pass.ctx, e);
  }
}

/**
 * Our line: wound every living person of the player within `range` of the point, of every player for
 * {@link NAMED_SEAT_PLAYER}, by `amount` hit points, or with `percent` that share of his full ones
 * rounded up. The wound lands as a blow's does: a healing draught he carries is drunk, and a person
 * brought to zero dies as one felled in a fight, counted among his player's losses and nobody's kills.
 * Whom no blow wounds is spared: an invulnerable person and a child. One aboard a vehicle stands nowhere
 * and is not reached.
 */
export function damageHumansInArea(
  pass: MissionPass,
  op: Extract<MissionResultOp, { opcode: 'DamageHumansInArea' }>,
): void {
  const { world, ctx } = pass;
  for (const e of peopleOf(pass, op.player)) {
    if (!withinRange(world, e, op.point, op.range)) continue;
    const health = world.tryGet(e, Health);
    if (health === undefined || health.hitpoints <= 0) continue;
    if (world.has(e, Age) || isInvulnerableHuman(world, ctx.content, e)) continue;
    woundBearer(world, ctx, e, hitpointsOf(health.max, op.amount, op.percent));
  }
}

/** The people a line names by `player`: a seat's off its roster, every seat's or the ownerless off the
 *  person store, ascending by id either way. */
function peopleOf(pass: MissionPass, player: number): readonly Entity[] {
  const { world } = pass;
  if (isValidPlayer(player)) return ownedSettlers(world, player);
  const people = [...world.canonicalQuery(Person, Health, Position)];
  return player === NAMED_SEAT_PLAYER ? people : people.filter((e) => ownedBy(world, e, player));
}

const PERCENT = 100;

/** Apply `effect` at `amountPct` percent (1..100) to every living person of `player` within `range` of `point`. */
export function applyEffectInArea(
  pass: MissionPass,
  op: Extract<MissionResultOp, { opcode: 'ApplyEffectInArea' }>,
): void {
  const { world } = pass;
  for (const e of peopleOf(pass, op.player)) {
    if (!withinRange(world, e, op.point, op.range)) continue;
    const health = world.tryGet(e, Health);
    if (health === undefined || health.hitpoints <= 0) continue;
    applyScriptEffect(pass, e, op.effect, op.amountPct);
  }
}

/** Apply `effect` at `amountPct` percent (1..100) to every living member of group `humanId`. */
export function applyEffectToHumans(
  pass: MissionPass,
  op: Extract<MissionResultOp, { opcode: 'ApplyEffectToHumans' }>,
): void {
  const { world } = pass;
  for (const e of missionHumans(world, op.humanId)) {
    const health = world.tryGet(e, Health);
    if (health === undefined || health.hitpoints <= 0) continue;
    applyScriptEffect(pass, e, op.effect, op.amountPct);
  }
}

function applyScriptEffect(pass: MissionPass, target: Entity, effect: ScriptEffect, amountPct: number): void {
  switch (effect) {
    case 'frost': {
      const points = Math.ceil((Math.max(0, amountPct) * FROST_FULL) / PERCENT);
      if (points > 0) chill(pass.world, pass.ctx, target, points);
      return;
    }
    default:
      assertNever(effect);
  }
}
