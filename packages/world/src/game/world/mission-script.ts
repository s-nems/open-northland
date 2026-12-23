import {
  type ContentJoins,
  contentJoins,
  type LiveParams,
  type LoweredMapScript,
  type LoweredRule,
  type MissionButton,
  type MissionGoal,
  type MissionLookRef,
  type MissionNameRef,
  type MissionQuestion,
  type MissionResult,
} from '@open-northland/data';
import { diag } from '@open-northland/platform/log';
import type { MissionHouseRef, MissionScript, ResolvedOp } from '@open-northland/sim';
import { MISSION_HOUSE_NAME_FIELD, MISSION_LANDSCAPE_NAME_FIELD } from '@open-northland/sim';
import { multiplayerMatchGoals, neverDiesSeats, scriptMatchParticipants } from '../match/participants.js';
import { type AuthoredHouses, type AuthoredWorldRows, authoredHouses } from './authored-houses.js';
import type { MapScriptWorld } from './build.js';

/**
 * The id a name the catalog does not know resolves to. No content typeId is negative, so every
 * lookup an opcode makes with it misses, the way the original's own failed name lookup does.
 */
export const UNRESOLVED_NAME = -1;

/** How many unresolvable names the load warning names before it stops listing them. */
const NAMES_IN_WARNING = 8;

/** The fields of one decoded opcode that carry a content name. */
type NameFieldOf<T> = { [K in keyof T]-?: NonNullable<T[K]> extends MissionNameRef ? K : never }[keyof T];

/** The same over a union of opcodes, one member at a time. */
type NameFieldsOf<U> = U extends object ? NameFieldOf<U> : never;

/** Every name field across the whole opcode table, so a new name kind in `@open-northland/data`
 *  breaks {@link NAME_JOINS} instead of silently resolving to {@link UNRESOLVED_NAME}. */
type MissionNameField = NameFieldsOf<MissionGoal | MissionResult>;

/** Which join each name field resolves through. A tribe name is a civilization, an animal species or
 *  a shapeshift's monster species; the monster species id stays separate from the animal tribe id
 *  through the target's `monster` flag. */
const NAME_JOINS: Record<MissionNameField, (joins: ContentJoins, name: string) => number | undefined> = {
  tribe: (joins, name) => joins.tribe(name) ?? joins.animal(name) ?? joins.monster(name),
  job: (joins, name) => joins.job(name),
  vehicleType: (joins, name) => joins.vehicleType(name),
  good: (joins, name) => joins.good(name),
  weapon: (joins, name) => joins.good(name),
  newWeapon: (joins, name) => joins.good(name),
  hero: (joins, name) => joins.hero(name),
  species: (joins, name) => joins.monster(name),
  houseType: (joins, name) => joins.buildingType(name),
};

/** Every field a content name resolves in, for a caller counting how much of a script resolved. The
 *  house-instance kind (19) is not in {@link NAME_JOINS}: it names a look, not a record by its name. */
export const MISSION_NAME_FIELDS: readonly (
  | MissionNameField
  | typeof MISSION_HOUSE_NAME_FIELD
  | typeof MISSION_LANDSCAPE_NAME_FIELD
)[] = [
  ...(Object.keys(NAME_JOINS) as MissionNameField[]),
  MISSION_HOUSE_NAME_FIELD,
  MISSION_LANDSCAPE_NAME_FIELD,
];

/** What a house the content has no look for loads as: both halves miss, like {@link UNRESOLVED_NAME}. */
const UNRESOLVED_HOUSE: MissionHouseRef = { look: UNRESOLVED_NAME, stage: 0 };

/** What a map's script cost on the way into the simulation, for one summary line in the log. */
export interface MissionScriptJoin {
  readonly script: MissionScript;
  /** The distinct name arguments the content catalog does not know, ascending. */
  readonly unresolvedNames: readonly string[];
}

/**
 * Turn a lowered script's rules into the script the simulation runs: every content name of a goal or
 * result becomes a numeric typeId, so nothing past this point joins against `ir.json`. A name the
 * catalog does not know is never fatal: it loads as an id no lookup matches.
 */
