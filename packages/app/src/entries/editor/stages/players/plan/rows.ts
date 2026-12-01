import { MAP_AI_COMBINED_CONDITIONS } from '@open-northland/data';
import { type ComputerSeat, conditionSlot, type SignalSlots } from '@open-northland/data/map-format';
import {
  combinedField,
  combinedIndex,
  heldSlots,
  INACTIVE_FIELD,
  isPlanCondition,
  isPlanFlag,
  judgedSeldom,
  ON_DEACTIVATION_FIELD,
  type PlanCondition,
  type PlanTask,
  planFlag,
  planValue,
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

/** The field of a condition's name and of a task's, which leads its line. */
export const NAME_FIELD = 'label';
/** The flag of a delay that says which change of its condition it counts from: the line's words read
 *  it, so a chip beside them flips it. */
const WORD_FLAGS = [ON_DEACTIVATION_FIELD];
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
const SEAT_FIELDS: ReadonlySet<string> = new Set(['seat', 'from', 'to', 'seer', 'seen']);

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

/** The script key of each kind of condition and task, which „Oryginalne nazwy” shows under its line. */
const CONDITION_KEYWORDS: Readonly<Record<PlanCondition['kind'], string>> = {
  always: 'AI_SetCondition_True',
  timeSinceStart: 'AI_SetCondition_OnTime',
  timerCycle: 'AI_SetCondition_OnTimer',
  combined: 'AI_SetCondition_OnConditions',
  delayedChange: 'AI_SetCondition_OnConditionChangeDelayed',
  stanceIs: 'AI_SetCondition_OnDiplomacyChange',
  someoneInArea: 'AI_SetCondition_OnCreatureInRange',
  buildingInArea: 'AI_SetCondition_OnHouseInRange',
  seatMet: 'AI_SetCondition_OnPlayerSeen',
  seatDefeated: 'AI_SetCondition_OnPlayerDead',
  soldierCount: 'AI_SetCondition_OnNumberOfSoldiers',
  signalRaised: 'AI_SetCondition_OnExternal',
};
const TASK_KEYWORDS: Readonly<Record<PlanTask['kind'], string>> = {
  defend: 'AI_MainTask_Defend',
  attack: 'AI_MainTask_Attack',
  spawnPeople: 'AI_MainTask_CreateCreatures',
  setStance: 'AI_MainTask_ChangeDiplomacy',
  disband: 'AI_MainTask_SelfDestroyPlayer',
};

/** `row` with flag `field` on or off: a flag that is off is the absent field. */
function withFlag<Row extends PlanCondition | PlanTask>(row: Row, field: string, on: boolean): Row {
  const { [field]: _, ...rest } = row as Row & Readonly<Record<string, unknown>>;
  return (on ? { ...row, [field]: true } : rest) as Row;
}

/** `row` with every option's flag down, whose sentence reads no option: the icons say them. */
function withoutOptions<Row extends PlanCondition | PlanTask>(row: Row): Row {
  return OPTIONS.reduce(
    (shown, { field }) => (isPlanFlag(row, field) ? withFlag(shown, field, false) : shown),
    row,
  );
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
    const value = planFlag(row, field);
    if (value === undefined) return [];
    const sentence = read(withFlag(row, field, !value));
    return [{ field, sentence, ...changedWords(now, sentenceText(sentence, GAP)) }];
  });
}

/** The fields of `row` that name a condition `plan` holds, which a button beside the slot leads to. */
function leadsOf(row: PlanCondition | PlanTask, plan: ComputerSeat, signals: SignalSlots): string[] {
  const held = heldSlots(plan, signals);
  const names = (ref: unknown): boolean => typeof ref === 'number' && held.has(ref);
  if (!isPlanCondition(row)) return names(row.condition) ? ['condition'] : [];
  if (row.kind === 'delayedChange') return names(row.of) ? ['of'] : [];
  if (row.kind !== 'combined') return [];
  return row.conditions.flatMap((ref, at) => (names(ref) ? [combinedField(at)] : []));
}

/** The slot of the condition field `field` of `row` names; undefined for another field. */
export function leadSlot(row: PlanCondition | PlanTask, field: string): number | undefined {
  const joined = combinedIndex(field);
  const ref: unknown =
    joined === null ? Reflect.get(row, field) : row.kind === 'combined' ? row.conditions[joined] : undefined;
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
      ...(row.kind === 'signalRaised' && names.signal(row.signal) === undefined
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
      row.kind === 'combined' &&
      (row.require === 'all' || row.require === 'any') &&
      row.conditions.length < MAP_AI_COMBINED_CONDITIONS;
    return {
      list: 'conditions',
      index,
      sentence,
      names: [CONDITION_KEYWORDS[row.kind]],
      note: null,
      pause: false,
      shortcut: null,
      flips: flipsOf(row, read),
      unshown: grows && row.kind === 'combined' ? [combinedField(row.conditions.length)] : [],
      toggles: togglesOf(row, words),
      marks,
      leads: leadsOf(row, plan, signals),
      seat: (field) => seatOf(row, field),
      stored: (field) => planValue(row, field),
    };
  });
}

/**
 * The plan's tasks as the tab „Zadania” shows them: each led by the name its author gave it, if any,
 * then opened by when it runs, a button beside that
 * leading to the condition it waits for; its options as icons under it, and for a defending or
 * attacking task its share of the free soldiers.
 */
export function taskViews(plan: ComputerSeat, reading: PlanReading): LineView[] {
  const { context, names, words } = reading;
  const shares = soldierShares(plan);
  return plan.tasks.map((task, index): LineView => {
    const read = (shown: PlanTask) => planTaskSentence(withoutOptions(shown), plan.seat, context, names);
    const share = shares.get(index);
    // A named task is led by its name; an unnamed one offers the name as a part to add.
    const named: Sentence =
      task.label === undefined
        ? []
        : [
            { kind: 'slot', field: NAME_FIELD, text: task.label },
            { kind: 'text', text: ': ' },
          ];
    return {
      list: 'actions',
      index,
      sentence: [...named, ...read(task)],
      names: [TASK_KEYWORDS[task.kind]],
      note: null,
      pause: false,
      shortcut: null,
      flips: flipsOf(task, read),
      unshown: task.label === undefined ? [NAME_FIELD] : [],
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
      stored: (field) => planValue(task, field),
    };
  });
}
