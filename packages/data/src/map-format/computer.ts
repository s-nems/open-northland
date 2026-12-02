import { z } from 'zod';
import { MAX_SCHEDULE_SECONDS } from '../map-modules/limits.js';
import { Seat } from '../schema/maps/ids.js';
import {
  type ComputerModuleId,
  MAP_AI_COMBINED_CONDITIONS,
  MAP_AI_CONDITION_SLOTS,
} from '../schema/maps/script.js';
import { ContentName, Count, Stance } from '../schema/maps/values.js';
import { someSetOf } from './canonical.js';
import { AreaId, GroupId, Label, PointId, SignalId, seatOr } from './ids.js';

/** The loader's two fixed answers a task or a combined condition may name in place of a slot. */
export const AI_ALWAYS_REFERENCE = 100000;
export const AI_NEVER_REFERENCE = 100001;
/** How a `combined` condition counts the conditions it names, by its `OnConditions` code; any other
 *  code never holds. */
export const AI_COMBINATORS = ['never', 'all', 'any', 'not', 'either'] as const;
/** The orders an attack's soldiers are given, by their `MILITARY_MODE_*` code. */
export const AI_ATTACK_ORDERS = ['none', 'attack', 'defend', 'ignore', 'flee'] as const;
/** The house type code of a building condition that takes any building, and the name it is stored by. */
export const AI_ANY_HOUSE_TYPE = 0;
export const AI_ANY_HOUSE = 'any';

/** `not` reads exactly one condition and `either` exactly two. */
const NOT_CONDITIONS = 1;
const EITHER_CONDITIONS = 2;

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

/** A condition's identity within its seat; a signal raises the conditions at its slot. */
export const ConditionSlot = z
  .number()
  .int()
  .min(0)
  .max(MAP_AI_CONDITION_SLOTS - 1);

/** A condition slot, or the loader's fixed answers. Unfilled while null. */
const AiRef = z.union([ConditionSlot, z.enum(['always', 'never'])]).nullable();
const AiArea = AreaId.nullable();
const AiPoint = PointId.nullable();
const label = Label.optional();
/** A flag: written only as `true`, and absent for false. */
const flag = z.literal(true).optional();
/** A time of the plan in seconds of game time. */
const PlanSeconds = z.number().int().min(0).max(MAX_SCHEDULE_SECONDS);
/** A condition held by slot; `sticky` keeps it held once it held. */
const slotted = { slot: ConditionSlot, label };

/** One `AI_SetCondition_*` line. A kind a rule line shares means the same and names its fields alike. */
export const AiCondition = z.discriminatedUnion('kind', [
  z.strictObject({ ...slotted, kind: z.literal('always') }),
  z.strictObject({ ...slotted, kind: z.literal('timeSinceStart'), seconds: PlanSeconds }),
  z
    .strictObject({
      ...slotted,
      kind: z.literal('combined'),
      sticky: flag,
      require: z.enum(['all', 'any', 'not', 'either', 'never']),
      conditions: z.array(AiRef).min(1).max(MAP_AI_COMBINED_CONDITIONS),
    })
    .refine(
      (line) =>
        (line.require !== 'not' || line.conditions.length === NOT_CONDITIONS) &&
        (line.require !== 'either' || line.conditions.length === EITHER_CONDITIONS),
      { message: '`not` combines one condition and `either` two', path: ['conditions'] },
    ),
  z.strictObject({
    ...slotted,
    kind: z.literal('delayedChange'),
    sticky: flag,
    /** The condition whose change it waits for. */
    of: ConditionSlot,
    /** Counts from `of` turning off; absent, from its turning on. */
    onDeactivation: flag,
    delaySeconds: PlanSeconds,
  }),
  z.strictObject({
    ...slotted,
    kind: z.literal('stanceIs'),
    sticky: flag,
    from: Seat,
    to: Seat,
    stance: Stance,
  }),
  z.strictObject({
    ...slotted,
    kind: z.literal('someoneInArea'),
    sticky: flag,
    area: AiArea,
    seat: seatOr('any'),
    enemiesOnly: flag,
    soldiersOnly: flag,
  }),
  z.strictObject({
    ...slotted,
    kind: z.literal('buildingInArea'),
    sticky: flag,
    area: AiArea,
    seat: seatOr('any'),
    enemiesOnly: flag,
    /** A house type, or `any`. */
    houseType: ContentName,
    finishedOnly: flag,
  }),
  z.strictObject({ ...slotted, kind: z.literal('seatMet'), sticky: flag, seer: Seat, seen: Seat }),
  z.strictObject({ ...slotted, kind: z.literal('seatDefeated'), seat: Seat }),
  z.strictObject({
    ...slotted,
    kind: z.literal('soldierCount'),
    sticky: flag,
    seat: seatOr('any'),
    count: Count,
  }),
  /** Holds while `signal` is raised for the seat, which it starts as with `raised`; its slot is the
   *  signal's. */
  z.strictObject({ kind: z.literal('signalRaised'), label, signal: SignalId, raised: flag }),
  z.strictObject({
    ...slotted,
    kind: z.literal('timerCycle'),
    delaySeconds: PlanSeconds,
    activeSeconds: PlanSeconds,
    inactiveSeconds: PlanSeconds,
  }),
]);

