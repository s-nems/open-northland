import { planOf } from '@open-northland/editor/players';
import {
  type ComputerSeat,
  ComputerSeat as ComputerSeatSchema,
  computerReferences,
  conditionRef,
  conditionSlot,
} from '@open-northland/map-format';
import {
  conditionRow,
  planEtag,
  planNames,
  planSettingsText,
  settingEtag,
  taskRow,
} from '../../../players/index.js';
import type { AgentPorts } from '../../../ports/index.js';
import type { RuleReading } from '../../../script/index.js';
import type { Batch } from '../../batch.js';
import type { Draft, EntityHandler, OpHandler, Touch } from '../../handler.js';
import { type JsonPath, type Problem, problem, sent } from '../../problems.js';
import { valuePath } from '../../things.js';
import { unknownSeatsRefusal } from '../seats.js';
import { ROW_OPS } from './ops.js';
import {
  batchSignal,
  notOfferedProblem,
  seatDraft,
  seatOf,
  seatTribe,
  seatTribeNote,
  takesSeatTribe,
} from './state.js';
import { type RefScope, resolveRow, rowProblems } from './values.js';
import { planWrite, withNotes } from './write.js';

const ID_FORM = 'the number of a seat of the scope, as read_players prints it';

/** The conditions of `plan` whose slot an earlier one holds already, by index, with the slot: a
 *  condition's id and the signal a signal condition waits for both carry the game's slot. */
function slotsHeldTwice(plan: ComputerSeat): Map<number, number> {
  const held = new Set<number>();
  const twice = new Map<number, number>();
  for (const [index, row] of plan.conditions.entries()) {
    const slot = conditionSlot(row);
    if (held.has(slot)) twice.set(index, slot);
    held.add(slot);
  }
  return twice;
}

/** The loader's fixed answers a reference may give in place of a condition. */
const FIXED_REFS: ReadonlySet<string> = new Set(['always', 'never']);

/** Whether reference `value` names a condition of `refs` or a fixed answer. */
const named = (value: string, refs: ReadonlySet<string>): boolean => FIXED_REFS.has(value) || refs.has(value);

/** A whole plan's problems once parsed: slots held twice, references to conditions it does not hold,
 *  and what each row names. */
function planProblems(plan: ComputerSeat, path: JsonPath, batch: Batch): Problem[] {
  const refs = new Set<string>(plan.conditions.map(conditionRef));
  const problems: Problem[] = [...slotsHeldTwice(plan)].map(([index, slot]) =>
    problem(
      [...path, 'conditions', index],
      'slotTaken',
      `slot ${slot} is held by an earlier condition; each condition holds its own slot, c${slot} and sg${slot} one slot alike.`,
    ),
  );
  for (const reference of computerReferences(plan))
    if (reference.names === 'condition' && reference.value !== null && !named(reference.value, refs))
      problems.push(
        problem(
          [...path, ...reference.path],
          'unknownCondition',
          `got ${reference.value}. The plan holds the conditions ${[...refs].join(', ') || 'none'}.`,
        ),
      );
  if (plan.idleArea !== undefined && plan.idleArea !== null) {
    const found = batch.missing(plan.idleArea, 'place', [...path, 'idleArea'], 'area');
    if (found !== null) problems.push(found);
  }
  for (const [index, row] of plan.conditions.entries())
    problems.push(...rowProblems(row, [...path, 'conditions', index], batch));
  for (const [index, row] of plan.tasks.entries())
    problems.push(...rowProblems(row, [...path, 'tasks', index], batch));
  return problems;
}

/** The plan a replace writes, its places and groups resolved, a spawn task without a tribe given the
 *  seat's with a note, and every row parsed; or its problems. */
