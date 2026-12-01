import {
  type ComputerSeat,
  FORMAT_AI_UNIT_LIMIT,
  INT32_MAX,
  MAX_SCHEDULE_SECONDS,
  type Seat,
  type SignalId,
} from '@open-northland/data/map-format';
import type { Bounds } from '../../rules/modules/module.js';

export type PlanCondition = ComputerSeat['conditions'][number];
export type PlanTask = ComputerSeat['tasks'][number];
export type ConditionKind = PlanCondition['kind'];
export type TaskKind = PlanTask['kind'];
/** What a task or a combined condition waits for: a condition's slot, `always`, `never`, or unfilled. */
export type PlanRef = PlanTask['condition'];

/** The conditions a plan offers, in the order the picker lists them. */
export const CONDITION_KINDS: readonly ConditionKind[] = [
  'onNumberOfSoldiers',
  'onCreatureInRange',
  'onHouseInRange',
  'onTime',
  'onTimer',
  'onConditionChangeDelayed',
  'onExternal',
  'onConditions',
  'onDiplomacyChange',
  'onPlayerSeen',
  'onPlayerDead',
  'true',
];
export const TASK_KINDS: readonly TaskKind[] = [
  'defend',
  'attack',
  'createCreatures',
  'changeDiplomacy',
  'selfDestroyPlayer',
];

const CONDITIONS: ReadonlySet<string> = new Set(CONDITION_KINDS);
/** Whether a row of a plan is one of its conditions, else one of its tasks. */
export const isPlanCondition = (row: PlanCondition | PlanTask): row is PlanCondition =>
  CONDITIONS.has(row.kind);

/** The tasks that last while their condition holds; the others run once it holds. */
const LASTING: ReadonlySet<TaskKind> = new Set(['defend', 'attack']);
export const lastsWhileHeld = (kind: TaskKind): boolean => LASTING.has(kind);
/** The tasks whose weight shares the free soldiers among them. */
export const weighted = lastsWhileHeld;

/** The conditions the game judges on every tenth turn of the seat, which the plan says. */
const RANGE_KINDS: ReadonlySet<ConditionKind> = new Set(['onCreatureInRange', 'onHouseInRange']);
export const judgedSeldom = (kind: ConditionKind): boolean => RANGE_KINDS.has(kind);

/** The numbers the plan's fields offer, editor design values within the format's
 *  wider bounds; a stored value past them stays and a typed one is taken on a second confirm. */
export const PLAN_BOUNDS = {
  people: { min: 0, max: 999 },
  weight: { min: 1, max: 100 },
  soldiers: { min: 0, max: 500 },
  created: { min: 1, max: 100 },
} as const satisfies Record<string, Bounds>;
/** What the format stores in a number of the plan. */
const STORED_BOUNDS: Bounds = { min: 0, max: INT32_MAX };
/** What the format stores in a time of the plan, in seconds. */
export const PLAN_SECONDS: Bounds = { min: 0, max: MAX_SCHEDULE_SECONDS };
/** The soldiers field of a task that sets no cap, which the format stores as the absent field. */
export const NO_SOLDIER_CAP = 0;

/** What a new row reads off the map: its own seat, another seat of the roster (the seat itself when
 *  there is none), the tribe a new person takes and the job, and a signal whose slot no other
 *  condition of the plan holds, null while the map has none. */
export interface RowDefaults {
  readonly seat: Seat;
  readonly other: Seat;
  readonly tribe: string;
  readonly job: string;
  readonly signal: SignalId | null;
}

/** A new row's numbers, editor design values: a wait of ten minutes, a minute's timer and delay, ten
 *  soldiers counted, a weight of ten, one to ten soldiers on a task, one person made. */
const NEW_ROW = {
  waitSeconds: 600,
  minuteSeconds: 60,
  soldiers: 10,
  weight: 10,
  fewest: 1,
  most: 10,
  created: 1,
} as const;
/** The weight of a task no soldier takes, as every converted map writes it. */
const ONE_OFF_WEIGHT = 100;

/**
 * A new condition of `kind` at `slot`: a place and a combined reference unfilled, a seat the plan's own
 * or the other one the map has, a delay counted from `source`, the first other condition, a signal
 * `defaults.signal`, whose slot the condition takes. Null for a delay without a source and a signal
 * condition without a signal.
 */
