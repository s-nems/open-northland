import {
  MAP_AI_DEFAULT_UNIT_LIMIT,
  MAP_AI_INACTIVE_PRIORITY,
  MAP_AI_NO_CAP,
  MAP_AI_TICKS_PER_SECOND,
  type MapAiCondition,
  type MapAiSeat,
  type MapAiTask,
  NAMED_SEAT_PLAYER,
  stanceOfCode,
  UNTAGGED_GROUP_NUMBER,
} from '@open-northland/data';
import {
  AI_ALWAYS_REFERENCE,
  AI_ANY_HOUSE_TYPE,
  AI_ATTACK_ORDERS,
  AI_COMBINATORS,
  AI_NEVER_REFERENCE,
  type AI_REQUIRES,
  AiCondition,
  AiTask,
  type ComputerSeat,
  ComputerSwitch,
  ConditionRef,
  conditionRef,
  conditionSlot,
  FORMAT_AI_UNIT_LIMIT,
  MAX_LIST_ENTRIES,
  type SeatTribe,
} from '@open-northland/map-format';
import type { ScriptNames } from './names.js';
import type { ScriptRegistry } from './registry.js';
import {
  type ChangeKind,
  type LiftTally,
  type LostReason,
  Unstorable,
  type UntypedReason,
  withinCap,
} from './report.js';
import { isCount, isSeat } from './values.js';

export interface ComputerContext {
  readonly names: ScriptNames;
  readonly registry: ScriptRegistry;
  readonly tally: LiftTally;
  /** The tribe each seat of the roster plays. */
  readonly seatTribe: SeatTribe;
}

/** What a row the typed form cannot hold is lost as. */
const LOSS_OF: Readonly<Partial<Record<UntypedReason, LostReason>>> = {
  nameUnresolved: 'nameWithoutRecord',
  figureNotPlayed: 'figureNotPlayed',
};

/** Notes a change of form a row makes, which counts once the row is typed. */
type Note = (change: ChangeKind) => void;
/** What a seat's conditions are named by, by the slot each holds. */
type Held = ReadonlyMap<number, ConditionRef>;

/** How many conditions each combinator reads, where it reads fewer than the line may hold. */
const CONDITIONS_READ: Readonly<Partial<Record<(typeof AI_REQUIRES)[number], number>>> = {
  not: 1,
  either: 2,
};
/** The fewest soldiers a `soldierCount` asks for; asked for fewer, the game holds the condition at
 *  once. */
const MIN_SOLDIERS_COUNTED = 1;
/** The weight an inactive task is stored with: the least there is, which the game never reads. */
const INACTIVE_WEIGHT = 1;

/** `{ [name]: true }` for a flag that is set, and nothing for one that is not. */
const flag = <Name extends string>(name: Name, set: boolean): { readonly [K in Name]?: true } =>
  (set ? { [name]: true } : {}) as { readonly [K in Name]?: true };

/**
 * The `[AIData]` program of every seat. Points and ranges become places, codes names, slots the ids
 * of the conditions that hold them, the loader's fixed references `always` and `never`. Of two
 * condition lines for one slot the first counts, as in the game; a combinator, or a reference to a slot
 * no condition holds, is `never`, and a combinator the game never holds a condition that never does; a soldier count asking for none is `always`, and one of no seat a
 * condition that never holds; a `not` keeps the one condition and an `either` the two the game
 * reads. A condition, task, limit or position the typed form cannot hold, a delay counting from no
 * condition, and the whole program of a seat past 19, is left out and counted as lost.
 */
