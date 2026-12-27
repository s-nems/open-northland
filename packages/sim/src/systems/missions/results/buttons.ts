import { NAMED_SEAT_PLAYER } from '@open-northland/data';
import { writeSeatButton } from '../../../components/index.js';
import { assertNever } from '../../../core/brand.js';
import type { MissionPass } from '../pass.js';
import type { MissionResultOp } from '../script.js';
import { seatsOfLine } from '../targets.js';

type ButtonOp = Extract<
  MissionResultOp,
  { opcode: 'ShowButton' | 'HideButton' | 'LockButton' | 'UnlockButton' }
>;

/** Show, hide, lock or unlock a button for the line's seat, or for every seat: whether a seat holds a
 *  button shown and whether it is locked are two things, each changed alone. A button the script lacks and
 *  a seat outside the table are reported. */
export function scriptButton(pass: MissionPass, mission: number, op: ButtonOp): void {
  const definition = pass.script.buttons?.[op.button];
  const seats = seatsOfLine(op.player);
  if (definition === undefined || seats.length === 0) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  for (const player of seats) {
    writeSeatButton(pass.world, op.button, player, definition.shownAtStart === true, (state) => {
      switch (op.opcode) {
        case 'ShowButton':
          state.shown = true;
          return;
        case 'HideButton':
          state.shown = false;
          return;
        case 'LockButton':
          state.locked = true;
          state.lockStringId = op.stringId;
          return;
        case 'UnlockButton':
          state.locked = false;
          state.lockStringId = undefined;
          return;
        default:
          assertNever(op);
      }
    });
  }
  pass.ctx.events.emit({ kind: 'missionButtons', seat: op.player === NAMED_SEAT_PLAYER ? null : op.player });
}
