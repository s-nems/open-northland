import { MAP_AI_COMBINED_CONDITIONS, MAP_AI_CONDITION_SLOTS, onSeatPeople } from '@open-northland/data';
import {
  AiCondition,
  AiTask,
  type ComputerSeat,
  type ConditionId,
  type ConditionRef,
  conditionRef,
  conditionSlot,
  idNumber,
  MAX_LABEL_CHARS,
  MAX_LIST_ENTRIES,
  PATROL_POINTS_MAX,
  PATROL_POINTS_MIN,
  type ScriptDocument,
  type SignalId,
} from '@open-northland/map-format';
import { addSignalAt } from '../../rules/script/things.js';
import {
  ARCHERS_FIELD,
  blankCondition,
  blankTask,
  type ConditionKind,
  combinedIndex,
  FIGURE_FIELD,
  FULL_CREW,
  isPlanCondition,
  isPlanFlag,
  isSoldierBound,
  NO_SOLDIER_CAP,
  type PlanCondition,
  type PlanPeople,
  type PlanRef,
  type PlanTask,
  patrolPointIndex,
  type RowDefaults,
  type TaskKind,
  valueDefault,
} from './fields.js';
import { refUsers } from './read.js';

/**
 * Why a plan stays as it was: every condition slot or the task list is full, a name another condition
 * has or one longer than a name may be, a combined condition that joins as many conditions as the game
 * reads or would join none, a patrol that walks through as many points as a plan holds or would walk
 * through fewer than two.
 */
export type PlanRefusal =
  | { readonly refused: 'slotsFull' | 'tasksFull' | 'nameLong' }
  | { readonly refused: 'nameTaken'; readonly name: string }
  | { readonly refused: 'combinedFull' | 'combinedLast' }
  | { readonly refused: 'pointsFull' | 'pointsLast' };
export type PlanChange = { readonly plan: ComputerSeat } | PlanRefusal;

type Combined = Extract<PlanCondition, { kind: 'combined' }>;
type Patrol = Extract<PlanTask, { kind: 'patrol' }>;
type Require = Combined['require'];
/** How many conditions `not` and `either` join; the other ways join from one to the game's ten. */
const JOINED: Readonly<Partial<Record<Require, number>>> = { not: 1, either: 2 };

const at = <Row>(rows: readonly Row[], index: number, what: string): Row => {
  const row = rows[index];
  if (row === undefined) throw new RangeError(`plan: no ${what} ${index}`);
  return row;
};

/** The slots the conditions of `plan` hold: their ids' numbers, a signal condition's its signal's. */
export function heldSlots(plan: ComputerSeat): Set<number> {
  return new Set(plan.conditions.map(conditionSlot));
}

/** The lowest condition slot `held` lacks; null once every slot is held. */
function lowestFreeSlot(held: ReadonlySet<number>): number | null {
  for (let slot = 0; slot < MAP_AI_CONDITION_SLOTS; slot++) if (!held.has(slot)) return slot;
  return null;
}

/** The id of a new condition of `plan`: the lowest slot no condition of it holds, nor one of `taken`;
 *  null once every slot is held. */
export function freeConditionId(plan: ComputerSeat, taken: readonly number[] = []): ConditionId | null {
  const slot = lowestFreeSlot(new Set([...heldSlots(plan), ...taken]));
  return slot === null ? null : `c${slot}`;
}

/**
 * The signal a new signal condition of `plan` waits for, and `script` with it: the first signal whose
 * slot no condition of the plan holds, else a new one at the lowest slot free of both, which `script`
 * gains. Null while the plan holds every slot.
 */
export function signalForCondition(
  script: ScriptDocument,
  plan: ComputerSeat,
): { readonly script: ScriptDocument; readonly signal: SignalId } | null {
  const held = heldSlots(plan);
  const free = script.signals.find((signal) => !held.has(idNumber(signal.id)));
  if (free !== undefined) return { script, signal: free.id };
  const slot = lowestFreeSlot(new Set([...held, ...script.signals.map((signal) => idNumber(signal.id))]));
  if (slot === null) return null;
  const made = addSignalAt(script, slot, undefined);
  return made.id === null ? null : { script: made.script, signal: made.id };
}

