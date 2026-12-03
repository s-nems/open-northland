import {
  type AiCondition,
  type AiTask,
  type ComputerSeat,
  type ConditionRef,
  conditionRef,
  conditionSlot,
} from '@open-northland/map-format';
import {
  actsEachTime,
  combinedField,
  FIGURE_JOB_FIELD,
  FIGURE_TRIBE_FIELD,
  isPlanCondition,
  isSeatField,
  lastsWhileHeld,
  patrolPointField,
  type PlanPeople,
  planValue,
  SIGNAL_FIELD,
} from '../../players/plan/fields.js';
import type { Sentence, SentencePart } from './sentence.js';
import { fill, parseTemplate, type Token } from './template.js';
import {
  duration,
  groupText,
  type Numbered,
  numberedText,
  placeText,
  ruleText,
  type SentenceContext,
  seatText,
} from './values.js';
import type { PlanVocabulary } from './vocabulary.js';

type Ref = AiTask['condition'];
type Orders = Extract<AiTask, { kind: 'attack' }>['orders'];

/** What a plan's sentences name beyond a rule's: the plan's own conditions, the map's signals and
 *  the game's words for a soldier's orders. */
export interface PlanNames {
  /** The condition `ref` names as a reference reads it, its name or its number; undefined for a
   *  condition the plan lacks. */
  condition(ref: ConditionRef): string | undefined;
  /** The signal `id` names, by its name or its slot; undefined for one the map lacks. */
  signal(id: string): Numbered | undefined;
  /** The orders the game names in its soldier panel. */
  orders(orders: Exclude<Orders, 'none' | 'flee'>): string;
}

/** A plan's row and what it is read with. */
interface PlanRendering {
  readonly row: AiCondition | AiTask;
  readonly seat: number;
  readonly context: SentenceContext;
  readonly names: PlanNames;
  readonly words: PlanVocabulary;
}

/** The group a spawn task's people join, and the form for none. */
const INTO_FIELD = 'into';
const NO_GROUP = 'none';
const ORDERS_FIELD = 'orders';
/** The field a combined condition's `{conditions}` stands for, and a patrol's `{points}`. */
const COMBINED = 'conditions';
const PATROL_POINTS = 'points';

/** The words a condition reference reads as. */
function refText(ref: Ref, { names, words }: Pick<PlanRendering, 'names' | 'words'>): string | null {
  if (ref === null) return null;
  if (ref === 'always') return words.values.always;
  if (ref === 'never') return words.values.never;
  return names.condition(ref) ?? words.values.missingCondition;
}

/** When a task runs, by the condition it names: the words of `when` around it. */
function whenText(task: AiTask, rendering: PlanRendering): string | null {
  const { when } = rendering.words;
  const lasting = lastsWhileHeld(task.kind);
  if (task.condition === 'always') return lasting ? when.alwaysLasting : when.alwaysOnce;
  if (task.condition === 'never') return when.never;
  const name = refText(task.condition, rendering);
  const template = lasting ? when.lasting : actsEachTime(task.kind) ? when.each : when.once;
  return name === null ? null : fill(template, { condition: name });
}

function seatValue(value: number | 'others', { context, words }: PlanRendering): string {
  return value === 'others' ? words.values.otherPlayer : seatText(value, context);
}

function ordersText(orders: Orders, { names, words }: PlanRendering): string {
  if (orders === 'none') return words.values.ordersNone;
  return orders === 'flee' ? words.values.ordersFlee : names.orders(orders);
}

