import {
  COUNTER_COMPARISONS,
  type ComputerModuleId,
  ContentName,
  Count,
  Int32,
  MAP_AI_COMBINED_CONDITIONS,
  MAX_SCHEDULE_SECONDS,
  Seat,
  Stance,
} from '@open-northland/data';
import { z } from 'zod';
import { boundedSetOf, someSetOf } from '../canonical.js';
import {
  AreaId,
  ConditionId,
  ConditionRef,
  CounterRef,
  idNumber,
  Label,
  PeopleGroupId,
  PointId,
  RouteId,
  RuleId,
  SignalId,
  seatOr,
} from '../ids.js';
import { Figure } from './identity.js';
import { CASUALTY_TALLIES } from './line-values.js';

/** The loader's two fixed answers a task or a combined condition may name in place of a slot. */
export const AI_ALWAYS_REFERENCE = 100000;
export const AI_NEVER_REFERENCE = 100001;
/** How a `combined` condition counts the conditions it names. */
export const AI_REQUIRES = ['all', 'any', 'not', 'either'] as const;
/** The `OnConditions` code of each way, its index; code 0, and any code past them, never holds. */
export const AI_COMBINATORS = ['never', ...AI_REQUIRES] as const;
/** The orders an attack's soldiers are given, by their `MILITARY_MODE_*` code. */
export const AI_ATTACK_ORDERS = ['none', 'attack', 'defend', 'ignore', 'flee'] as const;
/** What a spawn task's `into` holds when its people join no group. */
const NO_GROUP = 'none';
/** The house type code of a building condition that takes any building, which stores no house type. */
export const AI_ANY_HOUSE_TYPE = 0;

/** `not` reads exactly one condition and `either` exactly two. */
const NOT_CONDITIONS = 1;
const EITHER_CONDITIONS = 2;
/** What the reader says of a random time whose fewest seconds pass its most. */
const RANDOM_TIME_REFUSAL = '`minSeconds` is more than `maxSeconds`';

/** The parts of a seat's computer player a plan may switch off, each the promise MAP-FORMAT.md
 *  "Computer seats" states for it. */
const COMPUTER_SWITCHES = [
  'collectResources',
  'guideBuild',
  'homeExpansion',
  'houseBuild',
  'military',
  'roadBuild',
] as const satisfies readonly ComputerModuleId[];
export const ComputerSwitch = z.enum(COMPUTER_SWITCHES);
export type ComputerSwitch = z.infer<typeof ComputerSwitch>;
const switchOrder = (part: ComputerSwitch): number => ComputerSwitch.options.indexOf(part);

/** The largest share a `forceInArea` condition asks of the enemy soldiers, in percent: ten to one. */
export const FORCE_RATIO_MAX_PCT = 1000;
/** How long a patrol stands at each point when it names no pause: it walks straight on. */
export const PATROL_DEFAULT_PAUSE_SECONDS = 0;
/** How many buildings a build task keeps standing when it names no count. */
export const BUILD_DEFAULT_COUNT = 1;
/** The most buildings a build task keeps standing: each one more costs its spot search a check against
 *  every site it ordered before. */
export const BUILD_COUNT_MAX = 20;
/** The most archers a `manTowers` task asks of one tower: four times the posts of the base game's largest
 *  tower, room for a pack's larger one. A tower holds no more than its posts take. */
export const TOWER_ARCHERS_MAX = 32;

/** A condition of the seat, or the loader's fixed answers. Unfilled while null. */
const AiRef = z.union([ConditionRef, z.enum(['always', 'never'])]).nullable();
const AiArea = AreaId.nullable();
const AiPoint = PointId.nullable();
const AiRoute = RouteId.nullable();
const label = Label.optional();
/** A flag: written only as `true`, and absent for false. */
const flag = z.literal(true).optional();
/** A time of the plan in seconds of game time. */
const PlanSeconds = z.number().int().min(0).max(MAX_SCHEDULE_SECONDS);
/** A condition of the seat; `sticky` keeps it held once it held. */
const identified = { id: ConditionId, label };

