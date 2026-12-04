import type { Seat } from '@open-northland/data';
import {
  type AiCondition,
  type ComputerSeat,
  type ConditionRef,
  conditionRef,
  idNumber,
  type RuleId,
  type ScriptDocument,
  type SignalId,
  storedIn,
} from '@open-northland/map-format';
import { holdOf } from '../../players/plan/drawings.js';
import type { TaskKind } from '../../players/plan/fields.js';
import { signalLines } from '../script/thing-lines.js';
import type { ScriptIndex } from '../script/used-by.js';

/** How many runnable tasks of each kind; a kind without one is absent. */
export type TaskCounts = Readonly<Partial<Record<TaskKind, number>>>;

/** A rule that raises or lowers a signal a plan's condition depends on. */
export interface PlanRaiser {
  readonly rule: RuleId;
  /** The game leaves the rule out, as `FlowLink.skipped` marks it. */
  readonly skipped: boolean;
}

/** The runnable tasks waiting for one condition, and the rules that set the signals it reads. */
export interface PlanRow {
  /** The condition the tasks name. */
  readonly ref: ConditionRef;
  /** The place in the plan's list of the condition `ref` names, null while none is there. */
  readonly condition: number | null;
  readonly tasks: TaskCounts;
  /** The places of those tasks in the plan's list of tasks, in list order. */
  readonly taskAt: readonly number[];
  /** In run order, each rule once. */
  readonly raisedBy: readonly PlanRaiser[];
}

/** What a computer seat's plan card prints: its standing tasks, then its conditional ones by condition. */
export interface PlanCard {
  readonly seat: Seat;
  readonly standing: TaskCounts;
  /** The places of the standing tasks in the plan's list of tasks, in list order. */
  readonly standingAt: readonly number[];
  /** In the order of the slots the game addresses the conditions by. */
  readonly rows: readonly PlanRow[];
}

const cards = new WeakMap<ScriptDocument, readonly PlanCard[]>();

/** The plan cards of the script `index` reads now, in seat order: one per seat with a task that can
 *  run. Built once per script object. */
export function planFlow(index: ScriptIndex): readonly PlanCard[] {
  const script = index.script();
  const known = cards.get(script);
  if (known !== undefined) return known;
  const built = script.computer.flatMap((plan) => planCard(plan, index) ?? []);
  cards.set(script, built);
  return built;
}

function planCard(plan: ComputerSeat, index: ScriptIndex): PlanCard | null {
  const standing = taskGroup();
  const byRef = new Map<ConditionRef, TaskGroup>();
  for (const [at, task] of plan.tasks.entries()) {
    const hold = holdOf(task);
    if (hold.kind === 'standing') add(standing, task.kind, at);
    // An unfilled condition keeps the map from loading, so its task runs no more than an inactive one.
    if (hold.kind !== 'conditional' || hold.condition === null) continue;
    const group = byRef.get(hold.condition) ?? taskGroup();
    byRef.set(hold.condition, group);
    add(group, task.kind, at);
  }
  if (standing.at.length === 0 && byRef.size === 0) return null;

  const holders = new Map<ConditionRef, AiCondition>();
  const holderAt = new Map<ConditionRef, number>();
  for (const [at, condition] of plan.conditions.entries()) {
    const ref = conditionRef(condition);
    if (holders.has(ref)) continue;
    holders.set(ref, condition);
    holderAt.set(ref, at);
  }
  const rows = [...byRef.entries()]
    .sort(([a], [b]) => idNumber(a) - idNumber(b))
    .map(
      ([ref, group]): PlanRow => ({
        ref,
        condition: holderAt.get(ref) ?? null,
        tasks: group.counts,
        taskAt: group.at,
        raisedBy: raisers(readSignals(ref, holders), plan.seat, index),
      }),
    );
  return { seat: plan.seat, standing: standing.counts, standingAt: standing.at, rows };
}

/** Tasks gathered under one heading: how many of each kind, and their places in the plan's list. */
interface TaskGroup {
  readonly counts: Partial<Record<TaskKind, number>>;
  readonly at: number[];
}

const taskGroup = (): TaskGroup => ({ counts: {}, at: [] });

function add(group: TaskGroup, kind: TaskKind, at: number): void {
  group.counts[kind] = (group.counts[kind] ?? 0) + 1;
  group.at.push(at);
}

/** The signals the condition `ref` names reads, directly or through the conditions it joins or counts
 *  its delay from; each condition is visited once, so a loop of references ends. */
function readSignals(
  ref: ConditionRef,
  holders: ReadonlyMap<ConditionRef, AiCondition>,
): readonly SignalId[] {
  const signals: SignalId[] = [];
  const seen = new Set<ConditionRef>();
  const pending = [ref];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (seen.has(next)) continue;
    seen.add(next);
    const condition = holders.get(next);
    if (condition?.kind === 'signalRaised') signals.push(condition.signal);
    else if (condition?.kind === 'delayedChange' && condition.of !== null) pending.push(condition.of);
    else if (condition?.kind === 'combined')
      for (const joined of condition.conditions)
        if (joined !== null && joined !== 'always' && joined !== 'never') pending.push(joined);
  }
  return signals;
}

/** The rules whose lines raise or lower one of `signals` for `seat`'s plan, each once, in run order. */
function raisers(signals: readonly SignalId[], seat: Seat, index: ScriptIndex): readonly PlanRaiser[] {
  const found = new Map<RuleId, PlanRaiser>();
  for (const signal of signals)
    for (const lines of signalLines(index, signal).lines.values())
      for (const line of lines) {
        const action = index.rule(line.rule)?.rule.actions[line.index];
        // A line reaches the plan of the seat it names; an unfilled seat keeps the map from loading, so it
        // reaches none.
        if (action === undefined || storedIn(action, 'seat') !== seat) continue;
        found.set(line.rule, { rule: line.rule, skipped: line.skipped });
      }
  const run = (rule: RuleId): number => index.rule(rule)?.run ?? Number.POSITIVE_INFINITY;
  return [...found.values()].sort((a, b) => run(a.rule) - run(b.rule));
}
