import type { Seat } from '@open-northland/data';
import type { ComputerSeat, ScriptDocument } from '@open-northland/data/map-format';
import { blankPlan, isBlankPlan, planOf, withPlan } from '../control.js';
import { type PlayerStep, type PlayersEdit, playerStep, scriptEdit } from '../edit.js';

/** The plan of `seat` as the plan tab shows it: the script's, else a blank one, which the first edit
 *  writes, so the seat reads as „AI mapy” from then on. */
export function seatPlan(script: ScriptDocument, seat: Seat): ComputerSeat {
  return planOf(script, seat) ?? blankPlan(seat);
}

/** The steps of the plan tab: of a row they name its place in its list, counted from one. */
export type PlanStep = Extract<
  PlayerStep,
  | 'planSwitch'
  | 'planPeople'
  | 'planPost'
  | 'conditionAdd'
  | 'condition'
  | 'conditionRemove'
  | 'conditionMove'
  | 'taskAdd'
  | 'task'
  | 'taskRemove'
  | 'taskMove'
>;

/** The edit that puts `plan` in place of its seat's plan in `script`, as step `step`; a row's step
 *  names the row `at`. `made` is `script` with a thing the row names made first, a place or a signal,
 *  which the same step adds. A blank plan of a seat that held none (`held`) is written as none, so the
 *  seat reads as „Komputer” again. */
export function planEdit(
  script: ScriptDocument,
  plan: ComputerSeat,
  step: PlanStep,
  at?: number,
  made: ScriptDocument = script,
  held = true,
): PlayersEdit {
  const params = at === undefined ? { seat: plan.seat } : { seat: plan.seat, number: at + 1 };
  const written = !held && isBlankPlan(plan) ? undefined : plan;
  return scriptEdit(playerStep(step, params), script, withPlan(made, plan.seat, written));
}
