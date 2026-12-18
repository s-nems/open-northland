import {
  clearInfoLine,
  INFO_COUNT_OWN,
  type InfoLine,
  infoLinePlayers,
  isInfoLineIndex,
  setInfoLine,
} from '../../../components/index.js';
import { TICKS_PER_SECOND } from '../../../core/loop.js';
import type { MissionPass } from '../pass.js';
import type { MissionResultOp } from '../script.js';

type InfoOp = Extract<
  MissionResultOp,
  {
    opcode:
      | 'InfoClear'
      | 'InfoShowString'
      | 'InfoCountGoodsInArea'
      | 'InfoCountHousesInArea'
      | 'InfoCountHumenInArea'
      | 'InfoCountSoldiersInArea'
      | 'InfoCountAnimalsInArea'
      | 'ShowInfoCounter'
      | 'ShowInfoCountdown';
  }
>;

/** Clear or set one of a player's on-screen info lines, or every player's for a broadcast; the
 *  counting kinds record what to tally and the app reads the tally live. */
export function scriptInfoLine(pass: MissionPass, mission: number, op: InfoOp): void {
  const players = infoLinePlayers(op.player);
  if (players.length === 0 || !isInfoLineIndex(op.index)) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  if (op.opcode === 'InfoClear') {
    for (const player of players) clearInfoLine(pass.world, player, op.index);
    return;
  }
  const line = infoLineOf(op, pass.ctx.tick);
  for (const player of players) setInfoLine(pass.world, player, op.index, line);
}

/** The line `op` sets on `tick`. */
function infoLineOf(op: Exclude<InfoOp, { opcode: 'InfoClear' }>, tick: number): InfoLine {
  switch (op.opcode) {
    case 'InfoShowString':
      return {
        kind: 'text',
        stringId: op.stringId,
        target: 0,
        point: { hx: 0, hy: 0 },
        range: 0,
        extra: 0,
        counted: INFO_COUNT_OWN,
      };
    case 'InfoCountGoodsInArea':
      return counting('goods', op, op.good);
    case 'InfoCountHousesInArea':
      return counting('houses', op, op.houseType);
    case 'InfoCountHumenInArea':
      return counting('humans', op, 0);
    case 'InfoCountSoldiersInArea':
      return counting('soldiers', op, 0);
    case 'InfoCountAnimalsInArea':
      return counting('animals', op, op.tribe);
    case 'ShowInfoCounter':
      // The line names its counter by index, as the counting kinds name what they tally.
      return {
        kind: 'counter',
        stringId: op.stringId,
        target: op.counter,
        point: { hx: 0, hy: 0 },
        range: 0,
        extra: op.extra,
        counted: INFO_COUNT_OWN,
      };
    case 'ShowInfoCountdown':
      // The tick it reaches zero on, so the app reads the time left off its own clock.
      return {
        kind: 'countdown',
        stringId: op.stringId,
        target: tick + op.seconds * TICKS_PER_SECOND,
        point: { hx: 0, hy: 0 },
        range: 0,
        extra: 0,
        counted: INFO_COUNT_OWN,
      };
  }
}

function counting(
  kind: Exclude<InfoLine['kind'], 'text' | 'counter' | 'countdown'>,
  op: {
    stringId: number;
    point: { hx: number; hy: number };
    range: number;
    extra: number;
    counted?: InfoLine['counted'];
  },
  target: number,
): InfoLine {
  return {
    kind,
    stringId: op.stringId,
    target,
    point: { ...op.point },
    range: op.range,
    extra: op.extra,
    counted: op.counted ?? INFO_COUNT_OWN,
  };
}
