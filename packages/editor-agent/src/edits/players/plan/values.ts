import type { Seat } from '@open-northland/data';
import type { PlanCondition, PlanTask } from '@open-northland/editor/players';
import { AI_ANY_HOUSE, AiCondition, AiTask } from '@open-northland/map-format';
import type { z } from 'zod';
import type { Batch } from '../../batch.js';
import type { JsonPath, Problem } from '../../problems.js';
import { problem, sent } from '../../problems.js';
import { contentIn } from '../../units/value.js';
import { seatProblem } from '../seats.js';
import { batchSignal, batchSignalSlots, conditionNames } from './state.js';

/** The fixed answers a reference to a condition may give instead of a slot. */
const FIXED_REFS: ReadonlySet<unknown> = new Set(['always', 'never']);

/** What a plan's references resolve against: the seat whose plan it is, the slots its conditions hold
 *  once the op is applied, and the batch whose add_condition ops gave $names. */
export interface RefScope {
  readonly seat: Seat;
  readonly slots: ReadonlySet<number>;
  readonly batch: Batch;
}

type Resolved =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly problem: Problem };

const heldText = (slots: ReadonlySet<number>): string =>
  slots.size === 0
    ? 'The plan holds no condition yet.'
    : `The plan holds the slots ${[...slots].sort((a, b) => a - b).join(', ')}.`;

/** The slot, `"always"` or `"never"` a reference written as one of those or as a `$name` stands for;
 *  `slotOnly` for a delay's `of`, which names a condition. */
function resolveRef(written: unknown, path: JsonPath, scope: RefScope, slotOnly = false): Resolved {
  if (written === null) return { ok: true, value: null };
  if (!slotOnly && FIXED_REFS.has(written)) return { ok: true, value: written };
  if (typeof written === 'string' && written.startsWith('$')) {
    const named = conditionNames(scope.batch).get(written);
    if (named === undefined) {
      const message = `got "${written}". No add_condition before this op gives it; an add_condition with "as" comes first in the batch.`;
      return { ok: false, problem: problem(path, 'unknownSlot', message) };
    }
    if (named.seat !== scope.seat) {
      const message = `got "${written}", a condition of seat ${named.seat}'s plan. A plan names only its own conditions.`;
      return { ok: false, problem: problem(path, 'unknownSlot', message) };
    }
    return { ok: true, value: named.slot };
  }
  if (typeof written === 'number' && scope.slots.has(written)) return { ok: true, value: written };
  const takes = slotOnly ? 'a condition slot or $name' : 'a condition slot, a $name, "always" or "never"';
  const code = typeof written === 'number' ? 'unknownSlot' : 'invalidValue';
  return {
    ok: false,
    problem: problem(path, code, `got ${sent(written)}. It takes ${takes}. ${heldText(scope.slots)}`),
  };
}

/** The place kind each place field of a plan row takes. */
const PLACE_FIELDS: Readonly<Record<string, string>> = {
  area: 'area',
  idleArea: 'area',
  rally: 'point',
  point: 'point',
};
const GROUP_FIELD = 'group';
const SIGNAL_FIELD = 'signal';
const SEAT_FIELDS = ['seat', 'from', 'to', 'seer', 'seen'] as const;
const ANY_SEAT = 'any';

/** `raw` with its condition references and $names of places and groups as the format writes them. */
export function resolveRow(
  raw: Readonly<Record<string, unknown>>,
  path: JsonPath,
  scope: RefScope,
): { readonly row: Record<string, unknown>; readonly problems: readonly Problem[] } {
  const row: Record<string, unknown> = { ...raw };
  const problems: Problem[] = [];
  const ref = (written: unknown, at: JsonPath, slotOnly = false) => {
    const resolved = resolveRef(written, at, scope, slotOnly);
    if (!resolved.ok) problems.push(resolved.problem);
    return resolved.ok ? resolved.value : written;
  };
  if ('condition' in raw) row.condition = ref(raw.condition, [...path, 'condition']);
  if ('of' in raw) row.of = ref(raw.of, [...path, 'of'], true);
  // Of the rows only a combined condition holds a list of conditions.
  if (Array.isArray(raw.conditions))
    row.conditions = raw.conditions.map((each: unknown, at) => ref(each, [...path, 'conditions', at]));
  for (const key of [...Object.keys(PLACE_FIELDS), GROUP_FIELD, SIGNAL_FIELD]) {
    const written = raw[key];
    if (typeof written !== 'string') continue;
    const target = key === GROUP_FIELD ? 'people' : key === SIGNAL_FIELD ? 'signal' : 'place';
    const resolved = scope.batch.resolve(written, target, [...path, key]);
    if (resolved.ok) row[key] = resolved.id;
    else problems.push(resolved.problem);
  }
  return { row, problems };
}