/** `plan` with a new condition of `kind` at the end of its list, at the lowest free slot, or a signal
 *  condition waiting for the signal `defaults` names. */
export function addCondition(plan: ComputerSeat, kind: ConditionKind, defaults: RowDefaults): PlanChange {
  const id = freeConditionId(plan);
  if (id === null) return { refused: 'slotsFull' };
  const first = plan.conditions[0];
  const of = first === undefined ? null : conditionRef(first);
  const row = blankCondition(kind, id, of, defaults);
  if (row === null) return { refused: 'slotsFull' };
  return { plan: { ...plan, conditions: [...plan.conditions, row] } };
}

/** `plan` with a new task of `kind` at the end of its tasks. */
export function addTask(plan: ComputerSeat, kind: TaskKind, defaults: RowDefaults): PlanChange {
  if (plan.tasks.length >= MAX_LIST_ENTRIES) return { refused: 'tasksFull' };
  return { plan: { ...plan, tasks: [...plan.tasks, blankTask(kind, defaults)] } };
}

/** `row` with `field` holding `value`, checked against the format; a combined condition's
 *  `conditions.<n>` is one of its references, a patrol's `points.<n>` one of its points, a soldiers'
 *  task's `min` and `max` lie in its `soldiers`, and a cap of none, a full tower crew and a flag that is
 *  off are the absent field. Throws for a value the row's field cannot hold. */
export function withPlanField<Row extends PlanCondition | PlanTask>(
  row: Row,
  field: string,
  value: unknown,
): Row {
  const joined = combinedIndex(field);
  if (joined !== null) {
    if (row.kind !== 'combined') throw new RangeError(`plan: ${row.kind} joins no condition`);
    const conditions = row.conditions.map((ref, index) => (index === joined ? value : ref));
    return AiCondition.parse({ ...row, conditions }) as Row;
  }
  const point = patrolPointIndex(field);
  if (point !== null) {
    if (row.kind !== 'patrol') throw new RangeError(`plan: ${row.kind} walks through no point`);
    const points = row.points.map((each, index) => (index === point ? value : each));
    return AiTask.parse({ ...row, points }) as Row;
  }
  if ('soldiers' in row && isSoldierBound(row, field)) {
    const absent = value === undefined || (field === 'max' && value === NO_SOLDIER_CAP);
    const soldiers = absent ? withoutField(row.soldiers, field) : { ...row.soldiers, [field]: value };
    return AiTask.parse({ ...row, soldiers }) as Row;
  }
  const absent =
    value === undefined ||
    (isPlanFlag(row, field) && value === false) ||
    (row.kind === 'manTowers' && field === ARCHERS_FIELD && value === FULL_CREW) ||
    value === valueDefault(row.kind, field);
  const next = absent ? withoutField(row, field) : { ...row, [field]: value };
  // Only the row's own field changes, so it stays a row of its kind.
  return (isPlanCondition(row) ? AiCondition.parse(next) : AiTask.parse(next)) as Row;
}

function withoutField<Row extends object>(row: Row, field: string): Row {
  return Object.fromEntries(Object.entries(row).filter(([key]) => key !== field)) as Row;
}

/** `plan` with field `field` of condition `index` holding `value`. */
export function setConditionField(
  plan: ComputerSeat,
  index: number,
  field: string,
  value: unknown,
): ComputerSeat {
  const row = at(plan.conditions, index, 'condition');
  const next = withPlanField(row, field, value);
  return { ...plan, conditions: plan.conditions.map((each, i) => (i === index ? next : each)) };
}

/** Task `row` making figure `value` where it makes people, which names no people of the plan's seat but
 *  a hero's; the very row for another task. */
