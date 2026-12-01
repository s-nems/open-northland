import {
  MAP_AI_CONDITION_SLOTS,
  MAP_AI_DEFAULT_UNIT_LIMIT,
  MAP_AI_INACTIVE_PRIORITY,
  MAP_AI_NO_CAP,
  MAP_AI_TICKS_PER_SECOND,
  type MapAiCondition,
  type MapAiSeat,
  type MapAiTask,
  type MapSectionLine,
} from '@open-northland/data';
import {
  AI_ALWAYS_REFERENCE,
  AI_ANY_HOUSE,
  AI_ANY_HOUSE_TYPE,
  AI_ATTACK_STANCES,
  AI_COMBINATORS,
  AI_NEVER_REFERENCE,
  AiCondition,
  AiTask,
  type ComputerSeat,
  ComputerSwitch,
  FORMAT_AI_UNIT_LIMIT,
  MAX_LIST_ENTRIES,
  NAMED_SEAT_PLAYER,
  type RawSection,
  stanceOfCode,
} from '@open-northland/data/map-format';
import {
  type ComputerLine,
  conditionLine,
  defaultPositionLine,
  maxUnitLimitLine,
  seatLines,
  taskLine,
  unitLimitLine,
} from './computer-lines.js';
import { cutTokens, keptLines } from './kept-lines.js';
import type { ScriptNames } from './names.js';
import type { ScriptRegistry } from './registry.js';
import { type ChangeKind, type LiftTally, Unstorable, withinCap } from './report.js';
import { isCount, isSeat } from './values.js';

export interface ComputerContext {
  readonly names: ScriptNames;
  readonly registry: ScriptRegistry;
  readonly tally: LiftTally;
}

/** Notes a change of form a row makes, which counts once the row is typed. */
type Note = (change: ChangeKind) => void;

/** How many slots each combinator reads, where it reads fewer than the line may hold. */
const SLOTS_READ: Readonly<Partial<Record<(typeof AI_COMBINATORS)[number], number>>> = { not: 1, either: 2 };
const AI_SECTION = 'aidata';
/** The weight an inactive task is stored with: the least there is, which the game never reads. */
const INACTIVE_WEIGHT = 1;

/** The player an undecoded `[AIData]` line names, or undefined when it names none. */
function linePlayer(line: MapSectionLine): number | undefined {
  const token = line.values[0]?.trim() ?? '';
  return line.section === AI_SECTION && /^\d+$/.test(token) ? Number.parseInt(token, 10) : undefined;
}

/** The undecoded `[AIData]` lines among `lines` of the seats whose program the document holds. */
export function computerSeatLines(
  lines: readonly MapSectionLine[],
  ai: readonly MapAiSeat[],
): Set<MapSectionLine> {
  const programmed = new Set(ai.map((seat) => seat.player).filter(isSeat));
  return new Set(
    lines.filter((line) => {
      const player = linePlayer(line);
      return player !== undefined && programmed.has(player);
    }),
  );
}

/**
 * The `[AIData]` program of every seat. Points and ranges become places, codes names, the loader's
 * fixed references `always` and `never`. Of two condition lines for one slot the first counts, as in
 * the game; a combinator or reference the game never holds is `never`; a `not` keeps the one slot
 * and an `either` the two the game reads. A condition, task, limit or position the typed form cannot
 * hold goes to its seat's `unparsed` as the line the original reads, since the game runs it; so do
 * `lines`, the seats' undecoded lines. The program of a seat past 15 comes back whole as `kept`, the
 * lines of section `aidata` for the script's `unparsed`.
 */
