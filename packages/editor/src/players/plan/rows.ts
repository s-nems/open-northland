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
} from '@open-northland/data/map-format';
import { addSignalAt } from '../../rules/script/things.js';
import {
  blankCondition,
  blankTask,
  type ConditionKind,
  combinedIndex,
  INACTIVE_FIELD,
  isPlanCondition,
  NO_SOLDIER_CAP,
  type PlanCondition,
  type PlanRef,
  type PlanTask,
  type RowDefaults,
  rowField,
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

type Mode = Extract<PlanCondition, { kind: 'onConditions' }>['mode'];
/** How many conditions `not` and `either` join; the other ways join from one to the game's ten. */
const JOINED: Readonly<Partial<Record<Mode, number>>> = { not: 1, either: 2 };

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
  const source = first === undefined ? null : (conditionSlot(first, signals) ?? null);
  const row = blankCondition(kind, slot, source, defaults);
  if (row === null) return { refused: kind === 'onExternal' ? 'slotsFull' : 'noSource' };
  return { plan: { ...plan, conditions: [...plan.conditions, row] } };
}

/** `plan` with a new task of `kind` at the end of its tasks; the kept lines keep their places. */
export function addTask(plan: ComputerSeat, kind: TaskKind, defaults: RowDefaults): PlanChange {
  if (plan.tasks.length >= MAX_LIST_ENTRIES) return { refused: 'tasksFull' };
  return { plan: { ...plan, tasks: [...plan.tasks, blankTask(kind, defaults)] } };
}

/** `row` with `field` holding `value`, checked against the format; a combined condition's
 *  `slots.<n>` is one of its references, a task's cap of none and a running task's inactive flag the
 *  absent field. Throws for a value the row's field cannot hold. */
function withField<Row extends PlanCondition | PlanTask>(row: Row, named: string, value: unknown): Row {
  const field = rowField(named);
  const joined = combinedIndex(field);
  if (joined !== null) {
    if (row.kind !== 'onConditions') throw new RangeError(`plan: ${row.kind} joins no condition`);
    const slots = row.slots.map((ref, index) => (index === joined ? value : ref));
    return AiCondition.parse({ ...row, slots }) as Row;
  }
  const absent =
    value === undefined ||
    (field === 'max' && value === NO_SOLDIER_CAP) ||
    (field === INACTIVE_FIELD && value === false);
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
  const next = withField(row, field, value);
  return { ...plan, conditions: plan.conditions.map((each, i) => (i === index ? next : each)) };
}

