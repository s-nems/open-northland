import { MAP_AI_COMBINED_CONDITIONS, MAP_AI_CONDITION_SLOTS } from '@open-northland/data';
import {
  AiCondition,
  AiTask,
  type ComputerSeat,
  conditionSlot,
  MAX_LABEL_CHARS,
  MAX_LIST_ENTRIES,
  type ScriptDocument,
  type SignalId,
  type SignalSlots,
  signalSlots,
} from '@open-northland/map-format';
import { addSignalAt } from '../../rules/script/things.js';
import {
  blankCondition,
  blankTask,
  type ConditionKind,
  combinedIndex,
  isPlanCondition,
  isPlanFlag,
  isSoldierBound,
  NO_SOLDIER_CAP,
  type PlanCondition,
  type PlanRef,
  type PlanTask,
  type RowDefaults,
  type TaskKind,
} from './fields.js';
import { slotUsers } from './read.js';

/**
 * Why a plan stays as it was: every condition slot or the task list is full, a name another condition
 * has or one longer than a name may be, a condition another one counts its delay from (`by` names
 * those), a delay without another condition to count from, a combined condition that joins as many
 * conditions as the game reads or would join none.
 */
export type PlanRefusal =
  | { readonly refused: 'slotsFull' | 'tasksFull' | 'nameLong' }
  | { readonly refused: 'nameTaken'; readonly name: string }
  | { readonly refused: 'countedFrom'; readonly by: readonly number[] }
  | { readonly refused: 'noSource' | 'combinedFull' | 'combinedLast' };
export type PlanChange = { readonly plan: ComputerSeat } | PlanRefusal;

type Combined = Extract<PlanCondition, { kind: 'combined' }>;
type Require = Combined['require'];
/** How many conditions `not` and `either` join; the other ways join from one to the game's ten. */
const JOINED: Readonly<Partial<Record<Require, number>>> = { not: 1, either: 2 };

const at = <Row>(rows: readonly Row[], index: number, what: string): Row => {
  const row = rows[index];
  if (row === undefined) throw new RangeError(`plan: no ${what} ${index}`);
  return row;
};

/** The slots the conditions of `plan` hold, a signal condition its signal's of `signals`. */
export function heldSlots(plan: ComputerSeat, signals: SignalSlots): Set<number> {
  return new Set(plan.conditions.flatMap((row) => conditionSlot(row, signals) ?? []));
}

/** The lowest condition slot `held` lacks; null once every slot is held. */
function lowestFreeSlot(held: ReadonlySet<number>): number | null {
  for (let slot = 0; slot < MAP_AI_CONDITION_SLOTS; slot++) if (!held.has(slot)) return slot;
  return null;
}

/** The lowest slot no condition of `plan` holds, but those of `taken`; null once every slot is held. */
export function freeConditionSlot(
  plan: ComputerSeat,
  signals: SignalSlots,
  taken: readonly number[] = [],
): number | null {
  return lowestFreeSlot(new Set([...heldSlots(plan, signals), ...taken]));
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
  const held = heldSlots(plan, signalSlots(script.signals));
  const free = script.signals.find((signal) => !held.has(signal.slot));
  if (free !== undefined) return { script, signal: free.id };
  const slot = lowestFreeSlot(new Set([...held, ...script.signals.map((signal) => signal.slot)]));
  if (slot === null) return null;
  const made = addSignalAt(script, slot, undefined);
  return made.id === null ? null : { script: made.script, signal: made.id };
}

/** `plan` with a new condition of `kind` at the end of its list, at the lowest free slot, or a signal
 *  condition at the slot of the signal `defaults` names. */