function replacedPlan(
  value: Readonly<Record<string, unknown>>,
  seat: number,
  path: JsonPath,
  batch: Batch,
):
  | { readonly plan: ComputerSeat; readonly notes: readonly string[] }
  | { readonly problems: readonly Problem[] } {
  if (value.seat !== undefined && value.seat !== seat)
    return {
      problems: [
        problem(
          [...path, 'seat'],
          'invalidValue',
          `got ${sent(value.seat)}. The op's id names seat ${seat}; leave seat out.`,
        ),
      ],
    };
  // A replace names its conditions by the ids and signals it writes, so its references resolve against
  // those.
  const refs = new Set(
    (Array.isArray(value.conditions) ? value.conditions : []).flatMap((row: unknown) => {
      if (typeof row !== 'object' || row === null) return [];
      const id: unknown = Reflect.get(row, 'id');
      const signal = batchSignal(batch, Reflect.get(row, 'signal'));
      return [...(typeof id === 'string' ? [id] : []), ...(signal === null ? [] : [signal])];
    }),
  );
  const scope: RefScope = { seat, refs, batch };
  const problems: Problem[] = [];
  const notes: string[] = [];
  const tribe = seatTribe(batch, seat);
  const rows = (list: 'conditions' | 'tasks') =>
    (Array.isArray(value[list]) ? (value[list] as unknown[]) : []).map((row, index) => {
      if (typeof row !== 'object' || row === null || Array.isArray(row)) return row;
      const written = row as Record<string, unknown>;
      const resolved = resolveRow(written, [...path, list, index], scope);
      problems.push(...resolved.problems);
      if (list !== 'tasks' || !takesSeatTribe(written)) return resolved.row;
      notes.push(seatTribeNote(index, seat, tribe));
      return { ...resolved.row, tribe };
    });
  const idle =
    typeof value.idleArea === 'string' ? batch.resolve(value.idleArea, 'place', [...path, 'idleArea']) : null;
  if (idle !== null && !idle.ok) problems.push(idle.problem);
  const written = {
    ...value,
    seat,
    ...(Array.isArray(value.conditions) ? { conditions: rows('conditions') } : {}),
    ...(Array.isArray(value.tasks) ? { tasks: rows('tasks') } : {}),
    ...(idle?.ok === true ? { idleArea: idle.id } : {}),
  };
  if (problems.length > 0) return { problems };
  const parsed = ComputerSeatSchema.safeParse(written);
  if (!parsed.success)
    return {
      problems: parsed.error.issues.map((issue) => {
        const keys = issue.path.filter((key): key is string | number => typeof key !== 'symbol');
        const [list, index] = keys;
        const row =
          typeof list === 'string' && typeof index === 'number'
            ? Reflect.get(written, list)?.[index]
            : undefined;
        const shown = row === undefined ? '' : ` The row was ${sent(row)}.`;
        return problem([...path, ...keys], 'invalidValue', `${issue.message.replace(/\.$/u, '')}.${shown}`);
      }),
    };
  const found = planProblems(parsed.data, path, batch);
  return found.length > 0 ? { problems: found } : { plan: parsed.data, notes };
}

const replace: OpHandler<'replace'> = {
  validate(op, id, batch) {
    const seat = seatOf(id);
    const path = valuePath(op.index);
    const refused = notOfferedProblem(batch, seat, ['ops', op.index, 'id']);
    if (refused !== null) return { ok: false, problems: [refused] };
    const result = replacedPlan(op.value, seat, path, batch);
    if ('problems' in result) return { ok: false, problems: result.problems };
    const written = planWrite(batch, seatDraft(batch, seat), result.plan, 'planSwitch', 'replaced');
    return withNotes(written, result.notes);
  },
};

/** `plan of seat 2 | etag ... | standard`, then each row the batch wrote with its index and id, an
 *  attack's or defence's target as read_players prints it, and what it took away; the rows it left
 *  are read_players's to print. */
function planSummary(
  id: string,
  touches: readonly Touch[],
  draft: Draft,
  reading: RuleReading,
  ports: AgentPorts,
): string {
  const plan = planOf(draft.script, seatOf(id));
  if (plan === undefined) return `plan of seat ${id}: none`;
  const lines = [`plan of seat ${id} | etag ${planEtag(plan)} | ${planSettingsText(plan, reading)}`];
  const marks = touches.find((touch) => touch.planRows !== undefined)?.planRows;
  if (marks === undefined) return lines[0] ?? '';
  const names = planNames(plan, draft.script);
  for (const at of marks.conditions) lines.push(`+ conditions${conditionRow(plan, at, names, reading)}`);
  const areas = { script: draft.script, isHeadquarters: ports.content.checks.isHeadquarters };
  for (const at of marks.tasks) lines.push(`+ tasks${taskRow(plan, at, names, reading, areas)}`);
  const { removed } = marks;
  if (removed.conditions + removed.tasks > 0)
    lines.push(`- ${removed.conditions} conditions and ${removed.tasks} tasks it held are gone or changed`);
  const kept = plan.conditions.length + plan.tasks.length - marks.conditions.length - marks.tasks.length;
  if (kept > 0) lines.push(`${kept} rows as they were; read_players with seat ${id} prints the whole plan`);
  return lines.join('\n  ');
}

/** A seat's plan, written whole or row by row; the id is the seat's number. */
export const PLAN_HANDLER: EntityHandler = {
  newId: () => ({ prefix: '', taken: () => [] }),
  stored: ({ script }) =>
    new Map(script.seats.map((entry) => [String(entry.seat), { id: String(entry.seat) }])),
  missing: (id, { script }) => unknownSeatsRefusal(script, id, ID_FORM),
  etag: ({ script }, id) => {
    const plan = planOf(script, seatOf(id));
    return plan === undefined ? settingEtag(undefined) : planEtag(plan);
  },
  current: ({ script }, id) => JSON.stringify(planOf(script, seatOf(id)) ?? null),
  summary: planSummary,
  ops: { replace, ...ROW_OPS },
};