export function liftComputer(context: ComputerContext, ai: readonly MapAiSeat[]): ComputerSeat[] {
  const { registry, tally } = context;
  const seats = new Map<number, ComputerSeat>();
  for (const seat of ai) {
    if (seats.has(seat.player)) {
      tally.dropped('repeatedRow');
      continue;
    }
    if (!isSeat(seat.player)) {
      tally.lost('seatPastSeats');
      continue;
    }
    /** The row `make` gives with the changes it notes, or none, and no change counted, when the typed
     *  form cannot hold it. */
    const row = <Row>(make: (note: Note) => Row): Row[] => {
      const changes: ChangeKind[] = [];
      try {
        const made = registry.attempt(() => make((change) => changes.push(change)));
        for (const change of changes) tally.changed(change);
        return [made];
      } catch (error) {
        if (!(error instanceof Unstorable)) throw error;
        tally.lost(LOSS_OF[error.reason] ?? 'valueOutOfRange');
        return [];
      }
    };
    /** A limit the seat stores, or none when it is no count. */
    const count = (limit: number | undefined) =>
      limit === undefined ? [] : row(() => stored(isCount(limit), limit));
    const slots = new Set<number>();
    const sources = seat.conditions.filter((condition) => {
      if (slots.has(condition.slot)) {
        // The game reads the raised flag of every `OnExternal` line, a repeated slot's too.
        if (condition.kind === 'onExternal') tally.lost('externalOfRepeatedSlot');
        else tally.dropped('repeatedConditionSlot');
        return false;
      }
      slots.add(condition.slot);
      return true;
    });
    const sourceRefs = heldRefs(sources);
    const conditions = withoutDangling(
      sources.flatMap((condition) => row((note) => liftCondition(context, note, condition, sourceRefs))),
      tally,
    );
    const held: Held = new Map(
      conditions.map((condition) => [conditionSlot(condition), conditionRef(condition)]),
    );
    const ownTribe = context.seatTribe(seat.player);
    const tasks = seat.tasks.flatMap((task) => row((note) => liftTask(context, note, task, held, ownTribe)));
    withinCap(tasks.length, MAX_LIST_ENTRIES, `the tasks of computer seat ${seat.player}`);
    const position = seat.defaultPosition;
    const [idleArea] =
      position === undefined ? [] : row(() => registry.area(position.x, position.y, position.range));
    // The original breeds towards its default without a limit line; the format's default is left out.
    const limit = seat.unitLimit ?? MAP_AI_DEFAULT_UNIT_LIMIT;
    const [target] = count(limit === FORMAT_AI_UNIT_LIMIT ? undefined : limit);
    const [cap] = count(seat.maxUnitLimit === MAP_AI_NO_CAP ? undefined : seat.maxUnitLimit);
    // The reader decodes only switches the format holds.
    const switchedOff = [...new Set(seat.disabledComputerModules)].filter(
      (part): part is ComputerSwitch => ComputerSwitch.safeParse(part).success,
    );
    seats.set(seat.player, {
      seat: seat.player,
      ...flag('disabled', seat.allDisabled),
      ...flag('planOnly', seat.computerDisabled),
      ...(switchedOff.length === 0 ? {} : { switchedOff }),
      ...(target === undefined && cap === undefined
        ? {}
        : {
            civilians: {
              ...(target === undefined ? {} : { target }),
              ...(cap === undefined ? {} : { cap }),
            },
          }),
      ...(idleArea === undefined ? {} : { idleArea }),
      conditions,
      tasks,
    });
  }
  return [...seats.values()];
}

/** `value` where `fits`, a value its field stores; throws {@link Unstorable} otherwise. */
function stored<Value>(fits: boolean, value: Value): Value {
  if (!fits) throw new Unstorable('valueOutOfRange');
  return value;
}

/** What each condition of `sources` is named by, by its slot: its id, or the signal it waits for. A
 *  slot past the format's names none. */
function heldRefs(sources: readonly MapAiCondition[]): Held {
  const held = new Map<number, ConditionRef>();
  for (const { kind, slot } of sources) {
    const parsed = ConditionRef.safeParse(`${kind === 'onExternal' ? 'sg' : 'c'}${slot}`);
    if (parsed.success) held.set(slot, parsed.data);
  }
  return held;
}

/** A reference to a condition: the one `held` names at the slot, or one of the loader's fixed answers;
 *  a slot no condition holds reads false, as `never` does. */
function reference(note: Note, value: number, held: Held): ConditionRef | 'always' | 'never' {
  if (value === AI_ALWAYS_REFERENCE) return 'always';
  if (value === AI_NEVER_REFERENCE) return 'never';
  const ref = held.get(value);
  if (ref !== undefined) return ref;
  note('neverHolds');
  return 'never';
}

/** The condition a delay counts from; throws {@link Unstorable} for a slot no condition holds. */
function delaySource(slot: number, held: Held): ConditionRef {
  const ref = held.get(slot);
  if (ref === undefined) throw new Unstorable('valueOutOfRange');
  return ref;
}

/**
 * `conditions` naming only conditions among them: a delay that counts from one left out is lost
 * itself, and a combined condition reads one as `never`, noted. References are lifted against every
 * condition line, before it is known which of them the typed form holds.
 */
