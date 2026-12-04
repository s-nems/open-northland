import type { Seat } from '@open-northland/data';
import { planOf, seatControl, seatPlan } from '@open-northland/editor/players';
import { addSignal } from '@open-northland/editor/rules';
import {
  type ComputerSeat,
  type ScriptDocument,
  type SignalId,
  type SignalSlots,
  signalSlots,
} from '@open-northland/map-format';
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
const slots = new WeakMap<Batch, SignalSlots>();

/** The slot of every signal the scope holds once the batch's creates are in, the new ones at the slots
 *  the editor will give them: the batch's signal creates apply in op order before any plan op. */
export function batchSignalSlots(batch: Batch): SignalSlots {
  const known = slots.get(batch);
  if (known !== undefined) return known;
  let script = batch.documents.script;
  for (const op of batch.ops)
    if (op?.op === 'create' && op.type === 'signal') {
      const edit = addSignal(script, undefined);
      if (edit.id !== null) script = edit.script;
    }
  const made = signalSlots(script.signals);
  slots.set(batch, made);
  return made;
}

/** The signal `written` names that the scope holds once the batch is applied: a stored one the batch
 *  keeps, or a $name or id of one it creates; null for anything else. */
export function batchSignal(batch: Batch, written: unknown): SignalId | null {
  if (typeof written !== 'string') return null;
  const resolved = batch.resolve(written, 'signal', []);
  if (!resolved.ok || batch.missing(resolved.id, 'signal', []) !== null) return null;
  // A signal the batch keeps or creates carries the signal prefix.
  return batchSignalSlots(batch).has(resolved.id) ? (resolved.id as SignalId) : null;
}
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