/** How field `field` of the row reads; null for a field left unfilled. */
function fieldText(field: string, rendering: PlanRendering): string | null {
  const { row, context, names, words } = rendering;
  if (field === SIGNAL_FIELD && row.kind === 'signalRaised') {
    const signal = names.signal(row.signal);
    if (signal === undefined) return words.values.noSignal;
    const { values } = context.vocabulary;
    return signal.label === undefined
      ? fill(values.numbered, { number: signal.number })
      : fill(values.quoted, { text: signal.label });
  }
  if (field === 'condition' && !isPlanCondition(row)) return whenText(row, rendering);
  const value: unknown = planValue(row, field, planPeople(rendering));
  if (value === null) return null;
  if (isSeatField(field)) return seatValue(value as number | 'others', rendering);
  switch (field) {
    case 'max':
      return value === undefined ? words.values.noCap : String(value);
    case 'good':
      return context.names.content('good', String(value));
    case 'counter':
      return numberedText(context.names.counter(String(value)), String(value), context);
    case 'rule':
      return ruleText(String(value), context);
    case 'tally':
      return words.tallies[value as keyof PlanVocabulary['tallies']];
    case 'comparison':
      return words.comparisons[value as keyof PlanVocabulary['comparisons']];
    case 'on':
      return value === true ? words.values.partsOn : words.values.partsOff;
    case 'parts':
      return (value as readonly (keyof PlanVocabulary['parts'])[])
        .map((part) => words.parts[part])
        .join(context.vocabulary.values.list);
    case 'area':
    case 'point':
    case 'rally':
    case 'landAt':
      return placeText(String(value), context);
    case 'houseType':
      return value === undefined ? words.values.anyHouse : context.names.content('houseType', String(value));
    case 'vehicleType':
      return value === undefined ? words.values.anyShip : context.names.content('vehicleType', String(value));
    case FIGURE_JOB_FIELD:
      return value === undefined ? null : context.names.content('job', String(value));
    case FIGURE_TRIBE_FIELD:
      return value === undefined ? null : context.names.content('tribe', String(value));
    case INTO_FIELD:
      return value === NO_GROUP ? null : groupText(String(value), context);
    case 'stance':
      return context.names.stance(value as 'friend' | 'neutral' | 'enemy');
    case ORDERS_FIELD:
      return ordersText(value as Orders, rendering);
    case 'require':
      return words.require[value as keyof PlanVocabulary['require']];
    case 'of':
      return refText(value as ConditionRef, { names, words });
    case 'seconds':
    case 'delaySeconds':
    case 'onSeconds':
    case 'offSeconds':
    case 'pauseSeconds':
      return value === undefined ? null : duration(Number(value), context);
    default:
      return String(value);
  }
}

/** The combined condition's references, each a slot of its own, between the list's joiners. */
function combinedParts(row: Extract<AiCondition, { kind: 'combined' }>, rendering: PlanRendering) {
  const joiner = rendering.context.vocabulary.values.list;
  return row.conditions.flatMap((ref, at): SentencePart[] => [
    ...(at === 0 ? [] : [{ kind: 'text' as const, text: joiner }]),
    { kind: 'slot', field: combinedField(at), text: refText(ref, rendering) },
  ]);
}

/** A patrol's points, each a slot of its own, between the list's joiners. */
function patrolParts(row: Extract<AiTask, { kind: 'patrol' }>, rendering: PlanRendering) {
  const joiner = rendering.context.vocabulary.values.list;
  return row.points.flatMap((point, at): SentencePart[] => [
    ...(at === 0 ? [] : [{ kind: 'text' as const, text: joiner }]),
    {
      kind: 'slot',
      field: patrolPointField(at),
      text: point === null ? null : placeText(point, rendering.context),
    },
  ]);
}

/** What reads the people a task of the row's plan makes. */
const planPeople = ({ seat, context }: PlanRendering): PlanPeople => ({
  people: context.names.people,
  seatTribe: context.names.seatTribe(seat),
});

/** Whether optional part `field` shows: a people other than the seat's own, a group the row names, a
 *  house type, a pause, a ship. */
function shownPart(field: string, rendering: PlanRendering): boolean {
  const { row } = rendering;
  if (field === FIGURE_TRIBE_FIELD && row.kind === 'spawnPeople') {
    const of = planPeople(rendering);
    return planValue(row, field, of) !== of.seatTribe;
  }
  const value: unknown = Reflect.get(row, field);
  return value !== undefined && value !== NO_GROUP;
}

