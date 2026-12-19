import { isValidPlayer } from '../../../components/index.js';
import type { Entity } from '../../../ecs/world.js';
import { ownedBuildings } from '../../ai-shared/seat-roster.js';
import { playerExploredNode, playerSawNode } from '../../vision/gates.js';
import type { MissionPass } from '../pass.js';
import type { MissionGoalOp } from '../script.js';
import { type MissionKind, missionPoint, someMissionMember } from '../targets.js';

/** The player has explored the point. The original keeps one explored bit per slot below 16 and
 *  holds for any higher slot outright; the fog masks answer per cell here. */
export function pointExploredHolds(
  pass: MissionPass,
  op: Extract<MissionGoalOp, { opcode: 'FindPos' }>,
): boolean {
  if (!isValidPlayer(op.player)) return true;
  return playerExploredNode(pass.ctx.fog, op.player, op.point.hx, op.point.hy);
}

/** Any human with the id stands on a point the player explored. */
export function humansExploredHolds(
  pass: MissionPass,
  op: Extract<MissionGoalOp, { opcode: 'FindHumans' }>,
): boolean {
  return groupOnExploredPoint(pass, op.player, 'human', op.humanId);
}

export function housesExploredHolds(
  pass: MissionPass,
  op: Extract<MissionGoalOp, { opcode: 'FindHouses' }>,
): boolean {
  return groupOnExploredPoint(pass, op.player, 'house', op.objectId);
}

export function animalsExploredHolds(
  pass: MissionPass,
  op: Extract<MissionGoalOp, { opcode: 'FindAnimals' }>,
): boolean {
  return groupOnExploredPoint(pass, op.player, 'animal', op.objectId);
}

/** Nothing carrying the id holds nowhere, whatever the slot; the slot rule applies per entity. A human
 *  aboard counts where its carrier stands, as the original's human position ({@link missionPoint}), so a
 *  hero who boarded a ship is still found while the ship lies on ground the player explored - a map's
 *  `FindHumans` watchdog under a none-rule holds him lost the moment his own position went away. */
export function groupOnExploredPoint(
  pass: MissionPass,
  player: number,
  kind: MissionKind,
  id: number,
): boolean {
  if (!isValidPlayer(player)) return someMissionMember(pass.world, kind, id, () => true);
  return someMissionMember(pass.world, kind, id, (e) => onExploredPoint(pass, player, e));
}

/** Our condition: some building of the second player, a construction site included, stands on a point
 *  the first player's own sight has reached. Unlike `FindHouses`, terrain a map shows from the start
 *  discovers nothing, so the line waits for the seat to see the building; with fog off any building
 *  holds. A slot the sim has no fog for discovers nothing and owns nothing. Stops at the first such
 *  building on the owner's roster. */
export function playerHouseSeenHolds(
  pass: MissionPass,
  op: Extract<MissionGoalOp, { opcode: 'PlayerHouseSeen' }>,
): boolean {
  if (!isValidPlayer(op.player)) return false;
  for (const e of ownedBuildings(pass.world, op.otherPlayer)) {
    const at = missionPoint(pass.world, e);
    if (at !== undefined && playerSawNode(pass.ctx.fog, op.player, at.hx, at.hy)) return true;
  }
  return false;
}

function onExploredPoint(pass: MissionPass, player: number, e: Entity): boolean {
  const at = missionPoint(pass.world, e);
  return at !== undefined && playerExploredNode(pass.ctx.fog, player, at.hx, at.hy);
}