/** A task's share beside the other tasks; `inactive` keeps the task from ever running. */
const weighted = { label, inactive: flag, weight: Count.min(1), condition: AiRef };
/** The soldiers a task takes: at least `min` or none, at most `max`; absent `max` sets no cap. */
const soldiers = { area: AiArea, soldiers: z.strictObject({ min: Count, max: Count.min(1).optional() }) };

/** One `AI_MainTask_*` line. A kind a rule line shares means the same and names its fields alike. */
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
    ...weighted,
    tribe: ContentName,
    job: ContentName,
    point: AiPoint,
    group: GroupId.optional(),
    count: Count,
    once: flag,
  }),
  /** The seat takes `stance` towards `to`. */
  z.strictObject({ kind: z.literal('setStance'), ...weighted, to: Seat, stance: Stance }),
  z.strictObject({ kind: z.literal('disband'), label, condition: AiRef }),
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
  switchedOff: someSetOf(ComputerSwitch, (part) => ComputerSwitch.options.indexOf(part)),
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
 * What a computer seat's program names. A place and a condition may be null, a field the author has
 * not filled; a filled condition is a slot number the game addresses directly, so it resolves to
 * nothing. A signal names one of the script's signals. The kind of group spawned people join is
 * not fixed, so a group only has to exist.
 */
export type ComputerReference =
  | { readonly path: ComputerPath; readonly names: 'place'; readonly value: string | null }
  | { readonly path: ComputerPath; readonly names: 'condition'; readonly value: number | string | null }
  | { readonly path: ComputerPath; readonly names: 'group' | 'signal'; readonly value: string };

export function computerReferences(computer: ComputerSeat): ComputerReference[] {
  const references: ComputerReference[] = [];
  const place = (path: ComputerPath, value: string | null) =>
    references.push({ path, names: 'place', value });
  const condition = (path: ComputerPath, value: number | string | null) =>
    references.push({ path, names: 'condition', value });
  if (computer.idleArea !== undefined) place(['idleArea'], computer.idleArea);
  for (const [index, row] of computer.conditions.entries()) {
    if ('area' in row) place(['conditions', index, 'area'], row.area);
    if (row.kind === 'signalRaised')
      references.push({ path: ['conditions', index, 'signal'], names: 'signal', value: row.signal });
    if (row.kind !== 'combined') continue;
    for (const [at, slot] of row.conditions.entries())
      condition(['conditions', index, 'conditions', at], slot);
  }
  for (const [index, task] of computer.tasks.entries()) {
    condition(['tasks', index, 'condition'], task.condition);
    if ('area' in task) place(['tasks', index, 'area'], task.area);
    if ('rally' in task) place(['tasks', index, 'rally'], task.rally);
    if (task.kind !== 'spawnPeople') continue;
    place(['tasks', index, 'point'], task.point);
    if (task.group !== undefined) {
      references.push({ path: ['tasks', index, 'group'], names: 'group', value: task.group });
    }
  }
  return references;
}

/** The slot of each of a script's signals, by id. */
export type SignalSlots = ReadonlyMap<string, number>;

export function signalSlots(signals: readonly { readonly id: string; readonly slot: number }[]): SignalSlots {
  return new Map(signals.map((signal) => [signal.id, signal.slot]));
}

/** The slot `condition` holds in its seat: its own, or a `signalRaised` condition's signal's;
 *  undefined for a signal `signals` lacks. */
export function conditionSlot(condition: AiCondition, signals: SignalSlots): number | undefined {
  return condition.kind === 'signalRaised' ? signals.get(condition.signal) : condition.slot;
}

/** The seats a computer seat's conditions and tasks name, each with its path; a named form such as
 *  `any` is no seat. */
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
    } else if ('seat' in condition) seats.push({ path: [...path, 'seat'], value: condition.seat });
  }
  for (const [row, task] of computer.tasks.entries()) {
    if (task.kind === 'setStance') seats.push({ path: ['tasks', row, 'to'], value: task.to });
  }
  return seats;
}
