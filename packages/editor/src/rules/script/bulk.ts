import { INT32_MAX, type PeopleIndex, Seat } from '@open-northland/data';
import {
  ConditionLine,
  type FolderId,
  GOAL_FIELDS,
  type GroupId,
  HALF_TIME_MIN_SECONDS,
  type LineField,
  type Place,
  RESULT_FIELDS,
  type Rule,
  type RuleId,
  type ScriptDocument,
  storedIn,
} from '@open-northland/map-format';
import { filledSlot, type SlotLine } from '../slots.js';
import { ruleStep, type ScriptEdit } from './edit.js';
import { replaceReferents } from './references.js';
import { pausable, repeatTimes } from './repeat.js';
import { folderAt, rewritten, ruleEdit, withRules, withSetting } from './rules.js';

// The edits of the rule list's bulk selection: each is one undo step over every
// selected rule, its name counting them.

const counted = (ids: readonly RuleId[]) => ({ count: new Set(ids).size });

/** Rules `ids` taken out of their folders and put, in run order, into folder `folder` before rule
 *  `before`, or at its end for null. A `before` among `ids` stands for the first rule after it that
 *  stays. */
export function moveRules(
  script: ScriptDocument,
  ids: readonly RuleId[],
  folder: FolderId,
  before: RuleId | null = null,
): ScriptEdit {
  const chosen: ReadonlySet<RuleId> = new Set(ids);
  const target = folderAt(script, folder);
  const moved = script.folders.flatMap((holder) => holder.rules.filter((rule) => chosen.has(rule.id)));
  if (moved.length !== chosen.size) throw new Error(`rules: the script lacks a rule of ${ids.join(', ')}`);
  const folders = script.folders.map((holder, at) => {
    const kept = holder.rules.filter((rule) => !chosen.has(rule.id));
    const into = at === target ? keptBefore(holder.rules, chosen, before) : -1;
    const rules = into < 0 ? kept : [...kept.slice(0, into), ...moved, ...kept.slice(into)];
    const same =
      rules.length === holder.rules.length && rules.every((rule, index) => rule === holder.rules[index]);
    return same ? holder : { ...holder, rules };
  });
  const moves = folders.some((holder, at) => holder !== script.folders[at]);
  return ruleEdit(script, moves ? { ...script, folders } : script, ruleStep('moveRules', counted(ids)));
}

/** How many of `rules` that stay stand before rule `before`; all of them for null. */
function keptBefore(rules: readonly Rule[], chosen: ReadonlySet<RuleId>, before: RuleId | null): number {
  const anchor = before === null ? rules.length : rules.findIndex((rule) => rule.id === before);
  if (anchor < 0) throw new Error(`rules: the folder holds no rule ${before}`);
  return rules.slice(0, anchor).filter((rule) => !chosen.has(rule.id)).length;
}

/** A switch of the state row set alike on every selected rule. */
interface BulkSetting {
  readonly setting: 'active' | 'skip';
  readonly value: boolean;
}

/** A bulk switch's undo step, named after what it did. */
const BULK_STEPS = {
  active: { on: 'activeRules', off: 'inactiveRules' },
  skip: { on: 'skipRules', off: 'restoreRules' },
} as const;

/** Rules `ids` switched on or off at start, or left out of the game or brought back. */
export function setRules(script: ScriptDocument, ids: readonly RuleId[], change: BulkSetting): ScriptEdit {
  const next = withRules(script, ids, (rule) => withSetting(rule, change));
  return ruleEdit(
    script,
    next,
    ruleStep(BULK_STEPS[change.setting][change.value ? 'on' : 'off'], counted(ids)),
  );
}

/** What „Zmień gracza w polach” and „Zamień punkt, obszar albo grupę” replace: a seat, a place or a
 *  group. */
export type Replaced = Seat | Place['id'] | GroupId;

/** The kind of thing `referent` is in `script`: a seat, or a place or group of its kind. */
function kindOf(script: ScriptDocument, referent: Replaced): string {
  if (typeof referent === 'number') {
    if (!Seat.safeParse(referent).success) throw new RangeError(`rules: ${referent} is no seat`);
    return 'seat';
  }
  const thing =
    script.places.find((one) => one.id === referent) ?? script.groups.find((one) => one.id === referent);
  if (thing === undefined) throw new Error(`rules: the script has no place or group ${referent}`);
  return thing.kind;
}

