import {
  Building,
  diplomacyStance,
  isPlayerDead,
  isValidPlayer,
  wasAttackedBy,
} from '../../../components/index.js';
import { contentIndex } from '../../../core/content-index.js';
import type { World } from '../../../ecs/world.js';
import { ownedBuildings } from '../../ai-shared/seat-roster.js';
import type { ContentContext } from '../../context.js';
import { playerHasMet } from '../../vision/gates.js';
import type { MissionPass } from '../pass.js';
import type { MissionGoalOp } from '../script.js';
import { risingFoundation } from './health.js';

/** The player died under the match rule. A script's `MissionFailed` does not set this (reading). */
export function playerDiedHolds(world: World, player: number): boolean {
  return isPlayerDead(world, player);
}

/** Our condition: the player owns no building whose type can raise defence mode, a foundation still
 *  rising to its first level being none yet; an upgrade site still stands as the building it raises.
 *  Stops at the first such building on the player's roster. */
export function defenceDiedHolds(world: World, ctx: ContentContext, player: number): boolean {
  const buildings = contentIndex(ctx.content).buildings;
  for (const e of ownedBuildings(world, player)) {
    if (risingFoundation(world, e)) continue;
    if (buildings.get(world.get(e, Building).buildingType)?.canEnableDefenceMode === true) return false;
  }
  return true;
}

/** The first player's stance toward the second is the named one. A line whose state token resolved
 *  to nothing, or names a slot the sim has no stance for, holds nowhere. */
export function diplomacyStateHolds(
  world: World,
  op: Extract<MissionGoalOp, { opcode: 'DiplomacyState' }>,
): boolean {
  if (op.state === undefined || !isValidPlayer(op.player) || !isValidPlayer(op.otherPlayer)) return false;
  return diplomacyStance(world, op.player, op.otherPlayer) === op.state;
}

/** The first player has seen the second: the vision system's first contact under fog, everyone in
 *  plain sight with fog off. */
export function playerSeenHolds(
  pass: MissionPass,
  op: Extract<MissionGoalOp, { opcode: 'PlayerSeen' }>,
): boolean {
  if (!isValidPlayer(op.player) || !isValidPlayer(op.otherPlayer)) return false;
  return playerHasMet(pass.world, pass.ctx.fog, op.player, op.otherPlayer);
}

/** The line's first token names the victim and its second the striker, the order the original
 *  binds them in. */
export function playerAttackedHolds(
  world: World,
  op: Extract<MissionGoalOp, { opcode: 'PlayerAttackedByPlayer' }>,
): boolean {
  const { otherPlayer: victim, player: striker } = op;
  return wasAttackedBy(world, victim, striker);
}
