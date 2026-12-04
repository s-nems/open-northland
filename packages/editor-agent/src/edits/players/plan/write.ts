import { jsonFingerprint } from '@open-northland/data';
import { type PlanStep, planEdit, planOf } from '@open-northland/editor/players';
import type { ComputerSeat } from '@open-northland/map-format';
import type { Batch } from '../../batch.js';
import type { Draft, PlanRows, TouchChange, Validation } from '../../handler.js';
import { planNotes } from './notes.js';
import { type SeatDraft, seatDraft } from './state.js';

/** The indices of the rows of `rows` that `stored` lacks, by their JSON, and how many of `stored`
 *  `rows` lacks. */
function changed<Row>(rows: readonly Row[], stored: readonly Row[]) {
  const json = (list: readonly Row[]) => list.map((row) => JSON.stringify(row));
  const before = new Set(json(stored));
  const after = new Set(json(rows));
  return {
    written: json(rows).flatMap((row, index) => (before.has(row) ? [] : [index])),
    removed: json(stored).filter((row) => !after.has(row)).length,
  };
}

function planRows(plan: ComputerSeat, stored: ComputerSeat | undefined): PlanRows {
  const conditions = changed(plan.conditions, stored?.conditions ?? []);
  const tasks = changed(plan.tasks, stored?.tasks ?? []);
  return {
    conditions: conditions.written,
    tasks: tasks.written,
    removed: { conditions: conditions.removed, tasks: tasks.removed },
  };
}

/** `validation` with `notes` added to the batch's answer once it applies. */
export function withNotes(validation: Validation, notes: readonly string[]): Validation {
  if (!validation.ok || notes.length === 0) return validation;
  return {
    ok: true,
    apply(draft: Draft) {
      validation.apply(draft);
      draft.notes.push(...notes);
    },
  };
}

/** The validation of an op that leaves its seat's plan as `next`: the seat's draft moves on, so the
 *  next op of the batch reads it, and the write puts `next` in place as the editor's plan tab does.
 *  The seat's last op notes what the batch made of its plan. */
export function planWrite(
  batch: Batch,
  held: SeatDraft,
  next: ComputerSeat,
  step: PlanStep,
  change: TouchChange,
  at?: number,
): Validation {
  held.plan = next;
  return {
    ok: true,
    apply(draft: Draft) {
      const was = planOf(draft.script, next.seat);
      const same = was !== undefined && jsonFingerprint(was) === jsonFingerprint(next);
      const edit = planEdit(draft.script, same ? was : next, step, at, draft.script, held.held);
      const swap = edit.swaps.find((each) => each.document === 'script');
      const written = swap?.document === 'script' && swap.next !== draft.script;
      if (swap?.document === 'script' && written) {
        draft.script = swap.next;
        for (const part of swap.parts) draft.parts.add(part);
      }
      const touch = { type: 'plan' as const, id: String(next.seat), change: written ? change : 'unchanged' };
      if (seatDraft(batch, next.seat).plan !== next) {
        draft.touched.push(touch);
        return;
      }
      const stored = planOf(batch.documents.script, next.seat);
      draft.touched.push({ ...touch, planRows: planRows(next, stored) });
      draft.notes.push(...planNotes(draft.script, next, stored, batch));
    },
  };
}