/** A bulk replacement, and how many fields it made name the new referent. */
type Replacement = ScriptEdit & { readonly replaced: number };

/**
 * Every field of the lines of rules `ids` that names `from` made to name `to`: a seat for a seat, or a
 * place or group for one of the same kind. A tribe left out beside a swapped seat takes the new seat's
 * tribe, as a slot edit gives it, and is not counted; `people` is the content's, which that edit reads.
 * Other rules, the computer seats and the units keep naming `from`.
 */
export function replaceInRules(
  script: ScriptDocument,
  ids: readonly RuleId[],
  from: Replaced,
  to: Replaced,
  people: PeopleIndex,
): Replacement {
  const kind = kindOf(script, from);
  if (kindOf(script, to) !== kind) throw new Error(`rules: ${from} and ${to} are not of one kind`);
  const step = ruleStep(kind === 'seat' ? 'replaceSeat' : 'replacePlace', counted(ids));
  if (from === to)
    return {
      ...ruleEdit(
        script,
        withRules(script, ids, (rule) => rule),
        step,
      ),
      replaced: 0,
    };
  let count = 0;
  const swap = (referent: unknown) => (referent === from ? to : undefined);
  const seatTribes = {
    seatTribe: (seat: number) => script.seats.find((each) => each.seat === seat)?.tribe,
    people,
  };
  /** `slot` with its referents swapped, its fields written as a slot edit writes them, so a tribe left
   *  out beside the seat goes with the seat. */
  const swapped = <Slot extends SlotLine>(slot: Slot, fields: readonly LineField[]): Slot['line'] => {
    const replaced = replaceReferents(slot.line, fields, swap);
    if (replaced === slot.line) return slot.line;
    const values = Object.fromEntries(
      fields
        .filter(({ name }) => storedIn(replaced, name) !== storedIn(slot.line, name))
        .map(({ name }) => [name, storedIn(replaced, name)]),
    );
    count += Object.keys(values).length;
    return filledSlot(slot, values, seatTribes).line;
  };
  const next = withRules(script, ids, (rule) => {
    const conditions = rewritten(rule.conditions, (line) =>
      swapped({ list: 'conditions', line }, GOAL_FIELDS[line.kind]),
    );
    const actions = rewritten(rule.actions, (line) =>
      swapped({ list: 'actions', line }, RESULT_FIELDS[line.kind]),
    );
    return conditions === rule.conditions && actions === rule.actions
      ? rule
      : { ...rule, conditions, actions };
  });
  return { ...ruleEdit(script, next, step), replaced: count };
}

/** Times shifted, or why the script stayed as it was, and the rules that now repeat at another pace. */
export type ShiftedTimes = ScriptEdit & {
  /** `outOfRange`: a shifted time would fall before 0 or past the longest time a line holds, or a random
   *  time's fewest seconds to none. */
  readonly refused: 'outOfRange' | null;
  /** Repeating rules whose interval moved: the shift changed how often they fire, not only when. */
  readonly paceChanged: readonly RuleId[];
};

type Condition = Rule['conditions'][number];
/** A time condition that holds a time. */
type TimedCondition = Extract<Condition, { readonly kind: 'timePassed' | 'randomTimePassed' }> & {
  readonly seconds: number;
};
const isTimed = (line: Condition): line is TimedCondition =>
  (line.kind === 'timePassed' || line.kind === 'randomTimePassed') && line.seconds !== null;

/** The fewest seconds a random time of `line` draws, which a shift moves with its seconds; undefined for
 *  a time that has none. */
function leastOf(line: TimedCondition): number | undefined {
  if (line.kind !== 'randomTimePassed') return undefined;
  const least = line.minSeconds ?? HALF_TIME_MIN_SECONDS;
  return least === HALF_TIME_MIN_SECONDS ? undefined : least;
}

/** How far a shift may take `line` earlier: its time to the start, or its fewest seconds to the least
 *  one above none, below which the time would draw from half of its seconds instead. */
function earlierRoom(line: TimedCondition): number {
  const least = leastOf(line);
  return least === undefined ? line.seconds : least - (HALF_TIME_MIN_SECONDS + 1);
}

/** `line` later by `by` seconds, its fewest seconds with it, so the span it draws from keeps its width. */
function shiftedLine(line: TimedCondition, by: number): TimedCondition {
  const seconds = line.seconds + by;
  if (line.kind !== 'randomTimePassed') return { ...line, seconds };
  const least = leastOf(line);
  return least === undefined ? { ...line, seconds } : { ...line, seconds, minSeconds: least + by };
}