function withoutDangling(conditions: readonly AiCondition[], tally: LiftTally): AiCondition[] {
  let kept = [...conditions];
  for (;;) {
    const refs = new Set<string>(kept.map(conditionRef));
    const counted = kept.filter((row) => row.kind !== 'delayedChange' || row.of === null || refs.has(row.of));
    if (counted.length === kept.length) break;
    tally.lost('valueOutOfRange', kept.length - counted.length);
    kept = counted;
  }
  const refs = new Set<string>(kept.map(conditionRef));
  const named = (ref: ConditionRef | 'always' | 'never' | null): boolean =>
    ref === null || ref === 'always' || ref === 'never' || refs.has(ref);
  return kept.map((row) => {
    if (row.kind !== 'combined' || row.conditions.every(named)) return row;
    tally.changed('neverHolds');
    return { ...row, conditions: row.conditions.map((ref) => (named(ref) ? ref : 'never')) };
  });
}

/** A script player a range condition counts: a seat, or `others` for player 20. */
function countedSeat(player: number): number | 'others' {
  return player === NAMED_SEAT_PLAYER ? 'others' : player;
}

/** A condition the game never holds, under `id`, so what names it still does. */
function neverHolding(note: Note, id: string): AiCondition {
  note('neverHolds');
  return checked(AiCondition, { id, kind: 'combined', require: 'any', conditions: ['never'] });
}

function checked<Row>(
  schema: { safeParse(row: unknown): { success: boolean; data?: Row } },
  row: unknown,
): Row {
  const parsed = schema.safeParse(row);
  if (!parsed.success || parsed.data === undefined) throw new Unstorable('valueOutOfRange');
  return parsed.data;
}

/** `record`, or {@link Unstorable} for a type id no slug of the content stands for. */
function recorded<Record>(record: Record | undefined): Record {
  if (record === undefined) throw new Unstorable('nameUnresolved');
  return record;
}

/** Ticks of the game as whole seconds; a time between two seconds takes the nearer one. */
function seconds(note: Note, ticks: number): number {
  if (ticks % MAP_AI_TICKS_PER_SECOND !== 0) note('roundedTime');
  return Math.round(ticks / MAP_AI_TICKS_PER_SECOND);
}

function liftCondition(
  context: ComputerContext,
  note: Note,
  condition: MapAiCondition,
  held: Held,
): AiCondition {
  const { names, registry } = context;
  const id = `c${condition.slot}`;
  const sticky = flag('sticky', 'sticky' in condition && condition.sticky);
  switch (condition.kind) {
    case 'true':
      return checked(AiCondition, { id, kind: 'always' });
    case 'onTime':
      return checked(AiCondition, { id, kind: 'timeSinceStart', seconds: seconds(note, condition.ticks) });
    case 'onConditions': {
      const require = AI_COMBINATORS[condition.mode];
      if (require === undefined || require === 'never') return neverHolding(note, id);
      const read = CONDITIONS_READ[require] ?? condition.slots.length;
      if (condition.slots.length > read) note('surplusConditionSlots');
      const conditions = condition.slots.slice(0, read).map((value) => reference(note, value, held));
      return checked(AiCondition, { id, kind: 'combined', ...sticky, require, conditions });
    }
    case 'onConditionChangeDelayed':
      return checked(AiCondition, {
        id,
        kind: 'delayedChange',
        ...sticky,
        of: delaySource(condition.source, held),
        ...flag('onDeactivation', !condition.onActivation),
        delaySeconds: seconds(note, condition.delayTicks),
      });
    case 'onDiplomacyChange': {
      const { from, to, state } = condition;
      return checked(AiCondition, {
        id,
        kind: 'stanceIs',
        ...sticky,
        from,
        to,
        stance: stanceOfCode(state),
      });
    }
    case 'onCreatureInRange':
      return checked(AiCondition, {
        id,
        kind: 'someoneInArea',
        ...sticky,
        area: registry.area(condition.x, condition.y, condition.range),
        seat: countedSeat(condition.player),
        ...flag('enemiesOnly', condition.enemiesOnly),
        ...flag('soldiersOnly', condition.soldiersOnly),
      });
    case 'onHouseInRange':
      return checked(AiCondition, {
        id,
        kind: 'buildingInArea',
        ...sticky,
        area: registry.area(condition.x, condition.y, condition.range),
        seat: countedSeat(condition.player),
        ...flag('enemiesOnly', condition.enemiesOnly),
        ...(condition.houseType === AI_ANY_HOUSE_TYPE
          ? {}
          : { houseType: recorded(names.houseType.typed(condition.houseType)).slug }),
        ...flag('finishedOnly', condition.finishedOnly),
      });
    case 'onPlayerSeen':
      return checked(AiCondition, {
        id,
        kind: 'seatMet',
        ...sticky,
        seer: condition.seer,
        seen: condition.seen,
      });
    case 'onPlayerDead':
      return checked(AiCondition, { id, kind: 'seatDiedOut', seat: condition.player });
    case 'onNumberOfSoldiers':
      if (condition.count < MIN_SOLDIERS_COUNTED) {
        note('heldAtOnce');
        return checked(AiCondition, { id, kind: 'always' });
      }
      // Player 20, or any other that is no seat, fields no one.
      if (!isSeat(condition.player)) return neverHolding(note, id);
      return checked(AiCondition, {
        id,
        kind: 'soldierCount',
        ...sticky,
        seat: condition.player,
        count: condition.count,
      });
    case 'onExternal':
      return checked(AiCondition, {
        kind: 'signalRaised',
        signal: registry.signal(condition.slot),
        ...flag('raisedAtStart', condition.raised),
      });
    case 'onTimer':
      return checked(AiCondition, {
        id,
        kind: 'timerCycle',
        delaySeconds: seconds(note, condition.delayTicks),
        onSeconds: seconds(note, condition.activeTicks),
        offSeconds: seconds(note, condition.inactiveTicks),
      });
    case 'onPlayerAttacked':
    case 'onGoods':
    case 'onPopulation':
    case 'onCasualties':
    case 'onCounter':
    case 'onForceInRange':
    case 'onRandomTime':
    case 'onDefenceless':
    case 'onEnemyNearBuildings':
      // Conditions of the format's own: no `AI_SetCondition_*` line of an original decodes to one.
      throw new Unstorable('unknownOpcode');
  }
}