/** One `AI_SetCondition_*` line. A kind named like a rule kind names its fields alike; MAP-FORMAT.md
 *  "Computer seats" says where it reads differently. */
export const AiCondition = z.discriminatedUnion('kind', [
  z.strictObject({ ...identified, kind: z.literal('always') }),
  z.strictObject({ ...identified, kind: z.literal('timeSinceStart'), seconds: PlanSeconds }),
  /** Holds from a time drawn once, uniformly from `minSeconds` to `maxSeconds` after map start, both
   *  included; always sticky. */
  z
    .strictObject({
      ...identified,
      kind: z.literal('randomTimeSinceStart'),
      minSeconds: PlanSeconds,
      maxSeconds: PlanSeconds,
    })
    .refine((line) => line.minSeconds <= line.maxSeconds, {
      message: RANDOM_TIME_REFUSAL,
      path: ['minSeconds'],
    }),
  z
    .strictObject({
      ...identified,
      kind: z.literal('combined'),
      sticky: flag,
      require: z.enum(AI_REQUIRES),
      conditions: z.array(AiRef).min(1).max(MAP_AI_COMBINED_CONDITIONS),
    })
    .refine(
      (line) =>
        (line.require !== 'not' || line.conditions.length === NOT_CONDITIONS) &&
        (line.require !== 'either' || line.conditions.length === EITHER_CONDITIONS),
      { message: '`not` combines one condition and `either` two', path: ['conditions'] },
    ),
  z.strictObject({
    ...identified,
    kind: z.literal('delayedChange'),
    sticky: flag,
    /** The condition whose change it waits for. Unfilled while null. */
    of: ConditionRef.nullable(),
    /** Counts from `of` turning off; absent, from its turning on. */
    onDeactivation: flag,
    delaySeconds: PlanSeconds,
  }),
  z.strictObject({
    ...identified,
    kind: z.literal('stanceIs'),
    sticky: flag,
    from: Seat,
    to: Seat,
    stance: Stance,
  }),
  z.strictObject({
    ...identified,
    kind: z.literal('someoneInArea'),
    sticky: flag,
    area: AiArea,
    seat: seatOr('others'),
    enemiesOnly: flag,
    soldiersOnly: flag,
  }),
  z.strictObject({
    ...identified,
    kind: z.literal('buildingInArea'),
    sticky: flag,
    area: AiArea,
    seat: seatOr('others'),
    enemiesOnly: flag,
    /** A house type; absent, any. */
    houseType: ContentName.optional(),
    finishedOnly: flag,
  }),
  z.strictObject({ ...identified, kind: z.literal('seatMet'), sticky: flag, seer: Seat, seen: Seat }),
  /** Holds once `seat` has no person left, unlike the rule kind `seatDefeated`. */
  z.strictObject({ ...identified, kind: z.literal('seatDiedOut'), seat: Seat }),
  /** Holds while `seat` fields at least `count` soldiers, heroes among them. */
  z.strictObject({
    ...identified,
    kind: z.literal('soldierCount'),
    sticky: flag,
    seat: Seat,
    count: Count.min(1),
  }),
  /** Holds while `signal` is raised for the seat, which it is from the start with `raisedAtStart`; the
   *  signal's id names it. */
  z.strictObject({ kind: z.literal('signalRaised'), label, signal: SignalId, raisedAtStart: flag }),
  z.strictObject({
    ...identified,
    kind: z.literal('timerCycle'),
    delaySeconds: PlanSeconds,
    onSeconds: PlanSeconds,
    offSeconds: PlanSeconds,
  }),
  /** Holds once a unit of `attacker` struck a person of `victim`: the mark never clears, so it is
   *  always sticky. */
  z.strictObject({ ...identified, kind: z.literal('seatAttacked'), victim: Seat, attacker: Seat }),
  z.strictObject({
    ...identified,
    kind: z.literal('goodsAmount'),
    sticky: flag,
    seat: Seat,
    good: ContentName,
    amount: Count,
  }),
  z.strictObject({
    ...identified,
    kind: z.literal('inhabitantCount'),
    sticky: flag,
    seat: Seat,
    count: Count.min(1),
  }),
  /** Holds while `seat`'s tally since map start reaches `count`. */
  z.strictObject({
    ...identified,
    kind: z.literal('casualtyCount'),
    sticky: flag,
    seat: Seat,
    tally: z.enum(CASUALTY_TALLIES),
    count: Count,
  }),
  z.strictObject({
    ...identified,
    kind: z.literal('counterIs'),
    sticky: flag,
    /** Unfilled while null. */
    counter: CounterRef.nullable(),
    comparison: z.enum(COUNTER_COMPARISONS),
    value: Int32,
  }),
  /** Holds while the plan's own soldiers in `area` number at least `atLeastPct` percent of the enemy
   *  soldiers there; with no enemy soldier there it holds. */
  z.strictObject({
    ...identified,
    kind: z.literal('forceInArea'),
    sticky: flag,
    area: AiArea,
    atLeastPct: z.number().int().min(1).max(FORCE_RATIO_MAX_PCT),
  }),
  /** Holds while `seat` owns no building that can be put in defence mode, as the rule kind reads it. */
  z.strictObject({ ...identified, kind: z.literal('seatDefenceless'), sticky: flag, seat: Seat }),
  /** Holds while a person or vehicle of a seat `seat` stands as an enemy to is within `range` hexes of a
   *  building of `seat`, as the rule kind `seatNearBuildings` measures; only fighters with
   *  `soldiersOnly`. */
  z.strictObject({
    ...identified,
    kind: z.literal('enemyNearBuildings'),
    sticky: flag,
    seat: Seat,
    range: Count,
    soldiersOnly: flag,
  }),
]);