export function liftComputer(
  context: ComputerContext,
  ai: readonly MapAiSeat[],
  lines: ReadonlySet<MapSectionLine>,
): { readonly computer: ComputerSeat[]; readonly kept: RawSection[] } {
  const { names, registry, tally } = context;
  /** `task` as its line holds it: a created creature as the tribe and trade the game plays it as. */
  const played = (task: MapAiTask): MapAiTask => {
    if (task.kind !== 'createCreatures') return task;
    const unit = names.playedIds(task.tribe, task.job);
    if (unit.tribe !== task.tribe || unit.job !== task.job) tally.changed('legacyUnit');
    return { ...task, ...unit };
  };
  const seats = new Map<number, ComputerSeat>();
  const kept: RawSection[] = [];
  for (const seat of ai) {
    if (seats.has(seat.player)) {
      tally.dropped('repeatedRow');
      continue;
    }
    if (!isSeat(seat.player)) {
      const program = seatLines({ ...seat, tasks: seat.tasks.map(played) });
      kept.push(...program.map((line) => ({ section: AI_SECTION, ...line })));
      tally.unparsed('seatPastSeats', program.length);
      continue;
    }
    const refused: ComputerLine[] = [];
    /** The row `make` gives with the changes it notes, or none with its `line` kept, and no change
     *  counted, when the typed form cannot hold it. */
    const row = <Row>(make: (note: Note) => Row, line: () => ComputerLine): Row[] => {
      const changes: ChangeKind[] = [];
      try {
        const made = registry.attempt(() => make((change) => changes.push(change)));
        for (const change of changes) tally.changed(change);
        return [made];
      } catch (error) {
        if (!(error instanceof Unstorable)) throw error;
        refused.push(line());
        tally.unparsed(error.reason === 'nameUnresolved' ? 'nameWithoutRecord' : 'valueOutOfRange');
        return [];
      }
    };
    /** A limit the seat stores, or none with its `line` kept when it is no count. */
    const count = (limit: number | undefined, line: (limit: number) => ComputerLine) =>
      limit === undefined
        ? []
        : row(
            () => stored(isCount(limit), limit),
            () => line(limit),
          );
    const { player } = seat;
    const slots = new Set<number>();
    const conditions = seat.conditions.flatMap((condition) => {
      if (slots.has(condition.slot)) {
        // The game reads the raised flag of every `OnExternal` line, a repeated slot's too.
        if (condition.kind === 'onExternal') {
          refused.push(conditionLine(player, condition));
          tally.unparsed('externalOfRepeatedSlot');
        } else tally.dropped('repeatedConditionSlot');
        return [];
      }
      slots.add(condition.slot);
      return row(
        (note) => liftCondition(context, note, condition),
        () => conditionLine(player, condition),
      );
    });
    // A task the typed form cannot hold is kept with its place among the tasks, whose order the
    // game reads.
    const tasks: AiTask[] = [];
    for (const task of seat.tasks) {
      tasks.push(
        ...row(
          (note) => liftTask(context, note, task),
          () => ({ ...taskLine(player, played(task)), at: tasks.length }),
        ),
      );
    }
    withinCap(tasks.length, MAX_LIST_ENTRIES, `the tasks of computer seat ${player}`);
    const position = seat.defaultPosition;
    const defaultPosition =
      position === undefined
        ? []
        : row(
            () => registry.area(position.x, position.y, position.range),
            () => defaultPositionLine(player, position),
          );
    // The original breeds towards its default without a limit line; the format's default is left out.
    const limit = seat.unitLimit ?? MAP_AI_DEFAULT_UNIT_LIMIT;
    const [unitLimit] = count(limit === FORMAT_AI_UNIT_LIMIT ? undefined : limit, (stored) =>
      unitLimitLine(player, stored),
    );
    const [maxUnitLimit] = count(
      seat.maxUnitLimit === MAP_AI_NO_CAP ? undefined : seat.maxUnitLimit,
      (limit) => maxUnitLimitLine(player, limit),
    );
    const undecoded = [...lines]
      .filter((line) => linePlayer(line) === player)
      .map(({ key, values }) => ({ key, values: cutTokens(values, tally) }));
    tally.unparsed('undecodedLine', undecoded.length);
    seats.set(player, {
      seat: player,
      allDisabled: seat.allDisabled,
      computerDisabled: seat.computerDisabled,
      // The reader decodes only switches the format holds.
      disabledModules: [...new Set(seat.disabledComputerModules)].filter(
        (part): part is ComputerSwitch => ComputerSwitch.safeParse(part).success,
      ),
      ...(unitLimit === undefined ? {} : { unitLimit }),
      ...(maxUnitLimit === undefined ? {} : { maxUnitLimit }),
      ...(defaultPosition[0] === undefined ? {} : { defaultPosition: defaultPosition[0] }),
      conditions,
      tasks,
      unparsed: keptLines(refused, undecoded, tally, `the kept lines of computer seat ${player}`),
    });
  }
  return { computer: [...seats.values()], kept };
}

/** `value` where `fits`, a value its field stores; throws {@link Unstorable} otherwise. */
function stored<Value>(fits: boolean, value: Value): Value {
  if (!fits) throw new Unstorable('valueOutOfRange');
  return value;
}

/** A reference to a condition: a slot, or one of the loader's fixed answers. */
function reference(note: Note, value: number): number | 'always' | 'never' {
  if (value === AI_ALWAYS_REFERENCE) return 'always';
  if (value === AI_NEVER_REFERENCE) return 'never';
  if (Number.isInteger(value) && value >= 0 && value < MAP_AI_CONDITION_SLOTS) return value;
  note('neverHolds');
  return 'never';
}