function withFigure(row: PlanTask, value: unknown, of: PlanPeople): PlanTask {
  if (row.kind !== 'spawnPeople') return row;
  const parsed = AiTask.parse({ ...row, figure: value });
  if (parsed.kind !== 'spawnPeople') return row;
  return { ...parsed, figure: onSeatPeople(parsed.figure, undefined, of.seatTribe) };
}

/** `plan` with field `field` of task `index` holding `value`; undefined takes an optional field off. The
 *  figure of a task that makes people leaves out the people of the plan's seat `of` names. */
export function setTaskField(
  plan: ComputerSeat,
  index: number,
  field: string,
  value: unknown,
  of: PlanPeople,
): ComputerSeat {
  const row = at(plan.tasks, index, 'task');
  const next = field === FIGURE_FIELD ? withFigure(row, value, of) : withPlanField(row, field, value);
  return { ...plan, tasks: plan.tasks.map((each, i) => (i === index ? next : each)) };
}

/** Task `index` named `label`, the author's note of it, or unnamed for an empty one; a name past the
 *  format's length is refused. Tasks are told apart by their place, so two may share a name. */
export function setTaskLabel(plan: ComputerSeat, index: number, label: string): PlanChange {
  const row = at(plan.tasks, index, 'task');
  const name = label.trim();
  if (name.length > MAX_LABEL_CHARS) return { refused: 'nameLong' };
  const next = AiTask.parse(name === '' ? withoutField(row, 'label') : { ...row, label: name });
  return { plan: { ...plan, tasks: plan.tasks.map((each, i) => (i === index ? next : each)) } };
}

/** Condition `index` named `label`, or unnamed for an empty one; a name another condition of the
 *  plan has, or a name past the format's length, is refused. */
export function setConditionLabel(plan: ComputerSeat, index: number, label: string): PlanChange {
  const row = at(plan.conditions, index, 'condition');
  const name = label.trim();
  if (name.length > MAX_LABEL_CHARS) return { refused: 'nameLong' };
  if (name !== '' && plan.conditions.some((other, i) => i !== index && other.label === name))
    return { refused: 'nameTaken', name };
  const next = name === '' ? withoutField(row, 'label') : { ...row, label: name };
  return {
    plan: { ...plan, conditions: plan.conditions.map((each, i) => (i === index ? next : each)) },
  };
}

type Renames = ReadonlyMap<ConditionRef, ConditionRef | null>;

/** `ref` as `refs` maps it: renamed, or unfilled for null; as it was when `refs` lacks it. */
const renamed = (ref: ConditionRef, refs: Renames): ConditionRef | null => {
  const to = refs.get(ref);
  return to === undefined ? ref : to;
};
const mapped = (ref: PlanRef, refs: Renames): PlanRef =>
  ref === null || ref === 'always' || ref === 'never' ? ref : renamed(ref, refs);

/** `plan` with every reference to a condition of `refs` naming the one it maps to, or unfilled for
 *  null: each task's condition, each combined condition's references and each delay's `of`. */
function retargeted(plan: ComputerSeat, refs: Renames): ComputerSeat {
  const conditions = plan.conditions.map((row): PlanCondition => {
    if (row.kind === 'combined') {
      const joined = row.conditions.map((ref) => mapped(ref, refs));
      return joined.every((ref, i) => ref === row.conditions[i]) ? row : { ...row, conditions: joined };
    }
    if (row.kind !== 'delayedChange') return row;
    const of = row.of === null ? null : renamed(row.of, refs);
    return of === row.of ? row : { ...row, of };
  });
  const tasks = plan.tasks.map((task) => {
    const condition = mapped(task.condition, refs);
    return condition === task.condition ? task : { ...task, condition };
  });
  return { ...plan, conditions, tasks };
}

/** `plan` without condition `index`: every task, combined condition and delay that named it names an
 *  unfilled one. */