/** A task's share beside the other tasks; `inactive` keeps the task from ever running. */
const weighted = { label, inactive: flag, weight: Count.min(1), condition: AiRef };
/** A task that takes no share of soldiers: one acting once or each time its condition turns on, a
 *  build, or the towers' crew. */
const unweighted = { label, inactive: flag, condition: AiRef };
/** The soldiers a task takes: at least `min` or none, at most `max`; absent `max` sets no cap. */
const band = { soldiers: z.strictObject({ min: Count, max: Count.min(1).optional() }) };
/** A band that keeps to or strikes one area. */
const soldiers = { area: AiArea, ...band };

/** One `AI_MainTask_*` line. A kind named like a rule action names its fields alike and acts for the
 *  plan's own seat. */
export const AiTask = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('defend'), ...weighted, ...soldiers }),
  z.strictObject({
    kind: z.literal('attack'),
    ...weighted,
    ...soldiers,
    /** Where a scattered band regroups. */
    rally: AiPoint,
    orders: z.enum(AI_ATTACK_ORDERS),
  }),
  z.strictObject({
    kind: z.literal('spawnPeople'),
    ...unweighted,
    /** Whom the task makes; a figure without a tribe is of the people of the computer's seat. */
    figure: Figure,
    point: AiPoint,
    /** The people group the spawned people join, or `none`. */
    into: z.union([PeopleGroupId, z.literal(NO_GROUP)]),
    count: Count,
    once: flag,
  }),
  /** The seat takes `stance` towards `to`. */
  z.strictObject({ kind: z.literal('setStance'), ...unweighted, to: Seat, stance: Stance }),
  z.strictObject({ kind: z.literal('disband'), label, condition: AiRef }),
  /** Turns `parts` of the seat's computer player on or off each time its condition turns on. */
  z.strictObject({
    kind: z.literal('setParts'),
    ...unweighted,
    parts: boundedSetOf(ComputerSwitch, 1, ComputerSwitch.options.length, switchOrder),
    on: z.boolean(),
  }),
  /** Switches `rule` of the map's script on each time its condition turns on. Unfilled while null. */
  z.strictObject({ kind: z.literal('switchOnRule'), ...unweighted, rule: RuleId.nullable() }),
  /** Keeps `count` (absent {@link BUILD_DEFAULT_COUNT}) buildings of `houseType`'s line standing or going up
   *  inside `area`, ordering a site for each one missing. Unfilled while `area` is null. */
  z.strictObject({
    kind: z.literal('build'),
    ...unweighted,
    houseType: ContentName,
    area: AiArea,
    count: Count.min(1).max(BUILD_COUNT_MAX).optional(),
  }),
  /** Keeps `archers` men (absent, every post) on each of the seat's finished towers, spread over its
   *  fighters' posts, before any band takes them. */
  z.strictObject({
    kind: z.literal('manTowers'),
    ...unweighted,
    archers: Count.min(1).max(TOWER_ARCHERS_MAX).optional(),
  }),
  /** Walks a band through the nodes of `route` in order and round again, standing `pauseSeconds` at
   *  each (absent, none). */
  z.strictObject({
    kind: z.literal('patrol'),
    ...weighted,
    ...band,
    route: AiRoute,
    orders: z.enum(AI_ATTACK_ORDERS),
    pauseSeconds: PlanSeconds.optional(),
  }),
  /** Gathers a band at `rally`, sails it on one of the seat's ships moored empty there (of `vehicleType`;
   *  absent, any that carries people) to the shore at `landAt`, sets it ashore and attacks `area`. */
  z.strictObject({
    kind: z.literal('landing'),
    ...weighted,
    ...soldiers,
    rally: AiPoint,
    vehicleType: ContentName.optional(),
    landAt: AiPoint,
    orders: z.enum(AI_ATTACK_ORDERS),
  }),
  /** Attacks `target`'s building nearest `rally`, then the next, then its people, while the plan's seat
   *  stands as an enemy to `target`. */
  z.strictObject({
    kind: z.literal('attackSeat'),
    ...weighted,
    ...band,
    rally: AiPoint,
    target: Seat,
    orders: z.enum(AI_ATTACK_ORDERS),
  }),
]);

