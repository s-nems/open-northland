import type { Seat } from '@open-northland/data';
import { planOf, seatControl, seatPlan } from '@open-northland/editor/players';
import type { ComputerSeat, ScriptDocument } from '@open-northland/map-format';
import type { Batch } from '../../batch.js';
import { type JsonPath, type Problem, problem } from '../../problems.js';

/** One seat's plan as the batch's plan ops leave it, op by op, which a later op's index reads. */
export interface SeatDraft {
  plan: ComputerSeat;
  /** Whether the stored script holds a plan for the seat, which the editor keeps even when blank. */
  readonly held: boolean;
}

/** The slot a condition an add_condition named `$name` holds, and whose plan it is in. */
export interface NamedSlot {
  readonly seat: Seat;
  readonly slot: number;
}

const drafts = new WeakMap<Batch, Map<Seat, SeatDraft>>();
const names = new WeakMap<Batch, Map<string, NamedSlot>>();

export function seatDraft(batch: Batch, seat: Seat): SeatDraft {
  const known = drafts.get(batch) ?? new Map<Seat, SeatDraft>();
  drafts.set(batch, known);
  const held = known.get(seat);
  if (held !== undefined) return held;
  const { script } = batch.documents;
  const fresh = { plan: seatPlan(script, seat), held: planOf(script, seat) !== undefined };
  known.set(seat, fresh);
  return fresh;
}

/** The $names of the batch's add_condition ops validated so far. */
export function conditionNames(batch: Batch): Map<string, NamedSlot> {
  const known = names.get(batch) ?? new Map<string, NamedSlot>();
  names.set(batch, known);
  return known;
}

/** The controls the editor offers a plan for: the seats the computer runs. */
const PLANNED_CONTROLS: ReadonlySet<string> = new Set(['computer', 'mapAi']);

/** Whether the editor's Players stage offers `seat` a plan. */
export function offersPlan(
  script: ScriptDocument,
  seat: Seat,
): { readonly offered: boolean; readonly control: string } {
  const entry = script.seats.find((each) => each.seat === seat);
  if (entry === undefined) return { offered: false, control: 'none' };
  const control = seatControl(script, entry);
  return { offered: PLANNED_CONTROLS.has(control), control };
}

export function seatOf(id: string): Seat {
  const seat = Number(id);
  if (!Number.isInteger(seat)) throw new Error(`apply_edits: no seat ${id}`);
  return seat;
}

/** Why `seat`'s plan is not the agent's to write, as the editor's Players stage would not offer it. */
export function notOfferedProblem(batch: Batch, seat: number, path: JsonPath): Problem | null {
  const { offered, control } = offersPlan(batch.documents.script, seat);
  if (offered) return null;
  const message = `seat ${seat} is ${control}: the computer does not run it, so the editor offers it no plan. The player sets its control to Computer or Map AI in the editor's Players stage first; apply_edits cannot change a seat's control.`;
  return problem(path, 'planNotOffered', message);
}
