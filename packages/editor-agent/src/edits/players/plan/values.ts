import type { Seat } from '@open-northland/data';
import type { PlanCondition, PlanTask } from '@open-northland/editor/players';
import { AiCondition, AiTask } from '@open-northland/map-format';
import type { z } from 'zod';
import type { Batch } from '../../batch.js';
import { whoNameProblem } from '../../content-names.js';
import type { JsonPath, Problem } from '../../problems.js';
import { problem, sent } from '../../problems.js';
import { contentIn } from '../../units/value.js';
import { seatProblem } from '../seats.js';
import { batchSignal, conditionNames, signalsText } from './state.js';

/** The fixed answers a reference to a condition may give instead of a condition. */
const FIXED_REFS: ReadonlySet<unknown> = new Set(['always', 'never']);

/** What a plan's references resolve against: the seat whose plan it is, what names its conditions once
 *  the op is applied (an id, or the signal a signal condition waits for), and the batch whose
 *  add_condition ops gave $names. */
export interface RefScope {
  readonly seat: Seat;
  readonly refs: ReadonlySet<string>;
  readonly batch: Batch;
}

type Resolved =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly problem: Problem };

const heldText = (refs: ReadonlySet<string>): string =>
  refs.size === 0
    ? 'The plan holds no condition yet.'
    : `The plan holds the conditions ${[...refs].join(', ')}.`;

/** The condition, `"always"` or `"never"` a reference written as one of those or as a `$name` stands
 *  for: a condition by its id, a signal condition by its signal; `conditionOnly` for a delay's `of`. */
function resolveRef(written: unknown, path: JsonPath, scope: RefScope, conditionOnly = false): Resolved {
  if (written === null) return { ok: true, value: null };
  if (!conditionOnly && FIXED_REFS.has(written)) return { ok: true, value: written };
  if (typeof written === 'string' && written.startsWith('$')) {
    const named = conditionNames(scope.batch).get(written);
    if (named !== undefined && named.seat !== scope.seat) {
      const message = `got "${written}", a condition of seat ${named.seat}'s plan. A plan names only its own conditions.`;
      return { ok: false, problem: problem(path, 'unknownCondition', message) };
    }
    const ref = named?.ref ?? batchSignal(scope.batch, written);
    if (ref !== null && scope.refs.has(ref)) return { ok: true, value: ref };
    const message = `got "${written}". No add_condition before this op gives it, nor a signal create a condition of the plan waits for; an add_condition with "as" comes first in the batch.`;
    return { ok: false, problem: problem(path, 'unknownCondition', message) };
  }
  if (typeof written === 'string' && scope.refs.has(written)) return { ok: true, value: written };
  const takes = conditionOnly
    ? 'a condition id, the signal of a signal condition, or a $name'
    : 'a condition id, the signal of a signal condition, a $name, "always" or "never"';
  const code = typeof written === 'string' ? 'unknownCondition' : 'invalidValue';
  return {
    ok: false,
    problem: problem(path, code, `got ${sent(written)}. It takes ${takes}. ${heldText(scope.refs)}`),
  };
}

/** The place kind each place field of a plan row takes. */
const PLACE_FIELDS: Readonly<Record<string, string>> = {
  area: 'area',
  idleArea: 'area',
  rally: 'point',
  point: 'point',
  landAt: 'point',
};
/** The points a patrol walks through. */
const ROUND_FIELD = 'points';
/** The people group a spawn task's people join, or `none`. */
const INTO_FIELD = 'into';
const NO_GROUP = 'none';
const SIGNAL_FIELD = 'signal';
/** The script things a field of a plan row names by its own name: a counter condition's counter and the
 *  rule a task switches on. */
const THING_FIELDS = { counter: 'counter', rule: 'rule' } as const;
/** Whom a spawn task makes. */
const FIGURE_FIELD = 'figure';
const SEAT_FIELDS = ['seat', 'from', 'to', 'seer', 'seen', 'victim', 'attacker', 'target'] as const;
/** The seat form of a range condition that counts every seat but the plan's own. */
const OTHER_SEATS = 'others';