export function removeCondition(plan: ComputerSeat, index: number): ComputerSeat {
  const ref = conditionRef(at(plan.conditions, index, 'condition'));
  const kept = { ...plan, conditions: plan.conditions.filter((_, i) => i !== index) };
  return retargeted(kept, new Map([[ref, null]]));
}

/** The rows of `plan` that name its condition waiting for `signal`, by index, which its going leaves
 *  unfilled; none while no condition of the plan waits for it. */
export function signalWaitUsers(
  plan: ComputerSeat,
  signal: SignalId,
): { readonly conditions: readonly number[]; readonly tasks: readonly number[] } {
  const waits = plan.conditions.some((row) => row.kind === 'signalRaised' && row.signal === signal);
  return waits ? refUsers(plan, signal) : { conditions: [], tasks: [] };
}

/** `plan` without its conditions that wait for signal `signal`, for a signal that goes: every row that
 *  named one names an unfilled one, as removing the condition leaves them. */
export function withoutSignalWaits(plan: ComputerSeat, signal: SignalId): ComputerSeat {
  const waits = (row: PlanCondition) => row.kind === 'signalRaised' && row.signal === signal;
  if (!plan.conditions.some(waits)) return plan;
  const kept = { ...plan, conditions: plan.conditions.filter((row) => !waits(row)) };
  return retargeted(kept, new Map([[signal, null]]));
}

/** `list` with the entry at `index` moved `by` places; the same list past either end. */
function moved<Item>(list: readonly Item[], index: number, by: 1 | -1): Item[] {
  const to = index + by;
  const item = at(list, index, 'row');
  const other = list[to];
  if (other === undefined) return [...list];
  return list.map((each, i) => (i === index ? other : i === to ? item : each));
}

/** `plan` with condition `index` one place earlier or later in its list; the game reads conditions by
 *  their slots, which their ids carry, so only the list the author reads changes. */
export function moveCondition(plan: ComputerSeat, index: number, by: 1 | -1): ComputerSeat {
  return { ...plan, conditions: moved(plan.conditions, index, by) };
}

/** `plan` with task `index` one place earlier or later. */
export function moveTask(plan: ComputerSeat, index: number, by: 1 | -1): ComputerSeat {
  return { ...plan, tasks: moved(plan.tasks, index, by) };
}

/** `plan` without task `index`. */
export function removeTask(plan: ComputerSeat, index: number): ComputerSeat {
  at(plan.tasks, index, 'task');
  return { ...plan, tasks: plan.tasks.filter((_, i) => i !== index) };
}

/**
 * `plan` with `signalRaised` condition `index` waiting for signal `signal`, which names it from then
 * on: a condition whose id holds the signal's slot takes the lowest free one, every reference
 * following each. Throws for a signal another condition of the plan waits for.
 */
export function setSignal(plan: ComputerSeat, index: number, signal: SignalId): PlanChange {
  const row = at(plan.conditions, index, 'condition');
  if (row.kind !== 'signalRaised') throw new RangeError(`plan: ${row.kind} waits for no signal`);
  if (row.signal === signal) return { plan };
  const slot = idNumber(signal);
  const holder = plan.conditions.find((other, i) => i !== index && conditionSlot(other) === slot);
  if (holder?.kind === 'signalRaised') throw new RangeError(`plan: another condition waits for ${signal}`);
  const others = { ...plan, conditions: plan.conditions.filter((_, i) => i !== index) };
  const free = holder === undefined ? null : freeConditionId(others, [slot]);
  if (holder !== undefined && free === null) return { refused: 'slotsFull' };
  const moves = new Map<ConditionRef, ConditionRef>([[row.signal, signal]]);
  const conditions = plan.conditions.map((each, i): PlanCondition => {
    if (i === index) return { ...row, signal };
    if (each !== holder || free === null) return each;
    moves.set(each.id, free);
    return { ...each, id: free };
  });
  return { plan: retargeted({ ...plan, conditions }, moves) };
}

