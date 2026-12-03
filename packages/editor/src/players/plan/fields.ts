import {
  type Figure,
  INT32_MAX,
  INT32_MIN,
  MAX_SCHEDULE_SECONDS,
  type PeopleIndex,
  type Seat,
} from '@open-northland/data';
import {
  BUILD_COUNT_MAX,
  BUILD_DEFAULT_COUNT,
  type ComputerSeat,
  type ConditionId,
  type ConditionRef,
  type CounterId,
  FORCE_RATIO_MAX_PCT,
  FORMAT_AI_UNIT_LIMIT,
  PATROL_DEFAULT_PAUSE_SECONDS,
  PATROL_POINTS_MIN,
  type SignalId,
} from '@open-northland/map-format';
import { figureWith, pairOfFigure } from '../../objects/played.js';
import type { Bounds } from '../../rules/modules/module.js';

export type PlanCondition = ComputerSeat['conditions'][number];
export type PlanTask = ComputerSeat['tasks'][number];
export type ConditionKind = PlanCondition['kind'];
export type TaskKind = PlanTask['kind'];
/** What a task or a combined condition waits for: a condition of the seat by its id or the signal it
 *  waits for, `always`, `never`, or unfilled. */
export type PlanRef = PlanTask['condition'];

/** The conditions a plan offers, in the order the picker lists them. */
export const CONDITION_KINDS: readonly ConditionKind[] = [
  'soldierCount',
  'someoneInArea',
  'buildingInArea',
  'forceInArea',
  'seatAttacked',
  'casualtyCount',
  'inhabitantCount',
  'goodsAmount',
  'counterIs',
  'timeSinceStart',
  'timerCycle',
  'delayedChange',
  'signalRaised',
  'combined',
  'stanceIs',
  'seatMet',
  'seatDiedOut',
  'always',
];
export const TASK_KINDS: readonly TaskKind[] = [
  'defend',
  'attack',
  'attackSeat',
  'patrol',
  'landing',
  'spawnPeople',
  'build',
  'setStance',
  'setParts',
  'switchOnRule',
  'disband',
];

const CONDITIONS: ReadonlySet<string> = new Set(CONDITION_KINDS);
/** Whether a row of a plan is one of its conditions, else one of its tasks. */
export const isPlanCondition = (row: PlanCondition | PlanTask): row is PlanCondition =>
  CONDITIONS.has(row.kind);

/** The tasks whose weight shares the free soldiers among them. */
const BANDS: ReadonlySet<TaskKind> = new Set(['defend', 'attack', 'attackSeat', 'patrol', 'landing']);
export const weighted = (kind: TaskKind): boolean => BANDS.has(kind);
/** The tasks that last while their condition holds: the soldiers' tasks and a build; the others run
 *  once it holds. */
export const lastsWhileHeld = (kind: TaskKind): boolean => weighted(kind) || kind === 'build';
/** The tasks that act each time their condition turns true; the others of the once kind act once. */
const EACH_TIME: ReadonlySet<TaskKind> = new Set(['setParts', 'switchOnRule']);
export const actsEachTime = (kind: TaskKind): boolean => EACH_TIME.has(kind);

/** The conditions the game judges on every tenth turn of the seat, which the plan says. */
const RANGE_KINDS: ReadonlySet<ConditionKind> = new Set(['someoneInArea', 'buildingInArea', 'forceInArea']);
export const judgedSeldom = (kind: ConditionKind): boolean => RANGE_KINDS.has(kind);

/** The numbers the plan's fields offer, editor design values within the format's
 *  wider bounds; a stored value past them stays and a typed one is taken on a second confirm. */