export function blankCondition(
  kind: ConditionKind,
  slot: number,
  source: number | null,
  defaults: RowDefaults,
): PlanCondition | null {
  const { seat, other } = defaults;
  switch (kind) {
    case 'true':
      return { slot, kind };
    case 'onTime':
      return { slot, kind, seconds: NEW_ROW.waitSeconds };
    case 'onTimer':
      return {
        slot,
        kind,
        delaySeconds: 0,
        activeSeconds: NEW_ROW.minuteSeconds,
        inactiveSeconds: NEW_ROW.minuteSeconds,
      };
    case 'onConditions':
      return { slot, kind, sticky: false, mode: 'all', slots: [null] };
    case 'onConditionChangeDelayed':
      // A delay counts from another condition, which a plan without one lacks.
      if (source === null) return null;
      return {
        slot,
        kind,
        sticky: false,
        source,
        onActivation: true,
        delaySeconds: NEW_ROW.minuteSeconds,
      };
    case 'onDiplomacyChange':
      return { slot, kind, sticky: false, from: other, to: seat, stance: 'enemy' };
    case 'onCreatureInRange':
      return { slot, kind, sticky: false, area: null, player: 'any', enemiesOnly: true, soldiersOnly: false };
    case 'onHouseInRange':
      return {
        slot,
        kind,
        sticky: false,
        area: null,
        player: 'any',
        enemiesOnly: true,
        houseType: 'any',
        finishedOnly: false,
      };
    case 'onPlayerSeen':
      return { slot, kind, sticky: false, seer: seat, seen: other };
    case 'onPlayerDead':
      return { slot, kind, player: other };
    case 'onNumberOfSoldiers':
      return { slot, kind, sticky: false, count: NEW_ROW.soldiers, player: seat };
    case 'onExternal':
      return defaults.signal === null ? null : { kind, signal: defaults.signal, raised: false };
  }
}

/** A new task of `kind`: the soldiers' tasks run through the whole match, the others wait for a
 *  condition the author picks; a place unfilled. */
export function blankTask(kind: TaskKind, defaults: RowDefaults): PlanTask {
  const soldiers = { area: null, min: NEW_ROW.fewest, max: NEW_ROW.most };
  switch (kind) {
    case 'defend':
      return { kind, weight: NEW_ROW.weight, condition: 'always', ...soldiers };
    case 'attack':
      return {
        kind,
        weight: NEW_ROW.weight,
        condition: null,
        ...soldiers,
        rally: null,
        stance: 'attack',
      };
    case 'createCreatures':
      return {
        kind,
        weight: ONE_OFF_WEIGHT,
        condition: null,
        tribe: defaults.tribe,
        job: defaults.job,
        point: null,
        count: NEW_ROW.created,
        once: true,
      };
    case 'changeDiplomacy':
      return { kind, weight: ONE_OFF_WEIGHT, condition: null, player: defaults.other, stance: 'enemy' };
    case 'selfDestroyPlayer':
      return { kind, condition: null };
  }
}

/**
 * What a field of a row takes, which says the control that edits it: a condition reference, the one
 * condition a delay counts from, a seat (with `any`, every other seat, where the row takes it), a place,
 * a building type or `any`, a job, a tribe, a group of people or none, an attitude, the soldiers'
 * stance, how a combined condition joins its conditions, a signal, a number offered within `offered`
 * and stored within the format's bounds, or a time in seconds. Null for a flag, which the row's words
 * read, and for a field the row has not.
 */
export type PlanPick =
  | { readonly kind: 'condition' }
  | { readonly kind: 'source' }
  | { readonly kind: 'seat'; readonly any: boolean }
  | { readonly kind: 'place'; readonly place: 'area' | 'point' }
  | { readonly kind: 'houseType' }
  | { readonly kind: 'job' | 'tribe' | 'group' | 'stance' | 'soldierStance' | 'mode' | 'signal' }
  | { readonly kind: 'number'; readonly offered: Bounds; readonly stored: Bounds }
  | { readonly kind: 'time' };

/** The field of an `onExternal` condition that names the signal it waits for. */
export const SIGNAL_FIELD = 'signal';
/** The flag of a task with a weight that keeps it from running, which the format leaves out while
 *  the task runs. */
