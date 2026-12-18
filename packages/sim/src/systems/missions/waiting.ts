import { MISSION_QUESTION_MAX_ANSWERS } from '@open-northland/data';
import { MAX_PLAYERS } from '../../components/index.js';
import type { MissionScript } from './script.js';

/** A seat's act a pass answers off the clock: its press of a button, or its answer to a question. */
export type SeatAct =
  | { readonly kind: 'press'; readonly button: number; readonly player: number }
  | { readonly kind: 'answer'; readonly question: number; readonly answer: number; readonly player: number };

const actKey = (act: SeatAct): string =>
  act.kind === 'press'
    ? `p${act.button * MAX_PLAYERS + act.player}`
    : `q${(act.question * MISSION_QUESTION_MAX_ANSWERS + act.answer) * MAX_PLAYERS + act.player}`;

/**
 * The missions that hold a goal of each act, ascending, keyed by {@link actKey}. Derived from the
 * immutable script, so it is built once per script and never saved.
 */
const waitingByScript = new WeakMap<MissionScript, ReadonlyMap<string, readonly number[]>>();

/** The missions that hold a `ButtonPressed` or `QuestionAnswered` goal of `act`, ascending. */
export function waitingMissions(script: MissionScript, act: SeatAct): readonly number[] {
  let waiting = waitingByScript.get(script);
  if (waiting === undefined) {
    const built = new Map<string, number[]>();
    script.missions.forEach((mission, index) => {
      for (const goal of mission.goals) {
        const held: SeatAct | null =
          goal.opcode === 'ButtonPressed'
            ? { kind: 'press', button: goal.button, player: goal.player }
            : goal.opcode === 'QuestionAnswered'
              ? { kind: 'answer', question: goal.question, answer: goal.answer, player: goal.player }
              : null;
        if (held === null) continue;
        const key = actKey(held);
        const list = built.get(key);
        if (list === undefined) built.set(key, [index]);
        else if (list[list.length - 1] !== index) list.push(index);
      }
    });
    waiting = built;
    waitingByScript.set(script, waiting);
  }
  return waiting.get(actKey(act)) ?? [];
}
