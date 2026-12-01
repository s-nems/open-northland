import { z } from 'zod';
import {
  type ComputerModuleId,
  MAP_AI_COMBINED_CONDITIONS,
  MAP_AI_CONDITION_SLOTS,
} from '../schema/maps/script.js';
import { setOf } from './canonical.js';
import { AreaId, GroupId, Label, PointId, Seat, SignalId, seatOr } from './ids.js';
import { PlacedLine } from './lines.js';
import { ContentName, Count, Stance } from './values.js';

/** The loader's two fixed answers a task or a combined condition may name in place of a slot. */
export const AI_ALWAYS_REFERENCE = 100000;
export const AI_NEVER_REFERENCE = 100001;
/** The combinator of an `OnConditions` line, by its code; any other code never holds. */
export const AI_COMBINATORS = ['never', 'all', 'any', 'not', 'either'] as const;
/** The stance an attack's soldiers are given, by its `MILITARY_MODE_*` code. */
export const AI_ATTACK_STANCES = ['none', 'attack', 'defend', 'ignore', 'flee'] as const;
/** The house type code of a house condition that takes any house, and the name it is stored by. */
export const AI_ANY_HOUSE_TYPE = 0;
export const AI_ANY_HOUSE = 'any';

/** `not` reads exactly one slot and `either` exactly two. */
const NOT_SLOTS = 1;
const EITHER_SLOTS = 2;
/** The longest time a plan may name, in seconds: a hundred hours of play. */
export const MAX_PLAN_SECONDS = 360_000;

/** The parts of a seat's computer player a plan may switch off, each the promise MAP-FORMAT.md
 *  "Computer seats" states for it. */
export const COMPUTER_SWITCHES = [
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
/** A time of the plan in seconds of game time. */
const PlanSeconds = z.number().int().min(0).max(MAX_PLAN_SECONDS);

/** One `AI_SetCondition_*` line. */
export const AiCondition = z.discriminatedUnion('kind', [
  z.strictObject({ slot: ConditionSlot, kind: z.literal('true'), label }),
  z.strictObject({ slot: ConditionSlot, kind: z.literal('onTime'), label, seconds: PlanSeconds }),
  z
    .strictObject({
      slot: ConditionSlot,
      kind: z.literal('onConditions'),
      label,
      sticky: z.boolean(),
      mode: z.enum(['all', 'any', 'not', 'either', 'never']),
      slots: z.array(AiRef).min(1).max(MAP_AI_COMBINED_CONDITIONS),
    })
    .refine(
      (line) =>
        (line.mode !== 'not' || line.slots.length === NOT_SLOTS) &&
        (line.mode !== 'either' || line.slots.length === EITHER_SLOTS),
      { message: '`not` combines one slot and `either` two', path: ['slots'] },
    ),
  z.strictObject({
    slot: ConditionSlot,
    kind: z.literal('onConditionChangeDelayed'),
    label,
    sticky: z.boolean(),
    source: ConditionSlot,
    onActivation: z.boolean(),
    delaySeconds: PlanSeconds,
  }),
  z.strictObject({
    slot: ConditionSlot,
    kind: z.literal('onDiplomacyChange'),
    label,
    sticky: z.boolean(),
    from: Seat,
    to: Seat,
    stance: Stance,
  }),
  z.strictObject({
    slot: ConditionSlot,
    kind: z.literal('onCreatureInRange'),
    label,
    sticky: z.boolean(),
    area: AiArea,
    player: seatOr('any'),
    enemiesOnly: z.boolean(),
    soldiersOnly: z.boolean(),
  }),
  z.strictObject({
    slot: ConditionSlot,
    kind: z.literal('onHouseInRange'),
    label,
    sticky: z.boolean(),
    area: AiArea,
    player: seatOr('any'),
    enemiesOnly: z.boolean(),
    /** A house type, or `any`. */
    houseType: ContentName,
    finishedOnly: z.boolean(),
  }),
  z.strictObject({
    slot: ConditionSlot,
    kind: z.literal('onPlayerSeen'),
    label,
    sticky: z.boolean(),
    seer: Seat,
    seen: Seat,
  }),
  z.strictObject({ slot: ConditionSlot, kind: z.literal('onPlayerDead'), label, player: Seat }),
  z.strictObject({
    slot: ConditionSlot,
    kind: z.literal('onNumberOfSoldiers'),
    label,
    sticky: z.boolean(),
    count: Count,
    player: seatOr('any'),
  }),
  /** Holds while `signal` is raised for the seat; its slot is the signal's. */
  z.strictObject({ kind: z.literal('onExternal'), label, signal: SignalId, raised: z.boolean() }),
  z.strictObject({
    slot: ConditionSlot,
    kind: z.literal('onTimer'),
    label,
    delaySeconds: PlanSeconds,
    activeSeconds: PlanSeconds,
    inactiveSeconds: PlanSeconds,
  }),
]);

/** A task's share beside the other tasks; `inactive` keeps the task from ever running. */
const task = { inactive: z.literal(true).optional(), weight: Count.min(1), condition: AiRef };
/** The soldiers a task takes: at least `min` or none, at most `max`; absent `max` sets no cap. */
const soldiers = { area: AiArea, min: Count, max: Count.min(1).optional() };

/** One `AI_MainTask_*` line. */
export const AiTask = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('defend'), ...task, ...soldiers }),
  z.strictObject({
    kind: z.literal('attack'),
    ...task,
    ...soldiers,
    /** Where a scattered band regroups. */
    rally: AiPoint,
    stance: z.enum(AI_ATTACK_STANCES),
  }),
  z.strictObject({
    kind: z.literal('createCreatures'),
    ...task,
    tribe: ContentName,
    job: ContentName,
    point: AiPoint,
    group: GroupId.optional(),
    count: Count,
    once: z.boolean(),
  }),
  z.strictObject({ kind: z.literal('changeDiplomacy'), ...task, player: Seat, stance: Stance }),
  z.strictObject({ kind: z.literal('selfDestroyPlayer'), condition: task.condition }),
]);