function issueProblems(issues: readonly z.core.$ZodIssue[], raw: unknown, path: JsonPath): Problem[] {
  return issues.map((issue) => {
    const keys = issue.path.filter((key): key is string | number => typeof key !== 'symbol');
    return problem(
      [...path, ...keys],
      'invalidValue',
      `${issue.message.replace(/\.$/u, '')}; the row was ${sent(raw)}.`,
    );
  });
}

export type RowParse<Row> =
  | { readonly ok: true; readonly row: Row }
  | { readonly ok: false; readonly problems: readonly Problem[] };

export function parseCondition(row: unknown, path: JsonPath): RowParse<PlanCondition> {
  const parsed = AiCondition.safeParse(row);
  return parsed.success
    ? { ok: true, row: parsed.data }
    : { ok: false, problems: issueProblems(parsed.error.issues, row, path) };
}

export function parseTask(row: unknown, path: JsonPath): RowParse<PlanTask> {
  const parsed = AiTask.safeParse(row);
  return parsed.success
    ? { ok: true, row: parsed.data }
    : { ok: false, problems: issueProblems(parsed.error.issues, row, path) };
}

/** What a parsed row names, checked against the scope as the batch leaves it: its places, group,
 *  signal, seats and content names. */
export function rowProblems(row: PlanCondition | PlanTask, path: JsonPath, batch: Batch): Problem[] {
  const fields: Readonly<Record<string, unknown>> = { ...row };
  const problems: Problem[] = [];
  const { script } = batch.documents;
  for (const [key, kind] of Object.entries(PLACE_FIELDS)) {
    const id = fields[key];
    if (typeof id !== 'string') continue;
    const found = batch.missing(id, 'place', [...path, key], kind);
    if (found !== null) problems.push(found);
  }
  const group = fields[GROUP_FIELD];
  if (typeof group === 'string') {
    const found = batch.missing(group, 'people', [...path, GROUP_FIELD]);
    if (found !== null) problems.push(found);
  }
  const signal = fields[SIGNAL_FIELD];
  if (typeof signal === 'string' && batchSignal(batch, signal) === null) {
    const held =
      [...batchSignalSlots(batch)].map(([id, slot]) => `${id} (slot ${slot})`).join(', ') || 'none';
    const message = `got "${signal}". A signal condition waits for a signal of the scope, or one a create of this batch gives by its $name, and takes its slot. Signals: ${held}.`;
    problems.push(problem([...path, SIGNAL_FIELD], 'unknownId', message));
  }
  for (const key of SEAT_FIELDS) {
    const seat = fields[key];
    if (seat === undefined || seat === ANY_SEAT) continue;
    const found = seatProblem(script, seat, [...path, key]);
    if (found !== null) problems.push(found);
  }
  const { names } = batch.ports.content;
  const content = (key: string, pool: readonly string[], shown: 'tribe' | 'job' | 'houseType') => {
    const written = fields[key];
    if (written === undefined || written === AI_ANY_HOUSE) return;
    const checked = contentIn(written, pool, shown, [...path, key], batch);
    if (!checked.ok) problems.push(...checked.problems);
  };
  content('tribe', names.tribes, 'tribe');
  content('job', names.jobs, 'job');
  content('houseType', names.buildings, 'houseType');
  return problems;
}