/** The civilian men the plan breeds towards (`target`, absent 80, `FORMAT_AI_UNIT_LIMIT`) and the
 *  people it stops at (`cap`, absent no cap); both read only while the seat's computer founds no
 *  families itself. Left out when it holds neither. */
const Civilians = z
  .strictObject({ target: Count.optional(), cap: Count.min(1).optional() })
  .refine((limits) => limits.target !== undefined || limits.cap !== undefined, 'holds nothing');

/** A seat's `[AIData]` program. */
export const ComputerSeat = z.strictObject({
  seat: Seat,
  /** `AI_Disable`: neither the plan nor the game's computer player runs. */
  disabled: flag,
  /** `HAI_Disable`: the game's computer player is off and the plan's tasks alone run. */
  planOnly: flag,
  /** `HAI_Disable<Part>`: the parts of the game's computer player the map switches off. */
  switchedOff: someSetOf(ComputerSwitch, switchOrder),
  civilians: Civilians.optional(),
  /** Where idle soldiers stand. Unfilled while null; absent posts them at the seat's center, or where
   *  the computer's military part posts them while it runs. */
  idleArea: AiArea.optional(),
  conditions: z.array(AiCondition),
  tasks: z.array(AiTask),
});
export type ComputerSeat = z.infer<typeof ComputerSeat>;
export type AiCondition = z.infer<typeof AiCondition>;
export type AiTask = z.infer<typeof AiTask>;

/** Where a field of a computer seat lies in it. */
type ComputerPath = readonly (string | number)[];

/**
 * What a computer seat's program names. A place, a condition, a counter and a rule may be null, a
 * field the author has not filled. A filled condition is one of the seat's own ({@link conditionRef}) or one of the loader's
 * fixed answers. A signal names one of the script's signals, a group one of its people groups.
 */