/** `plan` with field `field` of task `index` holding `value`; undefined takes an optional field off. */
export function setTaskField(plan: ComputerSeat, index: number, field: string, value: unknown): ComputerSeat {
  const row = at(plan.tasks, index, 'task');
  const next = withField(row, field, value);
  return { ...plan, tasks: plan.tasks.map((each, i) => (i === index ? next : each)) };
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
 * each task's condition and each combined condition's references. A delay's source must name a slot,
 * so the map must give it one.
 */
function retargeted(plan: ComputerSeat, slots: ReadonlyMap<number, number | null>): ComputerSeat {
  const conditions = plan.conditions.map((row): PlanCondition => {
    if (row.kind === 'onConditions') {
      const refs = row.slots.map((ref) => mapped(ref, slots));
      return refs.every((ref, i) => ref === row.slots[i]) ? row : { ...row, slots: refs };
    }
    if (row.kind !== 'onConditionChangeDelayed' || !slots.has(row.source)) return row;
    const source = slots.get(row.source);
    if (source === null || source === undefined) throw new RangeError('plan: a delay keeps its source');
    return { ...row, source };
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
    row.kind === 'onConditionChangeDelayed' && row.source === slot && row.slot !== slot ? [index] : [],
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
export interface SignalWaitUsers {
  readonly delays: readonly number[];
  readonly joined: readonly number[];
  readonly tasks: readonly number[];
}

/** The rows of `plan` that lean on its conditions waiting for `signal`. */
export function signalWaitUsers(plan: ComputerSeat, signal: SignalId, signals: SignalSlots): SignalWaitUsers {
  const slot = signals.get(signal);
  const waits = plan.conditions.some((row) => row.kind === 'onExternal' && row.signal === signal);
  if (slot === undefined || !waits) return { delays: [], joined: [], tasks: [] };
  const users = slotUsers(plan, slot);
  const kinded = (kind: ConditionKind) => users.conditions.filter((at) => plan.conditions[at]?.kind === kind);
  return { delays: kinded('onConditionChangeDelayed'), joined: kinded('onConditions'), tasks: users.tasks };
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
  const waits = (row: PlanCondition) => row.kind === 'onExternal' && row.signal === signal;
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

/** `plan` with task `index` one place earlier or later; a kept line stands after as many tasks as
 *  before, so a swap of two tasks leaves it in place. */
export function moveTask(plan: ComputerSeat, index: number, by: 1 | -1): ComputerSeat {
  return { ...plan, tasks: moved(plan.tasks, index, by) };
}

/** `plan` without task `index`; a kept line after it stands one task earlier. */
export function removeTask(plan: ComputerSeat, index: number): ComputerSeat {
  at(plan.tasks, index, 'task');
  const unparsed = plan.unparsed.map((line) =>
    line.at !== undefined && line.at > index ? { ...line, at: line.at - 1 } : line,
  );
  return { ...plan, tasks: plan.tasks.filter((_, i) => i !== index), unparsed };
}

/**
 * `plan` with `onExternal` condition `index` waiting for signal `signal`: the condition takes the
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
  if (row.kind !== 'onExternal') throw new RangeError(`plan: ${row.kind} waits for no signal`);
  const slot = signals.get(signal);
  if (slot === undefined) throw new RangeError(`plan: the map has no signal ${signal}`);
  if (row.signal === signal) return { plan };
  const was = conditionSlot(row, signals);
  const holder = plan.conditions.find((other, i) => i !== index && conditionSlot(other, signals) === slot);
  if (holder?.kind === 'onExternal') throw new RangeError(`plan: another condition waits for ${signal}`);
  const moves = new Map<number, number | null>(was === undefined ? [] : [[was, slot]]);
  if (holder !== undefined) {
    const others = { ...plan, conditions: plan.conditions.filter((_, i) => i !== index) };
    const free = freeConditionSlot(others, signals, [slot]);
    if (free === null) return { refused: 'slotsFull' };
    moves.set(slot, free);
  }
  const conditions = plan.conditions.map((each, i): PlanCondition => {
    if (i === index) return { ...row, signal };
    if (each.kind === 'onExternal') return each;
    const to = moves.get(each.slot);
    return to === undefined || to === null ? each : { ...each, slot: to };
  });
  return { plan: retargeted({ ...plan, conditions }, moves) };
}

/**
 * `plan` with combined condition `index` joining its conditions the way `mode` does: `not` keeps the
 * first, `either` the first two with an unfilled one after a single condition, `all` and `any` every
 * one.
 */
export function setCombinedMode(plan: ComputerSeat, index: number, mode: Mode): ComputerSeat {
  const row = at(plan.conditions, index, 'condition');
  if (row.kind !== 'onConditions') throw new RangeError(`plan: ${row.kind} joins no condition`);
  const count = JOINED[mode];
  const slots =
    count === undefined ? row.slots : Array.from({ length: count }, (_, i): PlanRef => row.slots[i] ?? null);
  const next = AiCondition.parse({ ...row, mode, slots });
  return { ...plan, conditions: plan.conditions.map((each, i) => (i === index ? next : each)) };
}

/** Whether combined condition `row` takes more or fewer conditions than it joins: only `all` and `any`
 *  do, from one to the game's ten. */
function growable(row: PlanCondition): row is Extract<PlanCondition, { kind: 'onConditions' }> {
  return row.kind === 'onConditions' && (row.mode === 'all' || row.mode === 'any' || row.mode === 'never');
}

/** `plan` with an unfilled condition joined at the end of combined condition `index`. */
export function addCombined(plan: ComputerSeat, index: number): PlanChange {
  const row = at(plan.conditions, index, 'condition');
  if (!growable(row)) throw new RangeError(`plan: condition ${index} joins a fixed number`);
  if (row.slots.length >= MAP_AI_COMBINED_CONDITIONS) return { refused: 'combinedFull' };
  return { plan: setConditionField(plan, index, 'slots', [...row.slots, null]) };
}

/** `plan` without the `joined`th condition of combined condition `index`; the last one stays. */
export function removeCombined(plan: ComputerSeat, index: number, joined: number): PlanChange {
  const row = at(plan.conditions, index, 'condition');
  if (!growable(row)) throw new RangeError(`plan: condition ${index} joins a fixed number`);
  if (row.slots.length <= 1) return { refused: 'combinedLast' };
  return {
    plan: setConditionField(
      plan,
      index,
      'slots',
      row.slots.filter((_, i) => i !== joined),
    ),
  };
}