function partsOf(token: Token, rendering: PlanRendering): SentencePart[] {
  switch (token.kind) {
    case 'text':
      return [{ kind: 'text', text: token.text }];
    case 'slot':
      if (token.name === COMBINED && rendering.row.kind === 'combined')
        return combinedParts(rendering.row, rendering);
      if (token.name === PATROL_POINTS && rendering.row.kind === 'patrol')
        return patrolParts(rendering.row, rendering);
      return [{ kind: 'slot', field: token.name, text: fieldText(token.name, rendering) }];
    case 'optional': {
      const parts = token.tokens.flatMap((inner) => partsOf(inner, rendering));
      return [{ kind: 'optional', field: token.name, shown: shownPart(token.name, rendering), parts }];
    }
  }
}

/** The flags of a row, in the order its words read them. */
const FLAGS = [
  'enemiesOnly',
  'soldiersOnly',
  'finishedOnly',
  'raisedAtStart',
  'once',
  'sticky',
  'inactive',
] as const;

function templateOf({ row, words }: PlanRendering): string {
  if (!isPlanCondition(row)) return words.tasks[row.kind];
  const { conditions } = words;
  switch (row.kind) {
    case 'delayedChange':
      return row.onDeactivation === true
        ? conditions.delayedChange.deactivation
        : conditions.delayedChange.activation;
    case 'someoneInArea':
    case 'buildingInArea':
      return conditions[row.kind][row.seat === 'others' ? 'others' : 'seat'];
    default:
      return conditions[row.kind];
  }
}

function render(rendering: PlanRendering): Sentence {
  const parts = parseTemplate(templateOf(rendering)).flatMap((token) => partsOf(token, rendering));
  const flags = FLAGS.flatMap((flag): SentencePart[] =>
    Reflect.get(rendering.row, flag) === true ? [{ kind: 'text', text: rendering.words.flags[flag] }] : [],
  );
  return [...parts, ...flags];
}

/** A condition of `seat`'s plan as a sentence. */
export function planConditionSentence(
  row: AiCondition,
  seat: number,
  context: SentenceContext,
  names: PlanNames,
): Sentence {
  return render({ row, seat, context, names, words: context.vocabulary.plan });
}

/** A task of `seat`'s plan as a sentence, opened by when it runs. */
export function planTaskSentence(
  row: AiTask,
  seat: number,
  context: SentenceContext,
  names: PlanNames,
): Sentence {
  return render({ row, seat, context, names, words: context.vocabulary.plan });
}

/** The field that opens a task's sentence with when it runs, and the marks that part it from the rest. */
const WHEN_FIELD = 'condition';
const AFTER_WHEN = /^[\s:：,，]+/u;

/** What a task of `seat`'s plan does: its sentence without the opening when it runs, for a place that
 *  already says when. A template that does not open with when it runs reads whole. */
export function planTaskDeed(
  row: AiTask,
  seat: number,
  context: SentenceContext,
  names: PlanNames,
): Sentence {
  const sentence = planTaskSentence(row, seat, context, names);
  const [first, next, ...rest] = sentence;
  if (first?.kind !== 'slot' || first.field !== WHEN_FIELD) return sentence;
  if (next?.kind !== 'text') return sentence.slice(1);
  const text = next.text.replace(AFTER_WHEN, '');
  return text === '' ? rest : [{ kind: 'text', text }, ...rest];
}

/** A condition without a name is numbered from one by its slot, which no reorder or removal of
 *  another condition changes. */
const FIRST_NUMBER = 1;

/** How a reference to each condition of `plan` reads: its name in quotes, or the number of its slot,
 *  which stays the condition's while the list around it changes. */
export function conditionNames(
  plan: ComputerSeat,
  context: Pick<SentenceContext, 'vocabulary'>,
): (ref: ConditionRef) => string | undefined {
  const { values, plan: words } = context.vocabulary;
  const named = new Map(
    plan.conditions.map((row) => {
      const text =
        row.label === undefined
          ? fill(words.values.condition, { number: conditionSlot(row) + FIRST_NUMBER })
          : fill(values.quoted, { text: row.label });
      return [conditionRef(row), text] as const;
    }),
  );
  return (ref) => named.get(ref);
}