export type ComputerReference =
  | {
      readonly path: ComputerPath;
      readonly names: 'place' | 'condition' | 'counter' | 'rule';
      readonly value: string | null;
    }
  | { readonly path: ComputerPath; readonly names: 'group' | 'signal'; readonly value: string };

export function computerReferences(computer: ComputerSeat): ComputerReference[] {
  const references: ComputerReference[] = [];
  const place = (path: ComputerPath, value: string | null) =>
    references.push({ path, names: 'place', value });
  const condition = (path: ComputerPath, value: string | null) =>
    references.push({ path, names: 'condition', value });
  if (computer.idleArea !== undefined) place(['idleArea'], computer.idleArea);
  for (const [index, row] of computer.conditions.entries()) {
    if ('area' in row) place(['conditions', index, 'area'], row.area);
    if (row.kind === 'signalRaised')
      references.push({ path: ['conditions', index, 'signal'], names: 'signal', value: row.signal });
    if (row.kind === 'delayedChange') condition(['conditions', index, 'of'], row.of);
    if (row.kind === 'counterIs')
      references.push({ path: ['conditions', index, 'counter'], names: 'counter', value: row.counter });
    if (row.kind !== 'combined') continue;
    for (const [at, ref] of row.conditions.entries()) condition(['conditions', index, 'conditions', at], ref);
  }
  for (const [index, task] of computer.tasks.entries()) {
    condition(['tasks', index, 'condition'], task.condition);
    if ('area' in task) place(['tasks', index, 'area'], task.area);
    if ('rally' in task) place(['tasks', index, 'rally'], task.rally);
    if (task.kind === 'landing') place(['tasks', index, 'landAt'], task.landAt);
    if (task.kind === 'patrol') place(['tasks', index, 'route'], task.route);
    if (task.kind === 'switchOnRule')
      references.push({ path: ['tasks', index, 'rule'], names: 'rule', value: task.rule });
    if (task.kind !== 'spawnPeople') continue;
    place(['tasks', index, 'point'], task.point);
    if (task.into !== NO_GROUP)
      references.push({ path: ['tasks', index, 'into'], names: 'group', value: task.into });
  }
  return references;
}

/** What the seat's references name `condition` by: its id, or the signal a `signalRaised` condition
 *  waits for. */
export function conditionRef(condition: AiCondition): ConditionRef {
  return condition.kind === 'signalRaised' ? condition.signal : condition.id;
}

/** The slot `condition` holds in its seat, which the game addresses it by: the number of its ref. */
export function conditionSlot(condition: AiCondition): number {
  return idNumber(conditionRef(condition));
}

/** The seats a computer seat's conditions and tasks name, each with its path; the named form
 *  `others` is no seat. */
export function computerSeats(
  computer: ComputerSeat,
): { readonly path: ComputerPath; readonly value: number | string }[] {
  const seats: { path: ComputerPath; value: number | string }[] = [];
  for (const [row, condition] of computer.conditions.entries()) {
    const path = ['conditions', row];
    if (condition.kind === 'stanceIs') {
      seats.push(
        { path: [...path, 'from'], value: condition.from },
        { path: [...path, 'to'], value: condition.to },
      );
    } else if (condition.kind === 'seatMet') {
      seats.push(
        { path: [...path, 'seer'], value: condition.seer },
        { path: [...path, 'seen'], value: condition.seen },
      );
    } else if (condition.kind === 'seatAttacked') {
      seats.push(
        { path: [...path, 'victim'], value: condition.victim },
        { path: [...path, 'attacker'], value: condition.attacker },
      );
    } else if ('seat' in condition) seats.push({ path: [...path, 'seat'], value: condition.seat });
  }
  for (const [row, task] of computer.tasks.entries()) {
    if (task.kind === 'setStance') seats.push({ path: ['tasks', row, 'to'], value: task.to });
    if (task.kind === 'attackSeat') seats.push({ path: ['tasks', row, 'target'], value: task.target });
  }
  return seats;
}