export const PLAN_BOUNDS = {
  people: { min: 0, max: 999 },
  weight: { min: 1, max: 100 },
  soldiers: { min: 0, max: 500 },
  counted: { min: 1, max: 500 },
  created: { min: 1, max: 100 },
  goods: { min: 0, max: 9999 },
  casualties: { min: 0, max: 9999 },
  counter: { min: -9999, max: 9999 },
  ratio: { min: 1, max: FORCE_RATIO_MAX_PCT },
  built: { min: 1, max: BUILD_COUNT_MAX },
} as const satisfies Record<string, Bounds>;
/** What the format stores in a number of the plan, and in a counter's value. */
const STORED_BOUNDS: Bounds = { min: 0, max: INT32_MAX };
const INT32_BOUNDS: Bounds = { min: INT32_MIN, max: INT32_MAX };
/** What the format stores in a time of the plan, in seconds. */
export const PLAN_SECONDS: Bounds = { min: 0, max: MAX_SCHEDULE_SECONDS };
/** The soldiers field of a task that sets no cap, which the format stores as the absent field. */
export const NO_SOLDIER_CAP = 0;

/** What a new row reads off the map: its own seat, another seat of the roster (the seat itself when
 *  there is none), the person a task makes, the good a stock condition counts, the building a build
 *  raises, a signal whose slot no other condition of the plan holds, null while the map has none, and
 *  the script's first counter, null while it has none. */
export interface RowDefaults {
  readonly seat: Seat;
  readonly other: Seat;
  readonly figure: Figure;
  readonly good: string;
  readonly house: string;
  readonly signal: SignalId | null;
  readonly counter: CounterId | null;
}

/** What names the people a plan's task makes: the content's people, and the people of the plan's seat,
 *  which a figure that names none is of. */
export interface PlanPeople {
  readonly people: PeopleIndex;
  readonly seatTribe: string | undefined;
}

/** The two fields a task that makes people shows its figure as: the people, and the trade as the job
 *  the content plays it by. */
export const FIGURE_TRIBE_FIELD = 'tribe';
export const FIGURE_JOB_FIELD = 'job';
type FigureField = typeof FIGURE_TRIBE_FIELD | typeof FIGURE_JOB_FIELD;
type SpawnTask = Extract<PlanTask, { readonly kind: 'spawnPeople' }>;

/** Whether `field` of `row` is one of the two its figure shows as. */
export const isFigureField = (row: PlanCondition | PlanTask, field: string): field is FigureField =>
  row.kind === 'spawnPeople' && (field === FIGURE_TRIBE_FIELD || field === FIGURE_JOB_FIELD);

/** The people or the job the figure of `task` shows: the people it names or the seat's, and the job the
 *  content plays it as, its profession or species where the content has none. */
function figureValue(
  task: SpawnTask,
  field: FigureField,
  { people, seatTribe }: PlanPeople,
): string | undefined {
  const { figure } = task;
  const pair = pairOfFigure(figure, seatTribe, people);
  if (field === FIGURE_TRIBE_FIELD)
    return pair?.tribe ?? ('species' in figure ? undefined : figure.tribe) ?? seatTribe;
  return pair?.job ?? ('species' in figure ? figure.species : figure.profession);
}

/** `task` making the people or the job `value` in place of its figure's; the very task where that
 *  names nobody. */
export function withFigureField(
  task: SpawnTask,
  field: FigureField,
  value: string,
  of: PlanPeople,
): SpawnTask {
  const figure = figureWith(task.figure, { [field]: value }, of.seatTribe, of.people);
  return figure === undefined ? task : { ...task, figure };
}

/** A new row's numbers, editor design values: a wait of ten minutes, a minute's timer and delay, ten
 *  soldiers counted, a weight of ten, one to ten soldiers on a task, one person made, fifty goods,
 *  twenty people, ten casualties, a counter at one, as many soldiers as the enemy has. */
const NEW_ROW = {
  waitSeconds: 600,
  minuteSeconds: 60,
  soldiers: 10,
  weight: 10,
  fewest: 1,
  most: 10,
  created: 1,
  goods: 50,
  inhabitants: 20,
  casualties: 10,
  counterValue: 1,
  ratioPct: 100,
} as const;
/** The weight of a task no soldier takes, as every converted map writes it. */
const ONE_OFF_WEIGHT = 100;