export function addCondition(
  plan: ComputerSeat,
  kind: ConditionKind,
  defaults: RowDefaults,
  signals: SignalSlots,
): PlanChange {
  const slot = freeConditionSlot(plan, signals);
  if (slot === null) return { refused: 'slotsFull' };
  const first = plan.conditions[0];
  const of = first === undefined ? null : (conditionSlot(first, signals) ?? null);
  const row = blankCondition(kind, slot, of, defaults);
  if (row === null) return { refused: kind === 'signalRaised' ? 'slotsFull' : 'noSource' };
  return { plan: { ...plan, conditions: [...plan.conditions, row] } };
}

/** `plan` with a new task of `kind` at the end of its tasks. */
export function addTask(plan: ComputerSeat, kind: TaskKind, defaults: RowDefaults): PlanChange {
  if (plan.tasks.length >= MAX_LIST_ENTRIES) return { refused: 'tasksFull' };
  return { plan: { ...plan, tasks: [...plan.tasks, blankTask(kind, defaults)] } };
}

/** `row` with `field` holding `value`, checked against the format; a combined condition's
 *  `conditions.<n>` is one of its references, a soldiers' task's `min` and `max` lie in its
 *  `soldiers`, and a cap of none and a flag that is off are the absent field. Throws for a value the
 *  row's field cannot hold. */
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
  if ('soldiers' in row && isSoldierBound(row, field)) {
    const absent = value === undefined || (field === 'max' && value === NO_SOLDIER_CAP);
    const soldiers = absent ? withoutField(row.soldiers, field) : { ...row.soldiers, [field]: value };
    return AiTask.parse({ ...row, soldiers }) as Row;
  }
  const absent = value === undefined || (isPlanFlag(row, field) && value === false);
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

