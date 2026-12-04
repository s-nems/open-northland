import { MAP_AI_CONDITION_SLOTS, MISSION_TRIBUTE_SLOTS } from '@open-northland/data';
import { addSignal, addTribute } from '@open-northland/editor/rules';
import { idNumber } from '@open-northland/map-format';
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
  roomProblem,
  rowsOf,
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
      claimLabel(batch, { type, kin: kinOf(type) }, id, label.write, op.index);
      return {
        ok: true,
        apply(draft) {
          const edit = ADD[type](draft.script, undefined);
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
        problems.push(
          problem(path, 'missingField', `A patch of a ${type} writes its label only: {"label": ...}.`),
        );
      if (problems.length > 0 || !label.ok) return refused(...problems);
      claimLabel(batch, { type, kin: kinOf(type) }, id, label.write, op.index);
      // The label step writes the label and reports it changed.
      return { ok: true, apply: (draft) => recordThing(draft, [], { type, id, change: 'unchanged' }) };
    },
  };
}

/** The slots the game has for each slotted type, which the number of its id names. */
const SLOTS: Readonly<Record<Slotted, number>> = {
  signal: MAP_AI_CONDITION_SLOTS,
  tribute: MISSION_TRIBUTE_SLOTS,
};

function slottedHandler(type: Slotted, prefix: string) {
  return thingHandler({
    type,
    target: type,
    ids: {
      newId: (_op, documents) => ({
        prefix,
        taken: () => rowsOf(documents.script, type).map((row) => row.id),
        slots: SLOTS[type],
      }),
    },
    view: (row) => (row.label === undefined ? {} : { label: row.label }),
    describe: (row) => `${type} slot ${idNumber(row.id)}${labelText(row.label)}`,
    create: create(type),
    patch: patch(type),
  });
}

/** Signals and tributes: made at the lowest free slot of the game's, which the id's number is,
 *  renamed, deleted. */
export const SIGNAL_HANDLER = slottedHandler('signal', 'sg');
export const TRIBUTE_HANDLER = slottedHandler('tribute', 'tr');
