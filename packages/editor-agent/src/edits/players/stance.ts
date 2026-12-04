import { jsonFingerprint, Stance } from '@open-northland/data';
import { setStance, stanceOf } from '@open-northland/editor/players';
import type { ScriptDocument } from '@open-northland/map-format';
import { pairText, stanceId, stancePair } from '../../players/index.js';
import { ETAG_LENGTH } from '../../script/index.js';
import { unknownKeys } from '../envelope.js';
import type { EntityHandler, OpHandler } from '../handler.js';
import { type Problem, problem, sent } from '../problems.js';
import { valuePath } from '../things.js';
import { unknownSeatsRefusal } from './seats.js';

const STANCE = 'stance';
const MUTUAL = 'mutual';
const ID_FORM = '"from->to", two seats of the scope: "2->0" is the stance of seat 2 toward seat 0';

/** Every ordered pair of the scope's seats, by its id. */
function pairs(script: ScriptDocument): Map<string, { readonly id: string }> {
  const seats = script.seats.map((entry) => entry.seat);
  const ids = seats.flatMap((from) => seats.filter((to) => to !== from).map((to) => stanceId(from, to)));
  return new Map(ids.map((id) => [id, { id }]));
}

function pairOf(id: string): { readonly from: number; readonly to: number } {
  const pair = stancePair(id);
  if (pair === null) throw new Error(`apply_edits: no stance pair ${id}`);
  return pair;
}

const patch: OpHandler<'patch'> = {
  validate(op, id, _batch) {
    const path = valuePath(op.index);
    const problems: Problem[] = unknownKeys(op.value, [STANCE, MUTUAL], path);
    const stance = Stance.safeParse(op.value[STANCE]);
    if (!stance.success) {
      const written = op.value[STANCE];
      const code = written === undefined ? 'missingField' : 'invalidValue';
      problems.push(
        problem(
          [...path, STANCE],
          code,
          `got ${sent(written)}. stance takes ${Stance.options.map((each) => `"${each}"`).join(', ')}.`,
        ),
      );
    }
    const mutual = op.value[MUTUAL] ?? false;
    if (typeof mutual !== 'boolean')
      problems.push(
        problem(
          [...path, MUTUAL],
          'invalidValue',
          `got ${sent(mutual)}. mutual takes true to write the stance both ways.`,
        ),
      );
    if (problems.length > 0 || !stance.success || typeof mutual !== 'boolean') return { ok: false, problems };
    const { from, to } = pairOf(id);
    return {
      ok: true,
      apply(draft) {
        const held =
          stanceOf(draft.script, from, to) === stance.data &&
          (!mutual || stanceOf(draft.script, to, from) === stance.data);
        const next = held ? draft.script : setStance(draft.script, from, to, stance.data, mutual);
        const changed = next !== draft.script;
        if (changed) {
          draft.script = next;
          draft.parts.add('seats');
        }
        draft.touched.push({ type: 'stance', id, change: changed ? 'patched' : 'unchanged' });
      },
    };
  },
};

/** The stance one seat holds toward another at the start; a pair without a row is neutral. Each way
 *  is its own entity, `mutual` writes both. */
export const STANCE_HANDLER: EntityHandler = {
  newId: () => ({ prefix: '', taken: () => [] }),
  stored: ({ script }) => pairs(script),
  missing: (id, { script }) => unknownSeatsRefusal(script, id, ID_FORM),
  etag: ({ script }, id) => {
    const { from, to } = pairOf(id);
    return jsonFingerprint(stanceOf(script, from, to)).slice(0, ETAG_LENGTH);
  },
  current: ({ script }, id) => {
    const { from, to } = pairOf(id);
    return JSON.stringify({ stance: stanceOf(script, from, to) });
  },
  summary: (id, _touches, draft) => {
    const { from, to } = pairOf(id);
    return `stance ${pairText(draft.script, from, to)}`;
  },
  ops: { patch },
};