/** A task's weight as the document holds it: a priority of 0 is an inactive task. */
function weightOf(priority: number): { readonly weight: number; readonly inactive?: true } {
  return priority === MAP_AI_INACTIVE_PRIORITY
    ? { inactive: true, weight: INACTIVE_WEIGHT }
    : { weight: priority };
}

/** A task's soldiers as the document holds them: no cap is the absent `max`. */
const soldiersOf = (min: number, max: number) => ({ min, ...(max === MAP_AI_NO_CAP ? {} : { max }) });

function liftTask(
  context: ComputerContext,
  note: Note,
  task: MapAiTask,
  held: Held,
  ownTribe: string | undefined,
): AiTask {
  const { names, registry } = context;
  const condition = reference(note, task.condition, held);
  if (task.kind === 'selfDestroyPlayer') return checked(AiTask, { kind: 'disband', condition });
  const weight = weightOf(task.priority);
  switch (task.kind) {
    case 'defend':
      return checked(AiTask, {
        kind: 'defend',
        ...weight,
        condition,
        area: registry.area(task.x, task.y, task.range),
        soldiers: soldiersOf(task.min, task.max),
      });
    case 'attack':
      return checked(AiTask, {
        kind: 'attack',
        ...weight,
        condition,
        area: registry.area(task.x, task.y, task.range),
        soldiers: soldiersOf(task.min, task.max),
        rally: registry.point(task.rallyX, task.rallyY),
        orders: AI_ATTACK_ORDERS[task.stance],
      });
    case 'createCreatures': {
      // An original's task names a job: a monster is named by the job its species is played as.
      if (task.job === undefined) throw new Unstorable('figureNotPlayed');
      const authoredTribe = recorded(names.tribe.typed(task.tribe));
      const authoredJob = recorded(names.job.resolve({ ref: 'id', id: task.job }));
      const played = names.unit(authoredTribe, authoredJob);
      const figure = names.people.named(played, ownTribe);
      if ('miss' in figure) throw new Unstorable('figureNotPlayed');
      if (played.tribe !== authoredTribe.slug || played.job !== authoredJob.slug) note('legacyUnit');
      return checked(AiTask, {
        kind: 'spawnPeople',
        ...flag('inactive', task.priority === MAP_AI_INACTIVE_PRIORITY),
        condition,
        figure,
        point: registry.point(task.x, task.y),
        into: task.missionId === UNTAGGED_GROUP_NUMBER ? 'none' : registry.group('people', task.missionId),
        count: task.count,
        ...flag('once', task.once),
      });
    }
    case 'changeDiplomacy':
      return checked(AiTask, {
        kind: 'setStance',
        ...flag('inactive', task.priority === MAP_AI_INACTIVE_PRIORITY),
        condition,
        to: task.player,
        stance: stanceOfCode(task.state),
      });
    case 'setComputerModules':
    case 'activateMission':
    case 'attackPlayer':
    case 'patrol':
    case 'buildHouse':
    case 'landing':
    case 'manTowers':
      // Tasks of the format's own: no `AI_MainTask_*` line of an original decodes to one.
      throw new Unstorable('unknownOpcode');
  }
}