/** `raw` with its condition references and $names of places and groups as the format writes them. */
export function resolveRow(
  raw: Readonly<Record<string, unknown>>,
  path: JsonPath,
  scope: RefScope,
): { readonly row: Record<string, unknown>; readonly problems: readonly Problem[] } {
  const row: Record<string, unknown> = { ...raw };
  const problems: Problem[] = [];
  const ref = (written: unknown, at: JsonPath, conditionOnly = false) => {
    const resolved = resolveRef(written, at, scope, conditionOnly);
    if (!resolved.ok) problems.push(resolved.problem);
    return resolved.ok ? resolved.value : written;
  };
  if ('condition' in raw) row.condition = ref(raw.condition, [...path, 'condition']);
  if ('of' in raw) row.of = ref(raw.of, [...path, 'of'], true);
  // Of the rows only a combined condition holds a list of conditions.
  if (Array.isArray(raw.conditions))
    row.conditions = raw.conditions.map((each: unknown, at) => ref(each, [...path, 'conditions', at]));
  for (const key of [...Object.keys(PLACE_FIELDS), INTO_FIELD, SIGNAL_FIELD]) {
    const written = raw[key];
    if (typeof written !== 'string' || (key === INTO_FIELD && written === NO_GROUP)) continue;
    const target = key === INTO_FIELD ? 'people' : key === SIGNAL_FIELD ? 'signal' : 'place';
    const resolved = scope.batch.resolve(written, target, [...path, key]);
    if (resolved.ok) row[key] = resolved.id;
    else problems.push(resolved.problem);
  }
  for (const [key, target] of Object.entries(THING_FIELDS)) {
    const written = raw[key];
    if (typeof written !== 'string') continue;
    const resolved = scope.batch.resolve(written, target, [...path, key]);
    if (resolved.ok) row[key] = resolved.id;
    else problems.push(resolved.problem);
  }
  // Of the rows only a patrol holds a list of places.
  if (Array.isArray(raw[ROUND_FIELD]))
    row[ROUND_FIELD] = raw[ROUND_FIELD].map((written: unknown, at) => {
      if (typeof written !== 'string') return written;
      const resolved = scope.batch.resolve(written, 'place', [...path, ROUND_FIELD, at]);
      if (resolved.ok) return resolved.id;
      problems.push(resolved.problem);
      return written;
    });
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
  const round = fields[ROUND_FIELD];
  if (Array.isArray(round))
    for (const [at, id] of round.entries()) {
      if (typeof id !== 'string') continue;
      const found = batch.missing(id, 'place', [...path, ROUND_FIELD, at], 'point');
      if (found !== null) problems.push(found);
    }
  const group = fields[INTO_FIELD];
  if (typeof group === 'string' && group !== NO_GROUP) {
    const found = batch.missing(group, 'people', [...path, INTO_FIELD], 'people');
    if (found !== null) problems.push(found);
  }
  for (const [key, target] of Object.entries(THING_FIELDS)) {
    const id = fields[key];
    if (typeof id !== 'string') continue;
    const found = batch.missing(id, target, [...path, key]);
    if (found !== null) problems.push(found);
  }
  const signal = fields[SIGNAL_FIELD];
  if (typeof signal === 'string' && batchSignal(batch, signal) === null) {
    const message = `got "${signal}". A signal condition waits for a signal of the scope, or one a create of this batch gives by its $name. Signals: ${signalsText(batch)}.`;
    problems.push(problem([...path, SIGNAL_FIELD], 'unknownId', message));
  }
  for (const key of SEAT_FIELDS) {
    const seat = fields[key];
    if (seat === undefined || seat === OTHER_SEATS) continue;
    const found = seatProblem(script, seat, [...path, key]);
    if (found !== null) problems.push(found);
  }
  const { names } = batch.ports.content;
  const who = whoNameProblem(fields[FIGURE_FIELD], [...path, FIGURE_FIELD], batch.ports.content);
  if (who !== null) problems.push(who);
  const content = (key: string, pool: readonly string[], shown: 'houseType' | 'good' | 'vehicleType') => {
    const written = fields[key];
    if (written === undefined) return;
    const checked = contentIn(written, pool, shown, [...path, key], batch);
    if (!checked.ok) problems.push(...checked.problems);
  };
  content('houseType', names.buildings, 'houseType');
  content('good', names.goods, 'good');
  content('vehicleType', names.vehicles, 'vehicleType');
  return problems;
}
