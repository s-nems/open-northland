import { MAP_AI_CONDITION_SLOTS, MISSION_TRIBUTE_SLOTS } from '@open-northland/data';
import { addSignal, addTribute } from '@open-northland/editor/rules';
import { idNumber } from '@open-northland/map-format';
import { perSeatText } from '../reads/thing-rows.js';
import type { OpHandler, Validation } from './handler.js';
import { type JsonPath, type Problem, problem } from './problems.js';
import {
  claimLabel,
  isPerSeat,
  keyProblems,
  kinOf,
  LABEL,
  labelOf,
  labelText,
  PER_SEAT,
  perSeatOf,
  recordThing,
  roomProblem,
  rowsOf,
  thingHandler,
  valuePath,
  writePerSeat,
} from './things.js';

const SLOT = 'slot';
type Slotted = 'signal' | 'tribute';

const ADD = { signal: addSignal, tribute: addTribute } as const;
/** What a value of each slotted type writes: a tribute may stand once for every seat, a signal not. */
const KEYS: Readonly<Record<Slotted, readonly string[]>> = {
  signal: [LABEL],
  tribute: [LABEL, PER_SEAT],
};
const PATCH_TEXTS: Readonly<Record<Slotted, string>> = {
  signal: 'its label only: {"label": ...}',
  tribute: 'its label or perSeat: {"label": ...}, {"perSeat": true}',
};
const refused = (...problems: readonly Problem[]): Validation => ({ ok: false, problems });

/** perSeat as a type that does not take it reads it: left, its key refused as unknown. */
const LEFT = { ok: true, perSeat: undefined } as const;
const perSeatIn = (type: Slotted, value: Readonly<Record<string, unknown>>, path: JsonPath) =>
  KEYS[type].includes(PER_SEAT) ? perSeatOf(value, path) : LEFT;
const keyHint = (key: string): string =>
  key === PER_SEAT ? 'A signal stands once; its setSignal line names the seat whose plan reads it. ' : '';

function create(type: Slotted): OpHandler<'create'> {
  return {
    validate(op, id, batch) {
      const path = valuePath(op.index);
      const value = op.value ?? {};
      const problems = keyProblems(value, KEYS[type], { key: SLOT, noun: type }, path, keyHint);
      const label = labelOf(value, path, false);
      if (!label.ok) problems.push(...label.problems);
      const perSeat = perSeatIn(type, value, path);
      if (!perSeat.ok) problems.push(perSeat.problem);
      const room = roomProblem(batch, type, op.index);
      if (room !== null) problems.push(room);
      if (problems.length > 0 || !label.ok || !perSeat.ok) return refused(...problems);
      claimLabel(batch, { type, kin: kinOf(type) }, id, label.write, op.index);
      return {
        ok: true,
        apply(draft) {
          const edit = ADD[type](draft.script, undefined);
          if (edit.id !== id) throw new Error(`apply_edits: ${type} ${id} came out as ${edit.id}`);
          draft.script = edit.script;
          writePerSeat(draft, id, perSeat.perSeat);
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
      const problems = keyProblems(op.value, KEYS[type], { key: SLOT, noun: type }, path, keyHint);
      const label = labelOf(op.value, path, true);
      const perSeat = perSeatIn(type, op.value, path);
      if (!perSeat.ok) problems.push(perSeat.problem);
      if (!label.ok) problems.push(...label.problems);
      else if (!label.write.written && perSeat.ok && perSeat.perSeat === undefined)
        problems.push(problem(path, 'missingField', `A patch of a ${type} writes ${PATCH_TEXTS[type]}.`));
      if (problems.length > 0 || !label.ok || !perSeat.ok) return refused(...problems);
      claimLabel(batch, { type, kin: kinOf(type) }, id, label.write, op.index);
      return {
        ok: true,
        apply(draft) {
          const before = draft.script;
          writePerSeat(draft, id, perSeat.perSeat);
          // The label step writes the label and reports it changed.
          const changed = draft.script !== before;
          recordThing(draft, changed ? ['rules'] : [], {
            type,
            id,
            change: changed ? 'patched' : 'unchanged',
          });
        },
      };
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
    view: (row) => ({
      ...(row.label === undefined ? {} : { label: row.label }),
      ...(isPerSeat(row) ? { [PER_SEAT]: true } : {}),
    }),
    describe: (row) => `${type} slot ${idNumber(row.id)}${labelText(row.label)}${perSeatText(row)}`,
    create: create(type),
    patch: patch(type),
  });
}

/** Signals and tributes: made at the lowest free slot of the game's, which the id's number is,
 *  renamed, deleted; a tribute made one for every seat or one for all. */
export const SIGNAL_HANDLER = slottedHandler('signal', 'sg');
export const TRIBUTE_HANDLER = slottedHandler('tribute', 'tr');