/**
 * A new condition of `kind` named `id`: a place and a combined reference unfilled, a seat the plan's
 * own or the other one the map has, any building, a delay counted from `of`, the first other condition,
 * a signal `defaults.signal`, which names the condition in place of `id`. Null for a delay without a
 * condition to count from and a signal condition without a signal.
 */
export function blankCondition(
  kind: ConditionKind,
  id: ConditionId,
  of: ConditionRef | null,
  defaults: RowDefaults,
): PlanCondition | null {
  const { seat, other } = defaults;
  switch (kind) {
    case 'always':
      return { id, kind };
    case 'timeSinceStart':
      return { id, kind, seconds: NEW_ROW.waitSeconds };
    case 'timerCycle':
      return {
        id,
        kind,
        delaySeconds: 0,
        onSeconds: NEW_ROW.minuteSeconds,
        offSeconds: NEW_ROW.minuteSeconds,
      };
    case 'combined':
      return { id, kind, require: 'all', conditions: [null] };
    case 'delayedChange':
      return { id, kind, of, delaySeconds: NEW_ROW.minuteSeconds };
    case 'stanceIs':
      return { id, kind, from: other, to: seat, stance: 'enemy' };
    case 'someoneInArea':
      return { id, kind, area: null, seat: 'others', enemiesOnly: true };
    case 'buildingInArea':
      return { id, kind, area: null, seat: 'others', enemiesOnly: true };
    case 'seatMet':
      return { id, kind, seer: seat, seen: other };
    case 'seatDiedOut':
      return { id, kind, seat: other };
    case 'soldierCount':
      return { id, kind, seat, count: NEW_ROW.soldiers };
    case 'signalRaised':
      return defaults.signal === null ? null : { kind, signal: defaults.signal };
    case 'seatAttacked':
      return { id, kind, victim: seat, attacker: other };
    case 'goodsAmount':
      return { id, kind, seat: other, good: defaults.good, amount: NEW_ROW.goods };
    case 'inhabitantCount':
      return { id, kind, seat: other, count: NEW_ROW.inhabitants };
    case 'casualtyCount':
      return { id, kind, seat, tally: 'soldiersLost', count: NEW_ROW.casualties };
    case 'counterIs':
      return { id, kind, counter: defaults.counter, comparison: 'atLeast', value: NEW_ROW.counterValue };
    case 'forceInArea':
      return { id, kind, area: null, atLeastPct: NEW_ROW.ratioPct };
  }
}

/** A new task of `kind`: the soldiers' tasks run through the whole match, the others wait for a
 *  condition the author picks; a place unfilled. */
export function blankTask(kind: TaskKind, defaults: RowDefaults): PlanTask {
  const soldiers = { area: null, soldiers: { min: NEW_ROW.fewest, max: NEW_ROW.most } };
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
        orders: 'attack',
      };
    case 'spawnPeople':
      return {
        kind,
        weight: ONE_OFF_WEIGHT,
        condition: null,
        figure: defaults.figure,
        point: null,
        into: 'none',
        count: NEW_ROW.created,
        once: true,
      };
    case 'setStance':
      return { kind, weight: ONE_OFF_WEIGHT, condition: null, to: defaults.other, stance: 'enemy' };
    case 'disband':
      return { kind, condition: null };
    case 'setParts':
      return { kind, condition: null, parts: ['military'], on: false };
    case 'switchOnRule':
      return { kind, condition: null, rule: null };
    case 'attackSeat':
      return {
        kind,
        weight: NEW_ROW.weight,
        condition: null,
        soldiers: soldiers.soldiers,
        rally: null,
        target: defaults.other,
        orders: 'attack',
      };
    case 'patrol':
      return {
        kind,
        weight: NEW_ROW.weight,
        condition: null,
        soldiers: soldiers.soldiers,
        points: Array.from({ length: PATROL_POINTS_MIN }, () => null),
        orders: 'attack',
      };
    case 'build':
      return { kind, condition: null, houseType: defaults.house, area: null };
    case 'landing':
      return {
        kind,
        weight: NEW_ROW.weight,
        condition: null,
        ...soldiers,
        rally: null,
        landAt: null,
        orders: 'attack',
      };
  }
}

