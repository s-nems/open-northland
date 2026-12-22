import { NAMED_SEAT_PLAYER } from '@open-northland/data';
import { closeSeatQuestion, openSeatQuestion } from '../../../components/index.js';
import type { MissionPass } from '../pass.js';
import type { MissionResultOp } from '../script.js';
import { seatsOfLine } from '../targets.js';

type QuestionOp = Extract<MissionResultOp, { opcode: 'AskQuestion' | 'CloseQuestion' }>;

/** Ask the line's seat, or every seat, the question, or take it back unanswered. A question the script
 *  lacks and a seat outside the table are reported; a seat that has it open already keeps the one. */
export function scriptQuestion(pass: MissionPass, mission: number, op: QuestionOp): void {
  const seats = seatsOfLine(op.player);
  if (pass.script.questions?.[op.question] === undefined || seats.length === 0) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  let asked = false;
  for (const player of seats) {
    const changed =
      op.opcode === 'AskQuestion'
        ? openSeatQuestion(pass.world, op.question, player, pass.ctx.tick)
        : closeSeatQuestion(pass.world, op.question, player);
    if (changed) asked = true;
  }
  if (asked) {
    pass.ctx.events.emit({
      kind: 'missionQuestions',
      seat: op.player === NAMED_SEAT_PLAYER ? null : op.player,
    });
  }
}