/** A script player a range condition counts: a seat, or `any` for player 20. */
function countedPlayer(player: number): number | 'any' {
  return player === NAMED_SEAT_PLAYER ? 'any' : player;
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

function liftCondition(context: ComputerContext, note: Note, condition: MapAiCondition): AiCondition {
  const { names, registry } = context;
  const { slot, kind } = condition;
  switch (kind) {
    case 'onConditions': {
      const mode = AI_COMBINATORS[condition.mode] ?? 'never';
      if (AI_COMBINATORS[condition.mode] === undefined) note('neverHolds');
      const read = SLOTS_READ[mode] ?? condition.slots.length;
      if (condition.slots.length > read) note('surplusConditionSlots');
      const slots = condition.slots.slice(0, read).map((value) => reference(note, value));
      return checked(AiCondition, { slot, kind, sticky: condition.sticky, mode, slots });
    }
    case 'onDiplomacyChange': {
      const { state, ...rest } = condition;
      return checked(AiCondition, { ...rest, stance: stanceOfCode(state) });
    }
    case 'onCreatureInRange':
    case 'onHouseInRange': {
      const { x, y, range, player, ...rest } = condition;
      const house =
        condition.kind !== 'onHouseInRange'
          ? {}
          : {
              houseType:
                condition.houseType === AI_ANY_HOUSE_TYPE
                  ? AI_ANY_HOUSE
                  : recorded(names.houseType.typed(condition.houseType)).slug,
            };
      return checked(AiCondition, {
        ...rest,
        ...house,
        area: registry.area(x, y, range),
        player: countedPlayer(player),
      });
    }
    case 'onNumberOfSoldiers':
      return checked(AiCondition, { ...condition, player: countedPlayer(condition.player) });
    case 'onExternal':
      return checked(AiCondition, { kind, signal: registry.signal(slot), raised: condition.raised });
    case 'onTime':
      return checked(AiCondition, { slot, kind, seconds: seconds(note, condition.ticks) });
    case 'onConditionChangeDelayed': {
      const { delayTicks, ...rest } = condition;
      return checked(AiCondition, { ...rest, delaySeconds: seconds(note, delayTicks) });
    }
    case 'onTimer': {
      const { delayTicks, activeTicks, inactiveTicks } = condition;
      return checked(AiCondition, {
        slot,
        kind,
        delaySeconds: seconds(note, delayTicks),
        activeSeconds: seconds(note, activeTicks),
        inactiveSeconds: seconds(note, inactiveTicks),
      });
    }
    case 'true':
    case 'onPlayerSeen':
    case 'onPlayerDead':
      return checked(AiCondition, condition);
  }
}

/** A task's weight as the document holds it: a priority of 0 is an inactive task. */
function weightOf(priority: number): { readonly weight: number; readonly inactive?: true } {
  return priority === MAP_AI_INACTIVE_PRIORITY
    ? { inactive: true, weight: INACTIVE_WEIGHT }
    : { weight: priority };
}

/** A task's soldier cap as the document holds it: none is the absent field. */
const capOf = (max: number): { readonly max?: number } => (max === MAP_AI_NO_CAP ? {} : { max });

function liftTask(context: ComputerContext, note: Note, task: MapAiTask): AiTask {
  const { names, registry } = context;
  const condition = reference(note, task.condition);
  if (task.kind === 'selfDestroyPlayer') return checked(AiTask, { kind: task.kind, condition });
  const weight = weightOf(task.priority);
  switch (task.kind) {
    case 'defend': {
      const { x, y, range, priority: _, min, max, kind } = task;
      return checked(AiTask, {
        kind,
        ...weight,
        condition,
        area: registry.area(x, y, range),
        min,
        ...capOf(max),
      });
    }
    case 'attack': {
      const { x, y, range, rallyX, rallyY, stance, priority: _, min, max, kind } = task;
      return checked(AiTask, {
        kind,
        ...weight,
        condition,
        area: registry.area(x, y, range),
        min,
        ...capOf(max),
        rally: registry.point(rallyX, rallyY),
        stance: AI_ATTACK_STANCES[stance],
      });
    }
    case 'createCreatures': {
      const { x, y, missionId, tribe, job, priority: _, ...rest } = task;
      const authoredTribe = recorded(names.tribe.typed(tribe));
      const authoredJob = recorded(names.job.resolve({ ref: 'id', id: job }));
      const played = names.unit(authoredTribe, authoredJob);
      if (played.tribe !== authoredTribe.slug || played.job !== authoredJob.slug) note('legacyUnit');
      return checked(AiTask, {
        ...rest,
        ...weight,
        condition,
        ...played,
        point: registry.point(x, y),
        ...(missionId === 0 ? {} : { group: registry.group('people', missionId) }),
      });
    }
    case 'changeDiplomacy': {
      const { state, priority: _, ...rest } = task;
      return checked(AiTask, { ...rest, ...weight, condition, stance: stanceOfCode(state) });
    }
  }
}
