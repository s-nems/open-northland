import { MAP_AI_COMBINED_CONDITIONS } from '@open-northland/data';
import type { ComputerSeat } from '@open-northland/data/map-format';
import {
  combinedField,
  conditionUses,
  judgedSeldom,
  type PlanCondition,
  type PlanTask,
  soldierShares,
} from '@open-northland/editor/players';
import {
  type PlanNames,
  planConditionSentence,
  planTaskSentence,
  type Sentence,
  type SentenceContext,
  sentenceText,
} from '@open-northland/editor/rules';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage, pluralForm } from '../../../../../i18n/index.js';
import { changedWords, type Flip, type LineRemark, type LineView } from '../../rules/opened/lines.js';
import { GAP } from '../../rules/reading.js';

/** The field of a condition's name, which leads its line. */
export const NAME_FIELD = 'label';
/** The flags a row's words read, in the order its chips stand. */
const FLAGS = ['sticky', 'enemiesOnly', 'soldiersOnly', 'finishedOnly', 'onActivation', 'raised', 'once'];
/** The seat fields of a row, whose slot takes the seat's colour. */
const SEAT_FIELDS: ReadonlySet<string> = new Set(['player', 'from', 'to', 'seer', 'seen']);

/** Where a line's links lead: from task `from` to the condition at `slot`, and from condition `index`'s
 *  link to the rows that use it. */
export interface PlanLinks {
  condition(slot: number, from: number): void;
  users(index: number, link: HTMLButtonElement): void;
}

/** What the plan's lines are read with: the rules' sentence context, the plan's own names, the plan
 *  tab's words, the seconds between two checks of a range condition and the language's plural rule. */
export interface PlanReading {
  readonly context: SentenceContext;
  readonly names: PlanNames;
  readonly words: EditorMessages['players']['plan'];
  readonly seldomSeconds: number;
  readonly tag: string;
}

const keyword = (prefix: string, kind: string): string =>
  `${prefix}${kind.charAt(0).toUpperCase()}${kind.slice(1)}`;

/** What a word of a flag's words loses at its ends: punctuation and spaces. */
const WORD_EDGES = /^[\p{P}\s]+|[\p{P}\s]+$/gu;

/**
 * Each flag of `row` with the sentence the row reads once it is flipped, as `read` reads it, and the
 * words the flip takes away or adds: a flag's own words, which follow the row's, or for a flag the
 * template reads, the words the two readings differ in.
 */
function flipsOf<Row extends PlanCondition | PlanTask>(
  row: Row,
  read: (row: Row) => Sentence,
  flags: Readonly<Record<string, string>>,
): Flip[] {
  const now = sentenceText(read(row), GAP);
  return FLAGS.flatMap((field) => {
    const value: unknown = Reflect.get(row, field);
    if (typeof value !== 'boolean') return [];
    // A flag of the row's own, flipped, keeps it a row of its kind.
    const sentence = read({ ...row, [field]: !value });
    const own = flags[field]?.replace(WORD_EDGES, '');
    const words =
      own === undefined
        ? changedWords(now, sentenceText(sentence, GAP))
        : value
          ? { from: own, to: '' }
          : { from: '', to: own };
    return [{ field, sentence, ...words }];
  });
}

/** The seat a seat field of `row` holds. */
function seatOf(row: PlanCondition | PlanTask, field: string): number | undefined {
  if (!SEAT_FIELDS.has(field)) return undefined;
  const value: unknown = Reflect.get(row, field);
  return typeof value === 'number' ? value : undefined;
}

const plural = (reading: PlanReading, count: number, forms: { one: string; few: string; many: string }) =>
  formatMessage(pluralForm(count, forms, reading.tag), { count });

/**
 * The plan's conditions as „Nazwane warunki” shows them: each led by its
 * name, a slot of its own, then its sentence; under it how many lines of the plan use it, a link to
 * them, and for a range condition how seldom the game checks it. A combination that joins fewer conditions than the
 * game reads offers one more.
 */
export function conditionViews(plan: ComputerSeat, reading: PlanReading, links: PlanLinks): LineView[] {
  const { context, names, words } = reading;
  const uses = conditionUses(plan);
  return plan.conditions.map((row, index): LineView => {
    const read = (shown: PlanCondition) => planConditionSentence(shown, plan.seat, context, names);
    const name = names.condition(row.slot) ?? GAP;
    const sentence: Sentence = [
      { kind: 'slot', field: NAME_FIELD, text: name },
      { kind: 'text', text: ': ' },
      ...read(row),
    ];
    const used = uses.get(row.slot) ?? 0;
    const remarks: LineRemark[] = [
      used === 0
        ? { text: words.conditions.unused }
        : { text: plural(reading, used, words.conditions.uses), go: (link) => links.users(index, link) },
      ...(judgedSeldom(row.kind)
        ? [{ text: formatMessage(words.conditions.seldom, { seconds: reading.seldomSeconds }) }]
        : []),
      ...(row.kind === 'onExternal' && names.signal(row.slot) === undefined
        ? [{ text: words.conditions.noSignal }]
        : []),
    ];
    const grows =
      row.kind === 'onConditions' &&
      (row.mode === 'all' || row.mode === 'any') &&
      row.slots.length < MAP_AI_COMBINED_CONDITIONS;
    return {
      list: 'conditions',
      index,
      sentence,
      names: [keyword('AI_SetCondition_', row.kind)],
      note: null,
      pause: false,
      shortcut: null,
      flips: flipsOf(row, read, context.vocabulary.plan.flags),
      unshown: grows && row.kind === 'onConditions' ? [combinedField(row.slots.length)] : [],
      pages: [],
      remarks,
      seat: (field) => seatOf(row, field),
    };
  });
}

/**
 * The plan's tasks as „Zadania” shows them: each opened by when it runs; under it the condition it
 * waits for in words, a link to it, and for a defending or attacking task its share of the free
 * soldiers.
 */
export function taskViews(plan: ComputerSeat, reading: PlanReading, links: PlanLinks): LineView[] {
  const { context, names, words } = reading;
  const shares = soldierShares(plan);
  const bySlot = new Map(plan.conditions.map((row) => [row.slot, row]));
  return plan.tasks.map((task, index): LineView => {
    const read = (shown: PlanTask) => planTaskSentence(shown, plan.seat, context, names);
    const waited = typeof task.condition === 'number' ? bySlot.get(task.condition) : undefined;
    const share = shares.get(index);
    const { condition } = task;
    const remarks: LineRemark[] = [
      ...(waited === undefined || typeof condition !== 'number'
        ? []
        : [
            {
              text: formatMessage(words.tasks.waits, {
                name: names.condition(condition) ?? GAP,
                sentence: sentenceText(planConditionSentence(waited, plan.seat, context, names), GAP),
              }),
              go: () => links.condition(condition, index),
            },
          ]),
      ...(share === undefined ? [] : [{ text: formatMessage(words.tasks.share, { percent: share }) }]),
    ];
    return {
      list: 'actions',
      index,
      sentence: read(task),
      names: [keyword('AI_MainTask_', task.kind)],
      note: null,
      pause: false,
      shortcut: null,
      flips: flipsOf(task, read, context.vocabulary.plan.flags),
      unshown: [],
      pages: [],
      remarks,
      seat: (field) => seatOf(task, field),
    };
  });
}