/** A seat's `[AIData]` program. */
export const ComputerSeat = z.strictObject({
  seat: Seat,
  /** `AI_Disable`. */
  allDisabled: z.boolean(),
  /** `HAI_Disable`. */
  computerDisabled: z.boolean(),
  disabledModules: setOf(ComputerSwitch, (part) => ComputerSwitch.options.indexOf(part)),
  /** The civilian men the plan breeds towards, and the people it stops at (absent: no cap), both
   *  read only while the seat's computer does not found families itself. */
  unitLimit: Count.optional(),
  maxUnitLimit: Count.min(1).optional(),
  /** Unfilled while null; absent posts idle soldiers at the seat's centre, or where the computer's
   *  military module posts them while it runs. */
  defaultPosition: AiArea.optional(),
  conditions: z.array(AiCondition),
  tasks: z.array(AiTask),
  /** AI lines the typed form cannot hold, kept instead of dropped; a task's stands at its place among
   *  the tasks. */
  unparsed: z.array(PlacedLine),
});
export type ComputerSeat = z.infer<typeof ComputerSeat>;
export type AiCondition = z.infer<typeof AiCondition>;
export type AiTask = z.infer<typeof AiTask>;

/** Where a field of a computer seat lies in it. */
type ComputerPath = readonly (string | number)[];

/**
 * What a computer seat's program names. A place and a condition may be null, a field the author has
 * not filled; a filled condition is a slot number the game addresses directly, so it resolves to
 * nothing. A signal names one of the script's signals. The kind of group a created creature joins is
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
  if (computer.defaultPosition !== undefined) place(['defaultPosition'], computer.defaultPosition);
  for (const [index, row] of computer.conditions.entries()) {
    if ('area' in row) place(['conditions', index, 'area'], row.area);
    if (row.kind === 'onExternal')
      references.push({ path: ['conditions', index, 'signal'], names: 'signal', value: row.signal });
    if (row.kind !== 'onConditions') continue;
    for (const [at, slot] of row.slots.entries()) condition(['conditions', index, 'slots', at], slot);
  }
  for (const [index, task] of computer.tasks.entries()) {
    condition(['tasks', index, 'condition'], task.condition);
    if ('area' in task) place(['tasks', index, 'area'], task.area);
    if ('rally' in task) place(['tasks', index, 'rally'], task.rally);
    if (task.kind !== 'createCreatures') continue;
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

/** The slot `condition` holds in its seat: its own, or an `onExternal` condition's signal's;
 *  undefined for a signal `signals` lacks. */
export function conditionSlot(condition: AiCondition, signals: SignalSlots): number | undefined {
  return condition.kind === 'onExternal' ? signals.get(condition.signal) : condition.slot;
}

/** The seats a computer seat's conditions and tasks name, each with its path; a named form such as
 *  `any` is no seat. */
export function computerSeats(
  computer: ComputerSeat,
): { readonly path: ComputerPath; readonly value: number | string }[] {
  const seats: { path: ComputerPath; value: number | string }[] = [];
  for (const [row, condition] of computer.conditions.entries()) {
    const path = ['conditions', row];
    if (condition.kind === 'onDiplomacyChange') {
      seats.push(
        { path: [...path, 'from'], value: condition.from },
        { path: [...path, 'to'], value: condition.to },
      );
    } else if (condition.kind === 'onPlayerSeen') {
      seats.push(
        { path: [...path, 'seer'], value: condition.seer },
        { path: [...path, 'seen'], value: condition.seen },
      );
    } else if ('player' in condition) seats.push({ path: [...path, 'player'], value: condition.player });
  }
  for (const [row, task] of computer.tasks.entries()) {
    if (task.kind === 'changeDiplomacy') seats.push({ path: ['tasks', row, 'player'], value: task.player });
  }
  return seats;
}