/**
 * What a field of a row takes, which says the control that edits it: a condition reference, the one
 * condition a delay counts from, a seat (with `others`, every other seat, where the row takes it), a place,
 * a building type or any, a job, a tribe, a group of people or none, an attitude, the soldiers'
 * orders, how a combined condition counts its conditions, a signal, a number offered within `offered`
 * and stored within the format's bounds, or a time in seconds. Null for a flag, which the row's words
 * read, and for a field the row has not.
 */
export type PlanPick =
  | { readonly kind: 'condition' }
  | { readonly kind: 'of' }
  | { readonly kind: 'seat'; readonly others: boolean }
  | { readonly kind: 'place'; readonly place: 'area' | 'point' }
  /** A building type, with `any` for a condition that counts any building. */
  | { readonly kind: 'houseType'; readonly any: boolean }
  | {
      readonly kind:
        | 'job'
        | 'tribe'
        | 'group'
        | 'stance'
        | 'orders'
        | 'require'
        | 'signal'
        | 'good'
        | 'counter'
        | 'rule'
        | 'tally'
        | 'comparison'
        | 'parts'
        | 'on'
        | 'vehicleType';
    }
  | { readonly kind: 'number'; readonly offered: Bounds; readonly stored: Bounds }
  | { readonly kind: 'time' };

/** The field of a `signalRaised` condition that names the signal it waits for. */
export const SIGNAL_FIELD = 'signal';
/** The flag of a task with a weight that keeps it from running, which the format leaves out while
 *  the task runs. */
export const INACTIVE_FIELD = 'inactive';
/** The flag of a delay that counts from its condition turning off, which the format leaves out while
 *  it counts from its turning on. */
export const ON_DEACTIVATION_FIELD = 'onDeactivation';

/** The flags each kind of row may hold, which the format writes only while they are on. */
const ROW_FLAGS: Readonly<Record<ConditionKind | TaskKind, readonly string[]>> = {
  always: [],
  timeSinceStart: [],
  timerCycle: [],
  combined: ['sticky'],
  delayedChange: ['sticky', ON_DEACTIVATION_FIELD],
  stanceIs: ['sticky'],
  someoneInArea: ['sticky', 'enemiesOnly', 'soldiersOnly'],
  buildingInArea: ['sticky', 'enemiesOnly', 'finishedOnly'],
  seatMet: ['sticky'],
  seatDiedOut: [],
  soldierCount: ['sticky'],
  signalRaised: ['raisedAtStart'],
  seatAttacked: [],
  goodsAmount: ['sticky'],
  inhabitantCount: ['sticky'],
  casualtyCount: ['sticky'],
  counterIs: ['sticky'],
  forceInArea: ['sticky'],
  defend: [INACTIVE_FIELD],
  attack: [INACTIVE_FIELD],
  spawnPeople: [INACTIVE_FIELD, 'once'],
  setStance: [INACTIVE_FIELD],
  disband: [],
  setParts: [INACTIVE_FIELD],
  switchOnRule: [INACTIVE_FIELD],
  attackSeat: [INACTIVE_FIELD],
  patrol: [INACTIVE_FIELD],
  build: [INACTIVE_FIELD],
  landing: [INACTIVE_FIELD],
};

/** Whether `field` is an on-off flag of rows of `row`'s kind. */
export const isPlanFlag = (row: PlanCondition | PlanTask, field: string): boolean =>
  ROW_FLAGS[row.kind].includes(field);

/** The on-off flag `field` of `row`, off while the row leaves it out; undefined for a field that is
 *  no flag of the row. */
