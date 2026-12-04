import type { Seat } from '@open-northland/data';
import {
  emptyPlanFields,
  type HeadquartersTest,
  isPlanCondition,
  type PlanCondition,
  type PlanTask,
} from '@open-northland/editor/players';
import {
  type PlanNames,
  planConditionSentence,
  planTaskSentence,
  type Sentence,
  type SentencePart,
  sentenceText,
} from '@open-northland/editor/rules';
import {
  type ComputerSeat,
  conditionSlot,
  type ScriptDocument,
  type SignalSlots,
  signalSlots,
} from '@open-northland/map-format';
import { etagOf, type RuleReading, wholeMapPlace } from '../script/index.js';
import { areaHoldsText, attackStanceText } from './areas.js';

/** `slot 3`, or `"Gate" (slot 3)` for a named condition: a condition as the agent writes its slot. */
function slotName(row: PlanCondition, slot: number): string {
  return row.label === undefined ? `slot ${slot}` : `${JSON.stringify(row.label)} (slot ${slot})`;
}

/** What a plan's sentences name: its conditions by slot, never by the editor's number counted from
 *  one, and the map's signals. */
export function planNames(plan: ComputerSeat, script: ScriptDocument): PlanNames {
  const signals = signalSlots(script.signals);
  const named = new Map<number, string>();
  for (const row of plan.conditions) {
    const slot = conditionSlot(row, signals);
    if (slot !== undefined) named.set(slot, slotName(row, slot));
  }
  return {
    condition: (slot) => named.get(slot),
    signal: (id) => {
      const signal = script.signals.find((each) => each.id === id);
      return signal === undefined ? undefined : { label: signal.label, number: signal.slot };
    },
    orders: (orders) => orders,
  };
}

/** The fields whose slot names a thing of the scope, which a sentence follows with its id. */
const ID_FIELDS: ReadonlySet<string> = new Set(['area', 'point', 'rally', 'group', 'signal']);

function withIds(parts: Sentence, row: PlanCondition | PlanTask, reading: RuleReading): Sentence {
  return parts.map((part): SentencePart => {
    if (part.kind === 'optional') return { ...part, parts: withIds(part.parts, row, reading) };
    if (part.kind !== 'slot' || part.text === null || !ID_FIELDS.has(part.field)) return part;
    const id: unknown = Reflect.get(row, part.field);
    if (typeof id !== 'string') return part;
    const shown = reading.qualified(id);
    if (part.text === id || part.text === shown) return part;
    return { ...part, text: `${wholeMapPlace(part.text, id, reading)} (${shown})` };
  });
}

/** The editor's sentence of a row of `seat`'s plan, with the ids of the things it names. */
export function rowSentence(
  row: PlanCondition | PlanTask,
  seat: Seat,
  names: PlanNames,
  reading: RuleReading,
): string {
  const sentence = isPlanCondition(row)
    ? planConditionSentence(row, seat, reading.context, names)
    : planTaskSentence(row, seat, reading.context, names);
  return sentenceText(withIds(sentence, row, reading));
}

/** `[1] slot 4 timeSinceStart: <sentence>`: a condition row with its index and slot. */
export function conditionRow(
  plan: ComputerSeat,
  index: number,
  signals: SignalSlots,
  names: PlanNames,
  reading: RuleReading,
): string {
  const row = plan.conditions[index];
  if (row === undefined) return `[${index}] none`;
  const slot = conditionSlot(row, signals);
  const held = slot === undefined ? 'no slot (its signal is gone)' : `slot ${slot}`;
  return `[${index}] ${held} ${row.kind}: ${rowSentence(row, plan.seat, names, reading)}`;
}

/** `[0] defend "Home guard": <sentence>`: a task row with its index and label. With `script` and
 *  `isHeadquarters`, an attack or defence adds what its area holds at the start, and an attack the
 *  seats there its seat does not fight yet. */
export function taskRow(
  plan: ComputerSeat,
  index: number,
  names: PlanNames,
  reading: RuleReading,
  areas?: { readonly script: ScriptDocument; readonly isHeadquarters: HeadquartersTest },
): string {
  const row = plan.tasks[index];
  if (row === undefined) return `[${index}] none`;
  const label = row.label === undefined ? '' : ` ${JSON.stringify(row.label)}`;
  const text = `[${index}] ${row.kind}${label}: ${rowSentence(row, plan.seat, names, reading)}`;
  if (areas === undefined || (row.kind !== 'attack' && row.kind !== 'defend')) return text;
  const holds = areaHoldsText(areas.script, row.area, areas.isHeadquarters);
  const stance = row.kind === 'attack' ? attackStanceText(areas.script, plan, row) : null;
  return [text, holds, stance].filter((part) => part !== null).join('; ');
}

/** `planOnly, switched off: military, civilians target 40, idle soldiers at a2`: the seat-wide fields
 *  of a plan, or `standard` where it sets none. */
export function planSettingsText(plan: ComputerSeat, reading: RuleReading): string {
  const parts: string[] = [];
  if (plan.disabled === true) parts.push('disabled (neither the plan nor the computer player runs)');
  if (plan.planOnly === true) parts.push('planOnly (the computer player is off, only the tasks run)');
  const off = plan.switchedOff ?? [];
  if (off.length > 0) parts.push(`switched off: ${off.join(', ')}`);
  const { civilians } = plan;
  if (civilians?.target !== undefined) parts.push(`civilians target ${civilians.target}`);
  if (civilians?.cap !== undefined) parts.push(`civilians cap ${civilians.cap}`);
  if (plan.idleArea !== undefined)
    parts.push(
      `idle soldiers at ${plan.idleArea === null ? 'an unfilled area' : reading.qualified(plan.idleArea)}`,
    );
  return parts.length === 0 ? 'standard' : parts.join(', ');
}

/** The plan's etag: an edit replaces the plan's object, and equal plans share one. */
export const planEtag = (plan: ComputerSeat): string => etagOf(plan);

/** A seat's plan as read_players prints it: the seat-wide fields and etag, every condition with its
 *  index and slot, every task with its index, each by its sentence, the unfilled fields, and with
 *  `json` the plan as a replace writes it. */
export function planLines(
  plan: ComputerSeat,
  script: ScriptDocument,
  reading: RuleReading,
  json: boolean,
  isHeadquarters?: HeadquartersTest,
): string[] {
  const areas = isHeadquarters === undefined ? undefined : { script, isHeadquarters };
  const signals = signalSlots(script.signals);
  const names = planNames(plan, script);
  const lines = [
    `plan of seat ${plan.seat} | etag ${planEtag(plan)} | ${planSettingsText(plan, reading)}`,
    `conditions (${plan.conditions.length}):`,
    ...plan.conditions.map((_, at) => `  ${conditionRow(plan, at, signals, names, reading)}`),
    `tasks (${plan.tasks.length}):`,
    ...plan.tasks.map((_, at) => `  ${taskRow(plan, at, names, reading, areas)}`),
  ];
  const empty = emptyPlanFields(plan).map((path) => path.join('.'));
  if (empty.length > 0) lines.push(`unfilled (the game refuses the map until filled): ${empty.join(', ')}`);
  if (json) lines.push(`json: ${JSON.stringify(plan)}`);
  return lines;
}