/** `plan` with field `field` of task `index` holding `value`; undefined takes an optional field off. */
export function setTaskField(plan: ComputerSeat, index: number, field: string, value: unknown): ComputerSeat {
  const row = at(plan.tasks, index, 'task');
  const next = withPlanField(row, field, value);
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

/** `ref` as `slots` maps it: a slot it names moved, the rest as they were. */
const mapped = (ref: PlanRef, slots: ReadonlyMap<number, number | null>): PlanRef =>
  typeof ref === 'number' && slots.has(ref) ? (slots.get(ref) ?? null) : ref;

/**
 * `plan` with every reference to a slot of `slots` naming the slot it maps to, or unfilled for null:
 * each task's condition and each combined condition's references. A delay's `of` must name a slot,
 * so the map must give it one.
 */
function retargeted(plan: ComputerSeat, slots: ReadonlyMap<number, number | null>): ComputerSeat {
  const conditions = plan.conditions.map((row): PlanCondition => {
    if (row.kind === 'combined') {
      const refs = row.conditions.map((ref) => mapped(ref, slots));
      return refs.every((ref, i) => ref === row.conditions[i]) ? row : { ...row, conditions: refs };
    }
    if (row.kind !== 'delayedChange' || !slots.has(row.of)) return row;
    const of = slots.get(row.of);
    if (of === null || of === undefined) throw new RangeError('plan: a delay keeps its condition');
    return { ...row, of };
  });
  const tasks = plan.tasks.map((task) => {
    const condition = mapped(task.condition, slots);
    return condition === task.condition ? task : { ...task, condition };
  });
  return { ...plan, conditions, tasks };
}

/** The conditions whose delay counts from slot `slot`, by index. */
function countingFrom(plan: ComputerSeat, slot: number): number[] {
  return plan.conditions.flatMap((row, index) =>
    row.kind === 'delayedChange' && row.of === slot && row.slot !== slot ? [index] : [],
  );
}

/** `plan` without condition `index`: every task and combined condition that waited for it waits for
 *  an unfilled one. A condition another counts its delay from is refused, naming those. */
export function removeCondition(plan: ComputerSeat, index: number, signals: SignalSlots): PlanChange {
  const slot = conditionSlot(at(plan.conditions, index, 'condition'), signals);
  const by = slot === undefined ? [] : countingFrom(plan, slot);
  if (by.length > 0) return { refused: 'countedFrom', by };
  const kept = { ...plan, conditions: plan.conditions.filter((_, i) => i !== index) };
  return { plan: slot === undefined ? kept : retargeted(kept, new Map([[slot, null]])) };
}

/** What leans on the conditions of a plan that wait for a signal, by index: the delays counted from
 *  one, which keep the signal from going, and the combined conditions and tasks that wait for one,
 *  which its going leaves unfilled. */
interface SignalWaitUsers {
  readonly delays: readonly number[];
  readonly joined: readonly number[];
  readonly tasks: readonly number[];
}

/** The rows of `plan` that lean on its conditions waiting for `signal`. */
export function signalWaitUsers(plan: ComputerSeat, signal: SignalId, signals: SignalSlots): SignalWaitUsers {
  const slot = signals.get(signal);
  const waits = plan.conditions.some((row) => row.kind === 'signalRaised' && row.signal === signal);
  if (slot === undefined || !waits) return { delays: [], joined: [], tasks: [] };
  const users = slotUsers(plan, slot);
  const kinded = (kind: ConditionKind) => users.conditions.filter((at) => plan.conditions[at]?.kind === kind);
  return { delays: kinded('delayedChange'), joined: kinded('combined'), tasks: users.tasks };
}

/**
 * `plan` without its conditions that wait for signal `signal`, for a signal that goes: every task and
 * combined condition that waited for one waits for an unfilled one, as removing the condition leaves
 * them. Throws while a delay counts from one ({@link signalWaitUsers}), which the caller refuses first.
 */
export function withoutSignalWaits(plan: ComputerSeat, signal: SignalId, signals: SignalSlots): ComputerSeat {
  if (signalWaitUsers(plan, signal, signals).delays.length > 0)
    throw new RangeError(`plan: a delay counts from a condition waiting for ${signal}`);
  const slot = signals.get(signal);
  const waits = (row: PlanCondition) => row.kind === 'signalRaised' && row.signal === signal;
  if (slot === undefined || !plan.conditions.some(waits)) return plan;
  const kept = { ...plan, conditions: plan.conditions.filter((row) => !waits(row)) };
  return retargeted(kept, new Map([[slot, null]]));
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
 *  their slots, so only the list the author reads changes. */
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
 * `plan` with `signalRaised` condition `index` waiting for signal `signal`: the condition takes the
 * signal's slot, and a condition already there moves to the lowest free slot, every reference following
 * each. Throws for a signal `signals` lacks or another condition of the plan waits for.
 */
export function setSignal(
  plan: ComputerSeat,
  index: number,
  signal: SignalId,
  signals: SignalSlots,
): PlanChange {
  const row = at(plan.conditions, index, 'condition');
  if (row.kind !== 'signalRaised') throw new RangeError(`plan: ${row.kind} waits for no signal`);
  const slot = signals.get(signal);
  if (slot === undefined) throw new RangeError(`plan: the map has no signal ${signal}`);
  if (row.signal === signal) return { plan };
  const was = conditionSlot(row, signals);
  const holder = plan.conditions.find((other, i) => i !== index && conditionSlot(other, signals) === slot);
  if (holder?.kind === 'signalRaised') throw new RangeError(`plan: another condition waits for ${signal}`);
  const moves = new Map<number, number | null>(was === undefined ? [] : [[was, slot]]);
  if (holder !== undefined) {
    const others = { ...plan, conditions: plan.conditions.filter((_, i) => i !== index) };
    const free = freeConditionSlot(others, signals, [slot]);
    if (free === null) return { refused: 'slotsFull' };
    moves.set(slot, free);
  }
  const conditions = plan.conditions.map((each, i): PlanCondition => {
    if (i === index) return { ...row, signal };
    if (each.kind === 'signalRaised') return each;
    const to = moves.get(each.slot);
    return to === undefined || to === null ? each : { ...each, slot: to };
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
  return (
    row.kind === 'combined' && (row.require === 'all' || row.require === 'any' || row.require === 'never')
  );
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