export function resolveMissionScript(
  missions: readonly LoweredRule[],
  rows: AuthoredWorldRows,
  counters: readonly number[] = [],
  buttons: readonly MissionButton[] = [],
  questions: readonly MissionQuestion[] = [],
): MissionScriptJoin {
  const joins = contentJoins(rows);
  const houses = authoredHouses(rows);
  const unresolved = new Set<string>();
  const dropped = (name: string): void => {
    unresolved.add(name);
  };
  const script: MissionScript = {
    missions: missions.map((mission) => {
      const description = mission.descriptionStringId;
      return {
        successfullIf: mission.successfullIf ?? 0,
        active: mission.active ?? false,
        visible: mission.visible ?? false,
        // The corpus writes `-1` for "no goal text".
        ...(description !== undefined && description >= 0 ? { description } : {}),
        ...(mission.descriptionCounter === undefined
          ? {}
          : { descriptionCounter: mission.descriptionCounter }),
        ...(mission.descriptionCountdown === undefined
          ? {}
          : { descriptionCountdown: mission.descriptionCountdown }),
        ...(mission.descriptionPlayer === undefined ? {} : { descriptionPlayer: mission.descriptionPlayer }),
        goals: mission.goals.map((goal) => resolveNames(goal, joins, houses, dropped)),
        results: mission.results.map((result) => resolveNames(result, joins, houses, dropped)),
      };
    }),
    ...(counters.length === 0 ? {} : { counters }),
    ...(buttons.length === 0 ? {} : { buttons }),
    ...(questions.length === 0 ? {} : { questions }),
  };
  return { script, unresolvedNames: [...unresolved].sort() };
}

type DropName = (name: string) => void;

/** The field that holds the sources a line reads its numbers from, whose own names resolve too. */
const LIVE_FIELD: keyof LiveParams = 'live';

/** The walk preserves every value that is not a content name, so the result is the same opcode with
 *  its names replaced by ids - which is what `ResolvedOp` describes. */
function resolveNames<T extends object>(
  op: T,
  joins: ContentJoins,
  houses: AuthoredHouses,
  dropped: DropName,
): ResolvedOp<T> {
  const out: Record<string, unknown> = {};
  // A shapeshift into a monster names its species, not a tribe; several monster tribes share a
  // species name, so the monster species join must win for that target.
  const monsterShift =
    (op as { readonly opcode?: unknown; readonly monster?: unknown }).opcode === 'TurnHumansIntoAnimals' &&
    (op as { readonly monster?: unknown }).monster === true;
  for (const [field, value] of Object.entries(op)) {
    // A house is told from a name reference by its field: its look carries a `ref` key too.
    if (field === LIVE_FIELD)
      out[field] = Object.fromEntries(
        Object.entries(value as object).map(([param, source]) => [
          param,
          resolveNames(source as object, joins, houses, dropped),
        ]),
      );
    else if (field === MISSION_HOUSE_NAME_FIELD) out[field] = resolveHouse(value, houses, dropped);
    else if (isNameRef(value))
      out[field] = resolveRef(monsterShift && field === 'tribe' ? 'species' : field, value, joins, dropped);
    else if (field === MISSION_LANDSCAPE_NAME_FIELD && typeof value === 'string') {
      const typeId = joins.landscape(value);
      if (typeId === undefined) dropped(value);
      out[field] = typeId ?? UNRESOLVED_NAME;
    } else out[field] = value;
  }
  return out as ResolvedOp<T>;
}

/**
 * A scripted house resolves the way a placed building does, by the look a lowered line names, at the
 * stage it names. A house the content has no look for, and the bare name only an original's line spells,
 * stand nothing.
 */
function resolveHouse(value: unknown, houses: AuthoredHouses, dropped: DropName): MissionHouseRef {
  const house = isLookRef(value) ? houses(value) : undefined;
  if (house !== undefined) return { look: house.look, stage: house.stage };
  dropped(isLookRef(value) ? lookName(value) : String(value));
  return UNRESOLVED_HOUSE;
}