/** The indexes of the conditions of `rule` a shift moves: every time condition that holds a time, but
 *  the pause of a repeating rule, which paces the rule and marks no moment of the match. */
function shiftedLines(rule: Rule): ReadonlySet<number> {
  const { pause } = pausable(rule) ? repeatTimes(rule) : { pause: undefined };
  const moved = new Set<number>();
  for (const [at, line] of rule.conditions.entries()) if (isTimed(line) && at !== pause) moved.add(at);
  return moved;
}

/** A time condition a shift moves: its rule, its index among the rule's conditions and its time. */
export interface ShiftedTime {
  readonly rule: RuleId;
  readonly at: number;
  readonly seconds: number;
}

/** How far a shift may go one way, and the time that bounds it; `least` where a random time's fewest
 *  seconds bound it rather than its time. */
interface ShiftLimit {
  readonly most: number;
  readonly by: ShiftedTime;
  readonly least?: number;
}

/** What a shift of some rules moves: their time conditions in run order, the repeating rules whose
 *  pause stays, and how far each way the times may go; no reach without a time to move. */
export interface ShiftPlan {
  readonly times: readonly ShiftedTime[];
  readonly paused: readonly RuleId[];
  readonly reach: { readonly earlier: ShiftLimit; readonly later: ShiftLimit } | null;
}

/** What shifting the times of rules `ids` moves: the earliest time may go back to the match's start, a
 *  random time's fewest seconds to 1, the latest time up to the longest time a line holds. */
export function shiftPlan(script: ScriptDocument, ids: readonly RuleId[]): ShiftPlan {
  const chosen: ReadonlySet<RuleId> = new Set(ids);
  const rules = script.folders.flatMap((folder) => folder.rules.filter((rule) => chosen.has(rule.id)));
  const moved = rules.flatMap((rule) =>
    [...shiftedLines(rule)].flatMap((at) => {
      const line = rule.conditions[at];
      return line !== undefined && isTimed(line)
        ? [
            {
              time: { rule: rule.id, at, seconds: line.seconds },
              room: earlierRoom(line),
              least: leastOf(line),
            },
          ]
        : [];
    }),
  );
  const times = moved.map(({ time }) => time);
  const paused = rules
    .filter((rule) => pausable(rule) && repeatTimes(rule).pause !== undefined)
    .map((rule) => rule.id);
  const [first] = moved;
  if (first === undefined) return { times, paused, reach: null };
  const earliest = moved.reduce((low, each) => (each.room < low.room ? each : low), first);
  const latest = times.reduce((high, time) => (time.seconds > high.seconds ? time : high), first.time);
  return {
    times,
    paused,
    reach: {
      earlier: {
        most: earliest.room,
        by: earliest.time,
        ...(earliest.least === undefined ? {} : { least: earliest.least }),
      },
      later: { most: INT32_MAX - latest.seconds, by: latest },
    },
  };
}

/**
 * Every time condition of rules `ids` later by `seconds`, or earlier for a negative amount, all of them
 * or none. The pause of a repeating rule stays.
 */
export function shiftTimes(script: ScriptDocument, ids: readonly RuleId[], seconds: number): ShiftedTimes {
  if (!Number.isSafeInteger(seconds)) throw new RangeError(`rules: ${seconds} is no whole number of seconds`);
  const paceChanged: RuleId[] = [];
  let outOfRange = false;
  let moves = 0;
  const next = withRules(script, ids, (rule) => {
    const moved = shiftedLines(rule);
    const { interval } = pausable(rule) ? repeatTimes(rule) : { interval: undefined };
    const conditions = rewritten(rule.conditions, (line, at) => {
      if (seconds === 0 || !moved.has(at) || !isTimed(line)) return line;
      const shifted = shiftedLine(line, seconds);
      if (seconds < -earlierRoom(line) || !ConditionLine.safeParse(shifted).success) outOfRange = true;
      moves += 1;
      if (at === interval) paceChanged.push(rule.id);
      return shifted;
    });
    return conditions === rule.conditions ? rule : { ...rule, conditions };
  });
  // The step counts the conditions it moved, as the author is told.
  const step = ruleStep('shiftTimes', { count: moves });
  if (outOfRange) return { ...ruleEdit(script, script, step), refused: 'outOfRange', paceChanged: [] };
  return { ...ruleEdit(script, next, step), refused: null, paceChanged };
}