/**
 * `plan` with combined condition `index` counting its conditions the way `require` does: `not` keeps
 * the first, `either` the first two with an unfilled one after a single condition, `all` and `any`
 * every one.
 */
export function setCombinedRequire(plan: ComputerSeat, index: number, require: Require): ComputerSeat {
  const row = at(plan.conditions, index, 'condition');
  if (row.kind !== 'combined') throw new RangeError(`plan: ${row.kind} joins no condition`);
  const count = JOINED[require];
  const conditions =
    count === undefined
      ? row.conditions
      : Array.from({ length: count }, (_, i): PlanRef => row.conditions[i] ?? null);
  const next = AiCondition.parse({ ...row, require, conditions });
  return { ...plan, conditions: plan.conditions.map((each, i) => (i === index ? next : each)) };
}

/** Whether combined condition `row` takes more or fewer conditions than it joins: only `all` and `any`
 *  do, from one to the game's ten. */
function growable(row: PlanCondition): row is Combined {
  return row.kind === 'combined' && (row.require === 'all' || row.require === 'any');
}

/** `plan` with the conditions combined condition `index` joins replaced by `joined`. */
function withJoined(
  plan: ComputerSeat,
  index: number,
  row: Combined,
  joined: readonly PlanRef[],
): ComputerSeat {
  const next = AiCondition.parse({ ...row, conditions: joined });
  return { ...plan, conditions: plan.conditions.map((each, i) => (i === index ? next : each)) };
}

/** `plan` with an unfilled condition joined at the end of combined condition `index`. */
export function addCombined(plan: ComputerSeat, index: number): PlanChange {
  const row = at(plan.conditions, index, 'condition');
  if (!growable(row)) throw new RangeError(`plan: condition ${index} joins a fixed number`);
  if (row.conditions.length >= MAP_AI_COMBINED_CONDITIONS) return { refused: 'combinedFull' };
  return { plan: withJoined(plan, index, row, [...row.conditions, null]) };
}

/** `plan` without the `joined`th condition of combined condition `index`; the last one stays. */
export function removeCombined(plan: ComputerSeat, index: number, joined: number): PlanChange {
  const row = at(plan.conditions, index, 'condition');
  if (!growable(row)) throw new RangeError(`plan: condition ${index} joins a fixed number`);
  if (row.conditions.length <= 1) return { refused: 'combinedLast' };
  return {
    plan: withJoined(
      plan,
      index,
      row,
      row.conditions.filter((_, i) => i !== joined),
    ),
  };
}

/** `plan` with task `index`, a patrol, walking through `points` instead. */
function withPoints(
  plan: ComputerSeat,
  index: number,
  row: Patrol,
  points: readonly Patrol['points'][number][],
) {
  const next = AiTask.parse({ ...row, points });
  return { ...plan, tasks: plan.tasks.map((each, i) => (i === index ? next : each)) };
}

function patrolAt(plan: ComputerSeat, index: number): Patrol {
  const row = at(plan.tasks, index, 'task');
  if (row.kind !== 'patrol') throw new RangeError(`plan: task ${index} walks through no point`);
  return row;
}

/** `plan` with an unfilled point at the end of patrol task `index`'s round. */
export function addPatrolPoint(plan: ComputerSeat, index: number): PlanChange {
  const row = patrolAt(plan, index);
  if (row.points.length >= PATROL_POINTS_MAX) return { refused: 'pointsFull' };
  return { plan: withPoints(plan, index, row, [...row.points, null]) };
}

/** `plan` without the `point`th point of patrol task `index`'s round; the last two stay. */
export function removePatrolPoint(plan: ComputerSeat, index: number, point: number): PlanChange {
  const row = patrolAt(plan, index);
  if (row.points.length <= PATROL_POINTS_MIN) return { refused: 'pointsLast' };
  return {
    plan: withPoints(
      plan,
      index,
      row,
      row.points.filter((_, i) => i !== point),
    ),
  };
}