function isLookRef(value: unknown): value is MissionLookRef {
  return typeof value === 'object' && value !== null && 'ref' in value && value.ref === 'look';
}

/** A look as the log names one the content lacks. */
function lookName({ set, houseType, variant, stage }: MissionLookRef): string {
  return `${set}/${houseType}${variant === undefined ? '' : `#${variant}`}${stage === undefined ? '' : ` @ ${stage}`}`;
}

function isNameField(field: string): field is MissionNameField {
  return Object.hasOwn(NAME_JOINS, field);
}

function isNameRef(value: unknown): value is MissionNameRef {
  return typeof value === 'object' && value !== null && 'ref' in value;
}

function resolveRef(field: string, ref: MissionNameRef, joins: ContentJoins, dropped: DropName): number {
  if (ref.ref === 'id') return field === 'job' ? joins.jobId(ref.id) : ref.id;
  const id = isNameField(field) ? NAME_JOINS[field](joins, ref.name) : undefined;
  if (id !== undefined) return id;
  dropped(ref.name);
  return UNRESOLVED_NAME;
}

/** Script roster and diplomacy survive missing catalog data; mission names require the served IR. */
export function mapScriptWorld(
  script: LoweredMapScript | null,
  rows: AuthoredWorldRows | null,
): MapScriptWorld {
  const permissions = script?.permissions;
  const permissionRows = permissions !== undefined ? { permissions } : {};
  const diplomacy = script?.diplomacy ?? [];
  const relationFlags = script?.relationFlags ?? [];
  const ai = script?.ai ?? [];
  const humanNames = script?.humanNames ?? [];
  const humanPalettes = script?.humanPalettes ?? [];
  const tradeAgreements = script?.tradeAgreements ?? [];
  const weather = script?.weather ?? [];
  const roster =
    script !== null && script.players.length > 0 ? { participants: scriptMatchParticipants(script) } : {};
  const setup = {
    ...permissionRows,
    diplomacy,
    relationFlags,
    ai,
    humanNames,
    humanPalettes,
    tradeAgreements,
    weather,
    ...roster,
  };
  if (script === null || rows === null || script.missions.length === 0) {
    return { ...setup, ...multiplayerVictory(script, NO_VERDICTS) };
  }
  const join = resolveMissionScript(script.missions, rows, script.counters, script.buttons, script.questions);
  if (join.unresolvedNames.length > 0) {
    const named = join.unresolvedNames.slice(0, NAMES_IN_WARNING).join(', ');
    diag.warn(
      'content',
      `mapScriptWorld: ${script.missions.length} missions loaded with ${join.unresolvedNames.length} unresolvable names (${named})`,
    );
  }
  const names = (opcode: 'MissionWon' | 'MissionFailed'): boolean =>
    join.script.missions.some((mission) => mission.results.some((op) => op.opcode === opcode));
  const verdicts = { won: names('MissionWon'), failed: names('MissionFailed') };
  return {
    ...setup,
    missions: join.script,
    ...(multiplayerVictory(script, verdicts) ?? { victory: 'script' }),
  };
}

const NO_VERDICTS = { won: false, failed: false } as const;

/** A multiplayer map plays by its goal table whether a network or a single computer runs it; any other
 *  map leaves the match to its script. Original behavior: the gate is a first `maptype` of 4, which in
 *  the corpus is exactly the maps shipping a `[multiplayer]` lobby table. */
function multiplayerVictory(
  script: LoweredMapScript | null,
  verdicts: { readonly won: boolean; readonly failed: boolean },
): Pick<MapScriptWorld, 'victory' | 'goals' | 'scriptlessGoals' | 'neverDies'> | undefined {
  if (script?.multiplayer === undefined) return undefined;
  const authored = script.multiplayerGoals ?? [];
  return {
    victory: 'goals',
    goals: multiplayerMatchGoals(authored, verdicts),
    scriptlessGoals: multiplayerMatchGoals(authored, NO_VERDICTS),
    neverDies: neverDiesSeats(script),
  };
}