export function planFlag(row: PlanCondition | PlanTask, field: string): boolean | undefined {
  return isPlanFlag(row, field) ? Reflect.get(row, field) === true : undefined;
}

/** The fields of a soldiers' task that lie in its `soldiers`: the fewest and the most it takes. */
const SOLDIER_FIELDS: ReadonlySet<string> = new Set(['min', 'max']);
/** Whether `field` of `row` is one of a soldiers' task's bounds. */
export const isSoldierBound = (row: PlanCondition | PlanTask, field: string): boolean =>
  SOLDIER_FIELDS.has(field) && 'soldiers' in row;

/** The fields of a row whose absence stands for a value (MAP-FORMAT.md "Defaults"), by kind: the
 *  format leaves the value out, and reads it back from absence. */
const VALUE_DEFAULTS: Readonly<Partial<Record<ConditionKind | TaskKind, Readonly<Record<string, number>>>>> =
  {
    patrol: { pauseSeconds: PATROL_DEFAULT_PAUSE_SECONDS },
    build: { count: BUILD_DEFAULT_COUNT },
  };

/** The value field `field` of a row of `kind` stands for while absent; undefined for a field with none. */
export const valueDefault = (kind: ConditionKind | TaskKind, field: string): number | undefined =>
  VALUE_DEFAULTS[kind]?.[field];

/** What field `field` of `row` holds, a soldiers' task's `min` and `max` read from its `soldiers`, the
 *  people and the job of a task that makes people from its figure, an absent field with a value default
 *  as that value. */
export function planValue(row: PlanCondition | PlanTask, field: string, of: PlanPeople): unknown {
  if ('soldiers' in row && SOLDIER_FIELDS.has(field)) return Reflect.get(row.soldiers, field);
  if (row.kind === 'spawnPeople' && isFigureField(row, field)) return figureValue(row, field, of);
  const value: unknown = Reflect.get(row, field);
  return value === undefined ? valueDefault(row.kind, field) : value;
}

/** The field of the `i`th condition a combined condition joins. */
export const combinedField = (at: number): string => `conditions.${at}`;
/** The index a combined condition's field names, or null for another field. */
export function combinedIndex(field: string): number | null {
  const match = /^conditions\.(\d+)$/.exec(field);
  return match?.[1] === undefined ? null : Number(match[1]);
}

/** The field of the `i`th point of a patrol's round. */
export const patrolPointField = (at: number): string => `points.${at}`;
/** The index a patrol's point field names, or null for another field. */
export function patrolPointIndex(field: string): number | null {
  const match = /^points\.(\d+)$/.exec(field);
  return match?.[1] === undefined ? null : Number(match[1]);
}

/** What field `field` of `row` holds as its slot's popover reads it: one reference of a combined
 *  condition, one point of a patrol, a task's soldiers without a cap as the number that says so, else
 *  the field. */
export function heldValue(row: PlanCondition | PlanTask, field: string, of: PlanPeople): unknown {
  const joined = combinedIndex(field);
  if (joined !== null) return row.kind === 'combined' ? row.conditions[joined] : undefined;
  const point = patrolPointIndex(field);
  if (point !== null) return row.kind === 'patrol' ? row.points[point] : undefined;
  if (field === 'max' && 'soldiers' in row) return row.soldiers.max ?? NO_SOLDIER_CAP;
  return planValue(row, field, of);
}

const TIMES: ReadonlySet<string> = new Set([
  'seconds',
  'delaySeconds',
  'onSeconds',
  'offSeconds',
  'pauseSeconds',
]);
const AREAS: ReadonlySet<string> = new Set(['area']);
const POINTS: ReadonlySet<string> = new Set(['rally', 'point', 'landAt']);
const SEATS: ReadonlySet<string> = new Set([
  'seat',
  'from',
  'to',
  'seer',
  'seen',
  'victim',
  'attacker',
  'target',
]);
/** Whether `field` of a row names a seat. */
export const isSeatField = (field: string): boolean => SEATS.has(field);
/** The kinds whose `seat` may hold `others`: the two range conditions. */
const OTHERS_SEAT: ReadonlySet<string> = new Set<ConditionKind>(['someoneInArea', 'buildingInArea']);

