import type { Seat } from '@open-northland/data';
import { planOf, seatControl, seatPlan } from '@open-northland/editor/players';
import {
  type ComputerSeat,
  type ConditionRef,
  type ScriptDocument,
  SignalId,
} from '@open-northland/map-format';
import type { Batch } from '../../batch.js';
import { type JsonPath, type Problem, problem } from '../../problems.js';

/** One seat's plan as the batch's plan ops leave it, op by op, which a later op's index reads. */
export interface SeatDraft {
  plan: ComputerSeat;
  /** Whether the stored script holds a plan for the seat, which the editor keeps even when blank. */
  readonly held: boolean;
}

/** What names the condition an add_condition named `$name`, and whose plan it is in. */
export interface NamedCondition {
  readonly seat: Seat;
  readonly ref: ConditionRef;
}

const drafts = new WeakMap<Batch, Map<Seat, SeatDraft>>();

/** The signal `written` names that the scope holds once the batch is applied: a stored one the batch
 *  keeps, or a $name or id of one it creates; null for anything else. */
export function batchSignal(batch: Batch, written: unknown): SignalId | null {
  if (typeof written !== 'string') return null;
  const resolved = batch.resolve(written, 'signal', []);
  if (!resolved.ok || batch.missing(resolved.id, 'signal', []) !== null) return null;
  const signal = SignalId.safeParse(resolved.id);
  return signal.success ? signal.data : null;
}

/** `sg0 "Alarm", sg2`: the signals the scope holds once the batch is applied, for a refusal. */
export function signalsText(batch: Batch): string {
  const held = [...batch.things('signal').values()].map(({ id, label }) =>
    label === undefined ? id : `${id} ${JSON.stringify(label)}`,
  );
  return held.length === 0 ? 'none' : held.join(', ');
}

const names = new WeakMap<Batch, Map<string, NamedCondition>>();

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

/** The plans the batch's plan ops write, by seat, as they leave them. */
export function writtenPlans(batch: Batch): ReadonlyMap<Seat, ComputerSeat> {
  return new Map([...(drafts.get(batch) ?? [])].map(([seat, draft]) => [seat, draft.plan]));
}

/** The $names of the batch's add_condition ops validated so far. */
export function conditionNames(batch: Batch): Map<string, NamedCondition> {
  const known = names.get(batch) ?? new Map<string, NamedCondition>();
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

/** `seat`'s tribe, which a new row of its plan takes where the row names none; empty for a seat the
 *  scope lacks, which its own refusal names. */
export function seatTribe(batch: Batch, seat: Seat): string {
  return batch.documents.script.seats.find((entry) => entry.seat === seat)?.tribe ?? '';
}

/** The task kind whose tribe a row may leave out. */
export const SPAWN_TASK = 'spawnPeople';
const TRIBE = 'tribe';

/** Whether a written task row leaves its tribe to the seat. */
export const takesSeatTribe = (row: Readonly<Record<string, unknown>>): boolean =>
  row.kind === SPAWN_TASK && row[TRIBE] === undefined;

/** The note on task `index`, written without a tribe, which took `seat`'s. */
export const seatTribeNote = (index: number, seat: Seat, tribe: string): string =>
  `tasks[${index}] spawnPeople left tribe out, so it takes seat ${seat}'s tribe "${tribe}".`;

/** Why `seat`'s plan is not the agent's to write, as the editor's Players stage would not offer it. */
export function notOfferedProblem(batch: Batch, seat: number, path: JsonPath): Problem | null {
  const { offered, control } = offersPlan(batch.documents.script, seat);
  if (offered) return null;
  const message = `seat ${seat} is ${control}: the computer does not run it, so the editor offers it no plan. The player sets its control to Computer or Map AI in the editor's Players stage first; apply_edits cannot change a seat's control.`;
  return problem(path, 'planNotOffered', message);
}
