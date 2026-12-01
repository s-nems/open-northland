import { MAP_AI_COMBINED_CONDITIONS } from '@open-northland/data';
import { type ComputerSeat, conditionSlot, type SignalSlots } from '@open-northland/data/map-format';
import {
  combinedField,
  combinedIndex,
  heldSlots,
  INACTIVE_FIELD,
  isPlanCondition,
  judgedSeldom,
  type PlanCondition,
  type PlanTask,
  planFlag,
  slotUsers,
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
import { GLYPH } from '../../../../../hud/dom/icons.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage, pluralForm } from '../../../../../i18n/index.js';
import { SHELL_GLYPH } from '../../../shell/glyphs.js';
import {
  changedWords,
  type Flip,
  type LineMark,
  type LineToggle,
  type LineView,
} from '../../rules/opened/lines.js';
import { GAP } from '../../rules/reading.js';

/** The field of a condition's name, which leads its line. */
export const NAME_FIELD = 'label';
/** The flag of a delay that says which change of its condition it counts from: the line's words read
 *  it, so a chip beside them flips it. */
const WORD_FLAGS = ['onActivation'];
type OptionName = keyof EditorMessages['players']['plan']['options'];
/** A row's options in the order their icons stand: the flag that holds each, the value of the flag the
 *  option is on at, and its icon. A new person comes once unless the row repeats. */
const OPTIONS: readonly {
  readonly field: string;
  readonly option: OptionName;
  readonly onAt: boolean;
  readonly glyph: string;
}[] = [
  { field: 'enemiesOnly', option: 'enemiesOnly', onAt: true, glyph: GLYPH.swords },
  { field: 'soldiersOnly', option: 'soldiersOnly', onAt: true, glyph: GLYPH.shield },
  { field: 'finishedOnly', option: 'finishedOnly', onAt: true, glyph: GLYPH.house },
  { field: 'raised', option: 'raised', onAt: true, glyph: GLYPH.banner },
  { field: 'sticky', option: 'sticky', onAt: true, glyph: GLYPH.lock },
  { field: 'once', option: 'repeat', onAt: false, glyph: GLYPH.replay },
  { field: INACTIVE_FIELD, option: 'inactive', onAt: true, glyph: GLYPH.stop },
];
/** The mark that leads from a condition to the rows that use it, and its button's name. */
export const USES_MARK = 'uses';
/** The seat fields of a row, whose slot takes the seat's colour. */
const SEAT_FIELDS: ReadonlySet<string> = new Set(['player', 'from', 'to', 'seer', 'seen']);

/** Where a line's links lead: to the condition at `slot`, and from condition `index`'s mark to the one
 *  row that uses it, or to the list of them. */
export interface PlanLinks {
  condition(slot: number, line: LineView, field: string): void;
  user(index: number, user: PlanUser): void;
  users(index: number): void;
}

/** A row that uses a condition, by its list and index. */
export interface PlanUser {
  readonly list: 'conditions' | 'actions';
  readonly index: number;
}

/** The rows of `plan` that use the condition at `slot`, the conditions first. */
export function usersOf(plan: ComputerSeat, slot: number): PlanUser[] {
  const users = slotUsers(plan, slot);
  return [
    ...users.conditions.map((index): PlanUser => ({ list: 'conditions', index })),
    ...users.tasks.map((index): PlanUser => ({ list: 'actions', index })),
  ];
}

/** What the plan's lines are read with: the rules' sentence context, the plan's own names, the map's
 *  signals' slots, the plan tabs' words, the seconds between two checks of a range condition and the
 *  language's plural rule. */
export interface PlanReading {
  readonly context: SentenceContext;
  readonly names: PlanNames;
  readonly signals: SignalSlots;
  readonly words: EditorMessages['players']['plan'];
  readonly seldomSeconds: number;
  readonly tag: string;
}

const keyword = (prefix: string, kind: string): string =>
  `${prefix}${kind.charAt(0).toUpperCase()}${kind.slice(1)}`;

/** `row` with every option's flag down, whose sentence reads no option: the icons say them. */
function withoutOptions<Row extends PlanCondition | PlanTask>(row: Row): Row {
  // No flag adds words while it is false.
  const off = OPTIONS.filter(({ field }) => planFlag(row, field) !== undefined).map(({ field }) => [
    field,
    false,
  ]);
  return { ...row, ...Object.fromEntries(off) };
}

/** The options `row` holds, each on or off. */
function togglesOf(row: PlanCondition | PlanTask, words: PlanReading['words']): LineToggle[] {
  return OPTIONS.flatMap(({ field, option, onAt, glyph }) => {
    const value = planFlag(row, field);
    if (value === undefined) return [];
    return [{ field, glyph, ...words.options[option], on: value === onAt }];
  });
}

/** Each flag of `row` its words read, with the sentence the row reads once it is flipped, as `read`
 *  reads it, and the words the two readings differ in. */
function flipsOf<Row extends PlanCondition | PlanTask>(row: Row, read: (row: Row) => Sentence): Flip[] {
  const now = sentenceText(read(row), GAP);
  return WORD_FLAGS.flatMap((field) => {
    const value: unknown = Reflect.get(row, field);
    if (typeof value !== 'boolean') return [];
    // A flag of the row's own, flipped, keeps it a row of its kind.
    const sentence = read({ ...row, [field]: !value });
    return [{ field, sentence, ...changedWords(now, sentenceText(sentence, GAP)) }];
  });
}

/** The fields of `row` that name a condition `plan` holds, which a button beside the slot leads to. */
function leadsOf(row: PlanCondition | PlanTask, plan: ComputerSeat, signals: SignalSlots): string[] {
  const held = heldSlots(plan, signals);
  const names = (ref: unknown): boolean => typeof ref === 'number' && held.has(ref);
  if (!isPlanCondition(row)) return names(row.condition) ? ['condition'] : [];
  if (row.kind === 'onConditionChangeDelayed') return names(row.source) ? ['source'] : [];
  if (row.kind !== 'onConditions') return [];
  return row.slots.flatMap((ref, at) => (names(ref) ? [combinedField(at)] : []));
}

/** The slot of the condition field `field` of `row` names; undefined for another field. */
export function leadSlot(row: PlanCondition | PlanTask, field: string): number | undefined {
  const joined = combinedIndex(field);
  const ref: unknown =
    joined === null ? Reflect.get(row, field) : row.kind === 'onConditions' ? row.slots[joined] : undefined;
  return typeof ref === 'number' ? ref : undefined;
}

/** The seat a seat field of `row` holds. */
function seatOf(row: PlanCondition | PlanTask, field: string): number | undefined {
  if (!SEAT_FIELDS.has(field)) return undefined;
  const value: unknown = Reflect.get(row, field);
  return typeof value === 'number' ? value : undefined;
}

const plural = (reading: PlanReading, count: number, forms: { one: string; few: string; many: string }) =>
  formatMessage(pluralForm(count, forms, reading.tag), { count });

/** How a row that uses a condition is named: a condition by its name, a task by its number. */
export function userName(plan: ComputerSeat, user: PlanUser, reading: PlanReading): string {
  if (user.list === 'actions') return formatMessage(reading.words.taskName, { number: user.index + 1 });
  const row = plan.conditions[user.index];
  const slot = row === undefined ? undefined : conditionSlot(row, reading.signals);
  return slot === undefined ? GAP : (reading.names.condition(slot) ?? GAP);
}

/** The mark that says how many rows use condition `index`: quiet for none; a button that goes to the
 *  one row, or opens the list of several. */
function usesMark(plan: ComputerSeat, index: number, reading: PlanReading, links: PlanLinks): LineMark {
  const { words } = reading;
  const row = plan.conditions[index];
  const slot = row === undefined ? undefined : conditionSlot(row, reading.signals);
  const users = slot === undefined ? [] : usersOf(plan, slot);
  const [only] = users;
  if (only === undefined)
    return { key: USES_MARK, text: words.conditions.unused, tip: words.conditions.unusedTip, tone: 'quiet' };
  const text = plural(reading, users.length, words.conditions.uses);
  if (users.length === 1)
    return {
      key: USES_MARK,
      text,
      tip: formatMessage(words.conditions.usedBy, { user: userName(plan, only, reading) }),
      tone: 'plain',
      go: () => links.user(index, only),
    };
  return {
    key: USES_MARK,
    text,
    tip: words.usersTitle,
    tone: 'plain',
    go: () => links.users(index),
  };
}

/**
 * The plan's conditions as the tab „Warunki” shows them: each led by its name, a slot of its own, then
 * its sentence without its options, which stand as icons under it; at the line's end what the author
 * cannot change about a range condition, a signal the map lacks, and how many rows use it. A
 * combination that joins fewer conditions than the game reads offers one more.
 */
export function conditionViews(plan: ComputerSeat, reading: PlanReading, links: PlanLinks): LineView[] {
  const { context, names, words, signals } = reading;
  return plan.conditions.map((row, index): LineView => {
    const read = (shown: PlanCondition) =>
      planConditionSentence(withoutOptions(shown), plan.seat, context, names);
    const slot = conditionSlot(row, signals);
    const name = (slot === undefined ? undefined : names.condition(slot)) ?? GAP;
    const sentence: Sentence = [
      { kind: 'slot', field: NAME_FIELD, text: name },
      { kind: 'text', text: ': ' },
      ...read(row),
    ];
    const marks: LineMark[] = [
      ...(judgedSeldom(row.kind)
        ? [
            {
              key: 'seldom',
              text: '',
              glyph: SHELL_GLYPH.info,
              tip: formatMessage(words.conditions.seldom, { seconds: reading.seldomSeconds }),
              tone: 'quiet' as const,
            },
          ]
        : []),
      ...(row.kind === 'onExternal' && names.signal(row.signal) === undefined
        ? [
            {
              key: 'noSignal',
              text: '',
              glyph: GLYPH.warning,
              tip: words.conditions.noSignal,
              tone: 'warning' as const,
            },
          ]
        : []),
      usesMark(plan, index, reading, links),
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
      flips: flipsOf(row, read),
      unshown: grows && row.kind === 'onConditions' ? [combinedField(row.slots.length)] : [],
      toggles: togglesOf(row, words),
      marks,
      leads: leadsOf(row, plan, signals),
      seat: (field) => seatOf(row, field),
      stored: (field) => Reflect.get(row, field),
    };
  });
}

/**
 * The plan's tasks as the tab „Zadania” shows them: each opened by when it runs, a button beside that
 * leading to the condition it waits for; its options as icons under it, and for a defending or
 * attacking task its share of the free soldiers.
 */
export function taskViews(plan: ComputerSeat, reading: PlanReading): LineView[] {
  const { context, names, words } = reading;
  const shares = soldierShares(plan);
  return plan.tasks.map((task, index): LineView => {
    const read = (shown: PlanTask) => planTaskSentence(withoutOptions(shown), plan.seat, context, names);
    const share = shares.get(index);
    return {
      list: 'actions',
      index,
      sentence: read(task),
      names: [keyword('AI_MainTask_', task.kind)],
      note: null,
      pause: false,
      shortcut: null,
      flips: flipsOf(task, read),
      unshown: [],
      toggles: togglesOf(task, words),
      marks:
        share === undefined
          ? []
          : [
              {
                key: 'share',
                text: formatMessage(words.tasks.share, { percent: share }),
                tip: words.tasks.shareTip,
                tone: 'quiet',
              },
            ],
      leads: leadsOf(task, plan, reading.signals),
      seat: (field) => seatOf(task, field),
      stored: (field) => Reflect.get(task, field),
    };
  });
}
