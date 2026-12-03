import { addSignal, addTribute } from '@open-northland/editor/rules';
import type { OpHandler, Validation } from './handler.js';
import { type Problem, problem } from './problems.js';
import {
  claimLabel,
  keyProblems,
  kinOf,
  LABEL,
  labelOf,
  labelText,
  recordThing,
  relabelled,
  roomProblem,
  type ThingRow,
  thingHandler,
  valuePath,
} from './things.js';

const SLOT = 'slot';
type Slotted = 'signal' | 'tribute';

const ADD = { signal: addSignal, tribute: addTribute } as const;
const refused = (...problems: readonly Problem[]): Validation => ({ ok: false, problems });

function create(type: Slotted): OpHandler<'create'> {
  return {
    validate(op, id, batch) {
      const path = valuePath(op.index);
      const value = op.value ?? {};
      const problems = keyProblems(value, [LABEL], { key: SLOT, noun: type }, path);
      const label = labelOf(value, path, false);
      if (!label.ok) problems.push(...label.problems);
      const room = roomProblem(batch, type, op.index);
      if (room !== null) problems.push(room);
      if (problems.length > 0 || !label.ok) return refused(...problems);
      claimLabel(batch, kinOf(type), id, label.write, op.index);
      const name = label.write.written ? label.write.label : undefined;
      return {
        ok: true,
        apply(draft) {
          const edit = ADD[type](draft.script, name);
          if (edit.id !== id) throw new Error(`apply_edits: ${type} ${id} came out as ${edit.id}`);
          draft.script = edit.script;
          recordThing(draft, edit.parts, { type, id, change: 'created' });
        },
      };
    },
  };
}

function patch(type: Slotted): OpHandler<'patch'> {
  return {
    validate(op, id, batch) {
      const path = valuePath(op.index);
      const problems = keyProblems(op.value, [LABEL], { key: SLOT, noun: type }, path);
      const label = labelOf(op.value, path, true);
      if (!label.ok) problems.push(...label.problems);
      else if (!label.write.written)
        problems.push(problem(path, 'missingField', `A patch of a ${type} writes its label.`));
      if (problems.length > 0 || !label.ok) return refused(...problems);
      claimLabel(batch, kinOf(type), id, label.write, op.index);
      return {
        ok: true,
        apply(draft) {
          const before = draft.script;
          draft.script = relabelled(before, id, label.write);
          const same = draft.script === before;
          recordThing(draft, same ? [] : ['rules'], { type, id, change: same ? 'unchanged' : 'patched' });
        },
      };
    },
  };
}

const isSlotted = (row: ThingRow): row is ThingRow & { readonly slot: number } => 'slot' in row;

function slottedHandler(type: Slotted, prefix: string) {
  return thingHandler({
    type,
    target: type,
    prefix,
    view: (row) =>
      isSlotted(row) ? { slot: row.slot, ...(row.label === undefined ? {} : { label: row.label }) } : {},
    describe: (row) => (isSlotted(row) ? `${type} slot ${row.slot}${labelText(row.label)}` : type),
    create: create(type),
    patch: patch(type),
  });
}

/** Signals and tributes: made at the lowest free slot of the game's, renamed, deleted. */
export const SIGNAL_HANDLER = slottedHandler('signal', 'sg');
export const TRIBUTE_HANDLER = slottedHandler('tribute', 'tr');