export const INACTIVE_FIELD = 'inactive';

/** The on-off flag `field` of `row`: a flag the row holds, or whether a task with a weight is
 *  inactive; undefined for a field that is no flag of the row. */
export function planFlag(row: PlanCondition | PlanTask, field: string): boolean | undefined {
  if (field === INACTIVE_FIELD) return 'weight' in row ? row.inactive === true : undefined;
  const value: unknown = Reflect.get(row, field);
  return typeof value === 'boolean' ? value : undefined;
}

/** The field an attack's sentence names its soldiers' stance by, apart from an attitude. */
export const SOLDIER_STANCE_FIELD = 'soldierStance';

/** The field of the row a sentence's field stands for. */
export const rowField = (field: string): string => (field === SOLDIER_STANCE_FIELD ? 'stance' : field);
/** The field of the `i`th condition a combined condition joins. */
export const combinedField = (at: number): string => `slots.${at}`;
/** The index a combined condition's field names, or null for another field. */
export function combinedIndex(field: string): number | null {
  const match = /^slots\.(\d+)$/.exec(field);
  return match?.[1] === undefined ? null : Number(match[1]);
}

const TIMES: ReadonlySet<string> = new Set(['seconds', 'delaySeconds', 'activeSeconds', 'inactiveSeconds']);
const AREAS: ReadonlySet<string> = new Set(['area']);
const POINTS: ReadonlySet<string> = new Set(['rally', 'point']);
const SEATS: ReadonlySet<string> = new Set(['player', 'from', 'to', 'seer', 'seen']);
/** The seat fields that may hold `any`: those of the two range conditions. */
const ANY_SEAT: ReadonlySet<string> = new Set<ConditionKind>(['onCreatureInRange', 'onHouseInRange']);

const number = (offered: Bounds, stored = STORED_BOUNDS): PlanPick => ({ kind: 'number', offered, stored });

/** A field a row holds, or may hold: a created person's group and a task's cap of soldiers are
 *  optional. */
const holdsField = (row: PlanCondition | PlanTask, field: string): boolean =>
  field in row ||
  (field === 'group' && row.kind === 'createCreatures') ||
  (field === 'max' && (row.kind === 'defend' || row.kind === 'attack'));

export function planPick(row: PlanCondition | PlanTask, field: string): PlanPick | null {
  if (field === SOLDIER_STANCE_FIELD) return row.kind === 'attack' ? { kind: 'soldierStance' } : null;
  if (!holdsField(row, field) && combinedIndex(field) === null) return null;
  if (TIMES.has(field)) return { kind: 'time' };
  if (AREAS.has(field)) return { kind: 'place', place: 'area' };
  if (POINTS.has(field)) return { kind: 'place', place: 'point' };
  if (SEATS.has(field)) return { kind: 'seat', any: ANY_SEAT.has(row.kind) && field === 'player' };
  switch (field) {
    case 'condition':
      return { kind: 'condition' };
    case 'source':
      return { kind: 'source' };
    case 'houseType':
      return { kind: 'houseType' };
    case 'job':
    case 'tribe':
      return { kind: field };
    case 'group':
      return { kind: 'group' };
    case 'mode':
      return { kind: 'mode' };
    case SIGNAL_FIELD:
      return row.kind === 'onExternal' ? { kind: 'signal' } : null;
    case 'stance':
      return row.kind === 'attack' ? null : { kind: 'stance' };
    case 'weight':
      return number(PLAN_BOUNDS.weight, { ...STORED_BOUNDS, min: PLAN_BOUNDS.weight.min });
    case 'min':
    case 'max':
      return number(PLAN_BOUNDS.soldiers);
    case 'count':
      return row.kind === 'createCreatures'
        ? number(PLAN_BOUNDS.created, { ...STORED_BOUNDS, min: PLAN_BOUNDS.created.min })
        : number(PLAN_BOUNDS.soldiers);
    default:
      return combinedIndex(field) === null ? null : { kind: 'condition' };
  }
}

/** The people a seat breeds towards when the plan sets none: the format's default. */
export const DEFAULT_PEOPLE = FORMAT_AI_UNIT_LIMIT;