const number = (offered: Bounds, stored = STORED_BOUNDS): PlanPick => ({ kind: 'number', offered, stored });

/** The optional fields of a row that a control edits: a building condition's house type, a patrol's
 *  pause, a build's count, a landing's ship. */
const OPTIONAL_FIELDS: Readonly<Partial<Record<ConditionKind | TaskKind, string>>> = {
  buildingInArea: 'houseType',
  patrol: 'pauseSeconds',
  build: 'count',
  landing: 'vehicleType',
};

/** A field a row holds, or may hold: an optional field, a task's bounds of soldiers, of which the cap
 *  is optional, and a patrol's points. */
const holdsField = (row: PlanCondition | PlanTask, field: string): boolean =>
  field in row ||
  OPTIONAL_FIELDS[row.kind] === field ||
  isFigureField(row, field) ||
  isSoldierBound(row, field) ||
  (row.kind === 'patrol' && patrolPointIndex(field) !== null);

export function planPick(row: PlanCondition | PlanTask, field: string): PlanPick | null {
  if (!holdsField(row, field) && combinedIndex(field) === null) return null;
  if (TIMES.has(field)) return { kind: 'time' };
  if (AREAS.has(field)) return { kind: 'place', place: 'area' };
  if (POINTS.has(field) || patrolPointIndex(field) !== null) return { kind: 'place', place: 'point' };
  if (SEATS.has(field)) return { kind: 'seat', others: OTHERS_SEAT.has(row.kind) && field === 'seat' };
  switch (field) {
    case 'condition':
      return { kind: 'condition' };
    case 'of':
      return { kind: 'of' };
    case 'houseType':
      return { kind: 'houseType', any: row.kind !== 'build' };
    case FIGURE_JOB_FIELD:
    case FIGURE_TRIBE_FIELD:
      return { kind: field };
    case 'into':
      return { kind: 'group' };
    case 'require':
      return { kind: 'require' };
    case 'orders':
      return { kind: 'orders' };
    case SIGNAL_FIELD:
      return row.kind === 'signalRaised' ? { kind: 'signal' } : null;
    case 'stance':
      return { kind: 'stance' };
    case 'weight':
      return number(PLAN_BOUNDS.weight, { ...STORED_BOUNDS, min: PLAN_BOUNDS.weight.min });
    case 'min':
    case 'max':
      return number(PLAN_BOUNDS.soldiers);
    case 'count':
      if (row.kind === 'casualtyCount') return number(PLAN_BOUNDS.casualties);
      if (row.kind === 'build') return number(PLAN_BOUNDS.built, PLAN_BOUNDS.built);
      return row.kind === 'spawnPeople'
        ? number(PLAN_BOUNDS.created, { ...STORED_BOUNDS, min: PLAN_BOUNDS.created.min })
        : number(PLAN_BOUNDS.counted, { ...STORED_BOUNDS, min: PLAN_BOUNDS.counted.min });
    case 'amount':
      return number(PLAN_BOUNDS.goods);
    case 'value':
      return number(PLAN_BOUNDS.counter, INT32_BOUNDS);
    case 'atLeastPct':
      return number(PLAN_BOUNDS.ratio, PLAN_BOUNDS.ratio);
    case 'good':
    case 'counter':
    case 'rule':
    case 'tally':
    case 'comparison':
    case 'parts':
    case 'on':
    case 'vehicleType':
      return { kind: field };
    default:
      return combinedIndex(field) === null ? null : { kind: 'condition' };
  }
}

/** The people a seat breeds towards when the plan sets none: the format's default. */
export const DEFAULT_PEOPLE = FORMAT_AI_UNIT_LIMIT;
