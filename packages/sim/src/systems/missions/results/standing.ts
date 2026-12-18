import {
  addTimedReveal,
  FOG_MODE,
  fogMode,
  goalsMatchVictory,
  isValidPlayer,
  markScriptVerdict,
  raiseMissionGoal,
  setAiExternalFlag,
  setDiplomacyLock,
  setDiplomacyStance,
  setSeatLootless,
  setSightLimit,
} from '../../../components/index.js';
import { TICKS_PER_SECOND } from '../../../core/loop.js';
import type { MissionPass } from '../pass.js';
import type { MissionResultOp } from '../script.js';
import { seatsOfLine } from '../targets.js';
import { exploreObjectAreas } from './exploration.js';

/** Set one direction of a pair's stance, through any lock on the pair. */
export function setScriptedStance(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'SetDiplomacy' }>,
): void {
  if (op.state === undefined || !isValidPlayer(op.player) || !isValidPlayer(op.otherPlayer)) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  setDiplomacyStance(pass.world, op.player, op.otherPlayer, op.state);
}

export function lockScriptedStance(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'SetDiplomacyNotChangeableFlag' }>,
): void {
  if (!isValidPlayer(op.player) || !isValidPlayer(op.otherPlayer)) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  setDiplomacyLock(pass.world, op.player, op.otherPlayer, op.flag);
}

/** Make the fallen humans of a seat drop nothing, or drop what they wore and carried again. */
export function setScriptedLootless(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'SetPlayerLootless' }>,
): void {
  if (!isValidPlayer(op.player)) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  setSeatLootless(pass.world, op.player, op.lootless);
}

/** Announce every scripted verdict immediately, including repeated fires. In goals mode the table
 *  still decides at its normal check; the script mark also records that its message was delivered. */
export function declareScriptedVerdict(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'MissionWon' | 'MissionFailed' }>,
): void {
  if (!isValidPlayer(op.player)) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  const won = op.opcode === 'MissionWon';
  markScriptVerdict(pass.world, op.player, won ? 'won' : 'lost');
  if (goalsMatchVictory(pass.world)) {
    raiseMissionGoal(pass.world, op.player, won ? 'won' : 'lost');
    pass.ctx.events.emit({ kind: won ? 'playerWon' : 'playerDefeated', player: op.player, scripted: true });
    return;
  }
  pass.ctx.events.emit({ kind: won ? 'playerWon' : 'playerDefeated', player: op.player });
}

/** Reveal the hexagon of `range` map points around the point, or the whole map where the line says
 *  so (original behavior: a zero x, y or range says it), as fully as ground the player's own eye
 *  covers, for good under every fog mode. Fog off shows everything already and holds no mask to write. */
export function exploreScriptedArea(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'ExploreArea' }>,
): void {
  if (!isValidPlayer(op.player)) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  const fog = pass.ctx.fog;
  if (fog === undefined || fogMode(pass.world) === FOG_MODE.OFF) return;
  if (op.wholeMap) fog.revealAll(op.player);
  else {
    fog.revealArea(op.player, op.point, op.range);
    exploreObjectAreas(pass, op.player, op.point, op.range);
  }
}

/** Show the hexagon of `range` map points around the point as the player's own eye would, for the
 *  line's game seconds; the vision system stamps it again on each rebuild until then, and under fog of
 *  war the ground falls back to explored after. Fog off shows everything already. */
export function exploreScriptedAreaFor(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'ExploreAreaFor' }>,
): void {
  if (!isValidPlayer(op.player)) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  const fog = pass.ctx.fog;
  if (fog === undefined || fogMode(pass.world) === FOG_MODE.OFF || op.seconds <= 0) return;
  fog.showArea(op.player, op.point, op.range);
  addTimedReveal(pass.world, {
    player: op.player,
    point: op.point,
    range: op.range,
    untilTick: pass.ctx.tick + op.seconds * TICKS_PER_SECOND,
  });
}

/** Limit the sight of every eye of the player, or of every player (20), to the line's range, or give
 *  it its own sight back without one; the vision system reads the limit at its next refresh. */
export function limitScriptedSight(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'LimitSight' }>,
): void {
  const seats = seatsOfLine(op.player);
  if (seats.length === 0) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  for (const player of seats) setSightLimit(pass.world, player, op.range ?? null);
}

/** Raise or clear one of the player's AI condition slots. */
export function setScriptedAiFlag(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'SetExternalFlag' }>,
): void {
  if (!isValidPlayer(op.player)) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  setAiExternalFlag(pass.world, op.player, op.flagId, op.flag);
}
