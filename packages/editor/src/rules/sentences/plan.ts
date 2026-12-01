import {
  AI_ANY_HOUSE,
  type AiCondition,
  type AiTask,
  type ComputerSeat,
  conditionSlot,
  type SignalSlots,
} from '@open-northland/data/map-format';
import {
  combinedField,
  isPlanCondition,
  lastsWhileHeld,
  rowField,
  SIGNAL_FIELD,
} from '../../players/plan/fields.js';
import type { Sentence, SentencePart } from './sentence.js';
import { fill, parseTemplate, type Token } from './template.js';
import { duration, groupText, type Numbered, placeText, type SentenceContext, seatText } from './values.js';
import type { PlanVocabulary } from './vocabulary.js';

type Ref = AiTask['condition'];
type SoldierStance = Extract<AiTask, { kind: 'attack' }>['stance'];

/** What a plan's sentences name beyond a rule's: the plan's own conditions, the map's signals and
 *  the game's words for a soldier's stance. */
export interface PlanNames {
  /** The condition at `slot` as a reference reads it, its name or its number; undefined for a slot
   *  no condition holds. */
  condition(slot: number): string | undefined;
  /** The signal `id` names, by its name or its slot; undefined for one the map lacks. */
  signal(id: string): Numbered | undefined;
  /** The stances the game names in its soldier panel. */
  stance(stance: Exclude<SoldierStance, 'none' | 'flee'>): string;
}

/** A plan's row and what it is read with. */
interface PlanRendering {
  readonly row: AiCondition | AiTask;
  readonly seat: number;
  readonly context: SentenceContext;
  readonly names: PlanNames;
  readonly words: PlanVocabulary;
}

/** The tribe a seat plays, which a created person's tribe is left out at. */
const TRIBE_FIELD = 'tribe';
const GROUP_FIELD = 'group';
const SOLDIER_STANCE = 'soldierStance';
/** The field a combined condition's `{slots}` stands for. */
const COMBINED = 'slots';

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
  return name === null ? null : fill(lasting ? when.lasting : when.once, { condition: name });
}

function seatValue(value: number | 'any', { context, words }: PlanRendering): string {
  return value === 'any' ? words.values.anyPlayer : seatText(value, context);
}

function soldierStance(stance: SoldierStance, { names, words }: PlanRendering): string {
  if (stance === 'none') return words.values.stanceNone;
  return stance === 'flee' ? words.values.stanceFlee : names.stance(stance);
}

/** How field `field` of the row reads; null for a field left unfilled. */
function fieldText(field: string, rendering: PlanRendering): string | null {
  const { row, context, names, words } = rendering;
  if (field === SIGNAL_FIELD && row.kind === 'onExternal') {
    const signal = names.signal(row.signal);
    if (signal === undefined) return words.values.noSignal;
    const { values } = context.vocabulary;
    return signal.label === undefined
      ? fill(values.numbered, { number: signal.number })
      : fill(values.quoted, { text: signal.label });
  }
  if (field === 'condition' && !isPlanCondition(row)) return whenText(row, rendering);
  const value: unknown = Reflect.get(row, rowField(field));
  if (value === null) return null;
  switch (field) {
    case 'max':
      return value === undefined ? words.values.noCap : String(value);
    case 'player':
    case 'from':
    case 'to':
    case 'seer':
    case 'seen':
      return seatValue(value as number | 'any', rendering);
    case 'area':
    case 'point':
    case 'rally':
      return placeText(String(value), context);
    case 'houseType':
      return value === AI_ANY_HOUSE
        ? words.values.anyHouse
        : context.names.content('houseType', String(value));
    case 'job':
      return context.names.content('job', String(value));
    case TRIBE_FIELD:
      return context.names.content('tribe', String(value));
    case GROUP_FIELD:
      return value === undefined ? null : groupText(String(value), context);
    case 'stance':
      return context.names.stance(value as 'friend' | 'neutral' | 'enemy');
    case SOLDIER_STANCE:
      return soldierStance(value as SoldierStance, rendering);
    case 'mode':
      return words.modes[value as keyof PlanVocabulary['modes']];
    case 'source':
      return refText(value as number, { names, words });
    case 'seconds':
    case 'delaySeconds':
    case 'activeSeconds':
    case 'inactiveSeconds':
      return duration(Number(value), context);
    default:
      return String(value);
  }
}

/** The combined condition's references, each a slot of its own, between the list's joiners. */
function combinedParts(row: Extract<AiCondition, { kind: 'onConditions' }>, rendering: PlanRendering) {
  const joiner = rendering.context.vocabulary.values.list;
  return row.slots.flatMap((ref, at): SentencePart[] => [
    ...(at === 0 ? [] : [{ kind: 'text' as const, text: joiner }]),
    { kind: 'slot', field: combinedField(at), text: refText(ref, rendering) },
  ]);
}

/** Whether optional part `field` shows: a tribe other than the seat's own, a group the row names. */
function shownPart(field: string, { row, seat, context }: PlanRendering): boolean {
  if (field === TRIBE_FIELD) return Reflect.get(row, field) !== context.names.seatTribe(seat);
  return Reflect.get(row, field) !== undefined;
}

function partsOf(token: Token, rendering: PlanRendering): SentencePart[] {
  switch (token.kind) {
    case 'text':
      return [{ kind: 'text', text: token.text }];
    case 'slot':
      if (token.name === COMBINED && rendering.row.kind === 'onConditions')
        return combinedParts(rendering.row, rendering);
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
  'raised',
  'once',
  'sticky',
  'inactive',
] as const;

function templateOf({ row, words }: PlanRendering): string {
  if (!isPlanCondition(row)) return words.tasks[row.kind];
  const { conditions } = words;
  switch (row.kind) {
    case 'onConditionChangeDelayed':
      return row.onActivation
        ? conditions.onConditionChangeDelayed.activation
        : conditions.onConditionChangeDelayed.deactivation;
    case 'onCreatureInRange':
    case 'onHouseInRange':
      return conditions[row.kind][row.player === 'any' ? 'any' : 'seat'];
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

/** A condition without a name is numbered from one by its slot, which no reorder or removal of
 *  another condition changes. */
const FIRST_NUMBER = 1;

/** How a reference to each slot of `plan` reads: a condition's name in quotes, or its number, which
 *  stays the condition's while the list around it changes; a signal condition holds its signal's
 *  slot of `signals`. */
export function conditionNames(
  plan: ComputerSeat,
  context: SentenceContext,
  signals: SignalSlots,
): (slot: number) => string | undefined {
  const { values, plan: words } = context.vocabulary;
  const named = new Map(
    plan.conditions.flatMap((row) => {
      const slot = conditionSlot(row, signals);
      if (slot === undefined) return [];
      const text =
        row.label === undefined
          ? fill(words.values.condition, { number: slot + FIRST_NUMBER })
          : fill(values.quoted, { text: row.label });
      return [[slot, text] as const];
    }),
  );
  return (slot) => named.get(slot);
}
