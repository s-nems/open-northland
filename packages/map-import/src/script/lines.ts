import {
  decodeMissionGoal,
  decodeMissionResult,
  decodeOriginalResult,
  type MapScriptLine,
  MISSION_PARAMS,
  MISSION_RESULTS,
  type MissionDecodeWarning,
  type MissionNameRef,
  type MissionParamKind,
} from '@open-northland/data';
import {
  GOAL_FIELDS,
  GoalLine,
  KEEP_GROUP_NUMBER,
  type LineField,
  type LineValue,
  NAMED_SEAT_PLAYER,
  PageId,
  RESULT_FIELDS,
  ResultLine,
  type RuleId,
  TextId,
  UNTAGGED_GROUP_NUMBER,
} from '@open-northland/data/map-format';
import { cutTokens } from './kept-lines.js';
import type { NameTable, ScriptNames } from './names.js';
import type { ScriptRegistry } from './registry.js';
import { type ChangeKind, type LiftTally, Unstorable } from './report.js';
import { isSeat } from './values.js';

/** The spawn results, whose settler takes the tribe and trade an authored placement of it does. */
const SPAWN_OPCODES: ReadonlySet<string> = new Set(['SetHuman', 'SetHumanX']);
/** The field of a line that picks the building on a `house` field's chain. */
const HOUSE_LEVEL_PARAM: MissionParamKind = 'level';

/** What a script's lines are lifted over. */
export interface LineContext {
  readonly names: ScriptNames;
  readonly registry: ScriptRegistry;
  readonly tally: LiftTally;
  /** How many rules the script has: a rule reference past them stays raw. */
  readonly rules: number;
  /** The object numbers a building slot of some rule names (`buildingSlotNumbers`). */
  readonly buildingNumbers: ReadonlySet<number>;
  /** Called with every text id a typed line names. */
  readonly texts: (id: TextId) => void;
  /** The results a line is read against: the original's, as a map from the original holds them, or the
   *  game's, ours among them, as an author writes a line in the editor. The original's by default. */
  readonly results?: 'original' | 'game';
  /** Called with each count of tokens a typed line's opcode reads other than the line holds. */
  readonly counted?: (warning: Extract<MissionDecodeWarning, { readonly expected: number }>) => void;
}

type LineKey = 'goal' | 'result';
type Decoded = Readonly<Record<string, unknown>>;

/** What one line names and changes while it is lifted, which counts only once the line is typed. */
interface LineDraft {
  readonly texts: TextId[];
  readonly changes: ChangeKind[];
}

/** A line's decoded value of parameter `kind`. */
function decodedOf(decoded: Decoded, kind: MissionParamKind | undefined): unknown {
  return kind === undefined ? undefined : decoded[MISSION_PARAMS[kind].field];
}

function numberOf(value: unknown): number {
  if (typeof value !== 'number') throw new Unstorable('valueOutOfRange');
  return value;
}

function nodeOf(value: unknown): { readonly hx: number; readonly hy: number } {
  const node = value as { readonly hx?: unknown; readonly hy?: unknown } | undefined;
  return { hx: numberOf(node?.hx), hy: numberOf(node?.hy) };
}

/** A script player as a seat, or as the named form of player 20 the field takes. */
function seatOf(value: number, named: 'wild' | 'every'): number | 'wild' | 'every' {
  if (isSeat(value)) return value;
  if (value === NAMED_SEAT_PLAYER) return named;
  throw new Unstorable('playerNotASeat');
}

function slugOf(table: NameTable, value: unknown): string {
  const record = table.resolve(value as MissionNameRef);
  if (record === undefined) throw new Unstorable('nameUnresolved');
  return record.slug;
}

/** An id whose number is the source's: a text or a page. */
function numberedId<Id extends string>(
  schema: { safeParse(id: string): { data?: Id } },
  prefix: string,
  value: number,
): Id {
  const id = schema.safeParse(`${prefix}${value}`).data;
  if (id === undefined) throw new Unstorable('valueOutOfRange');
  return id;
}

/** The names of the content kinds a typed line holds as slugs. */
const NAME_TABLES = {
  tribe: 'tribe',
  job: 'job',
  vehicleType: 'vehicleType',
  good: 'good',
  houseType: 'houseType',
} as const satisfies Partial<Record<LineValue, keyof ScriptNames>>;

/**
 * What `field` stores for a line's decoded parameters. Throws {@link Unstorable} for a value the
 * field cannot hold.
 */
function storedValue(context: LineContext, draft: LineDraft, field: LineField, decoded: Decoded): unknown {
  const { names, registry } = context;
  const [first, second] = field.params;
  const value = decodedOf(decoded, first);
  switch (field.value) {
    case 'seat':
    case 'wildSeat':
      return seatOf(numberOf(value), 'wild');
    case 'everySeat':
      return seatOf(numberOf(value), 'every');
    case 'tribe':
    case 'job':
    case 'vehicleType':
    case 'good':
    case 'houseType':
      return slugOf(names[NAME_TABLES[field.value]], value);
    case 'house': {
      const level = decodedOf(decoded, HOUSE_LEVEL_PARAM);
      const house = names.house(String(value), typeof level === 'number' ? level : 0);
      if (house === undefined) throw new Unstorable('nameUnresolved');
      return house;
    }
    case 'landscape': {
      const landscape = names.landscape(String(value));
      if (landscape === undefined) throw new Unstorable('nameUnresolved');
      return landscape;
    }
    case 'point': {
      // A point field made of two number parameters holds their values as its node.
      const node =
        second === undefined
          ? nodeOf(value)
          : { hx: numberOf(value), hy: numberOf(decodedOf(decoded, second)) };
      return registry.point(node.hx, node.hy);
    }
    case 'area':
    case 'areaOrWholeMap':
    case 'square': {
      const { hx, hy } = nodeOf(value);
      const range = numberOf(decodedOf(decoded, second));
      if (field.value === 'square') return registry.square(hx, hy, range);
      if (field.value === 'areaOrWholeMap' && (hx === 0 || hy === 0 || range === 0)) {
        draft.changes.push('wholeMap');
        return 'wholeMap';
      }
      return registry.area(hx, hy, range);
    }
    case 'people':
    case 'peopleOrKeep':
    case 'vehicles':
    case 'buildings':
    case 'animals': {
      const number = numberOf(value);
      if (number === UNTAGGED_GROUP_NUMBER) return 'untagged';
      if (field.value === 'peopleOrKeep') {
        return number === KEEP_GROUP_NUMBER ? 'keep' : registry.group('people', number);
      }
      // A number no group holds yet makes an animals group only where no building slot reads it.
      const unheld = registry.objectGroupKind(number) === undefined;
      const read =
        field.value === 'animals' && unheld && context.buildingNumbers.has(number)
          ? 'buildings'
          : field.value;
      return registry.group(read, number);
    }
    case 'rule': {
      const index = numberOf(value);
      if (!Number.isInteger(index) || index < 0 || index >= context.rules)
        throw new Unstorable('ruleOutOfScript');
      return `r${index}` satisfies RuleId;
    }
    case 'text': {
      const id = numberedId(TextId, 't', numberOf(value));
      draft.texts.push(id);
      return id;
    }
    case 'page':
      return numberedId(PageId, 'pg', numberOf(value));
    case 'tribute':
      return registry.tribute(numberOf(value));
    case 'signal':
      return registry.signal(numberOf(value));
    case 'map':
    case 'separateMap':
      return { campaign: numberOf(value), mission: numberOf(decodedOf(decoded, second)) };
    case 'stance':
      if (value === undefined) throw new Unstorable('stanceUnreadable');
      return value;
    case 'range':
    case 'seconds':
    case 'mask':
    case 'flag':
    case 'integer':
    case 'marker':
    case 'bit':
    case 'infoLine':
      return value;
  }
}

/**
 * The tribe and trade a spawn line's settler plays as, where the content plays the authored pair as
 * another; undefined for any other line.
 */
function spawnedUnit(context: LineContext, draft: LineDraft, op: string, decoded: Decoded) {
  if (!SPAWN_OPCODES.has(op)) return undefined;
  const { names } = context;
  const tribe = names.tribe.resolve(decodedOf(decoded, 'tribeName') as MissionNameRef);
  const job = names.job.resolve(decodedOf(decoded, 'jobName') as MissionNameRef);
  if (tribe === undefined || job === undefined) throw new Unstorable('nameUnresolved');
  const played = names.unit(tribe, job);
  if (played.tribe !== tribe.slug || played.job !== job.slug) draft.changes.push('legacyUnit');
  return played;
}

/** Where the tokens of parameter `kind` of result row `op` start in its line. */
function tokenAt(op: string, kind: MissionParamKind): number | undefined {
  const row = MISSION_RESULTS.find(([name]) => name === op);
  if (row === undefined) return undefined;
  let at = 1;
  for (const param of row.slice(1) as MissionParamKind[]) {
    if (param === kind) return at;
    at += MISSION_PARAMS[param].tokens;
  }
  return undefined;
}

/**
 * The tokens of a line kept raw. A spawn line names the tribe and trade the content plays its
 * settler as, as a typed one stores them, since the world build joins a raw line's names as written;
 * any other line, and a spawn line whose names join to nothing, keeps its tokens.
 */
function playedTokens(context: LineContext, key: LineKey, line: MapScriptLine): readonly string[] {
  if (key !== 'result') return line.values;
  const decoded: Decoded = decodeOriginalResult(line);
  const op = String(decoded.opcode);
  const draft: LineDraft = { texts: [], changes: [] };
  let played: ReturnType<typeof spawnedUnit>;
  try {
    played = spawnedUnit(context, draft, op, decoded);
  } catch (error) {
    if (!(error instanceof Unstorable)) throw error;
    return line.values;
  }
  const tribeAt = tokenAt(op, 'tribeName');
  const jobAt = tokenAt(op, 'jobName');
  if (played === undefined || draft.changes.length === 0 || tribeAt === undefined || jobAt === undefined)
    return line.values;
  for (const change of draft.changes) context.tally.changed(change);
  const tokens = [...line.values];
  tokens[tribeAt] = played.tribe;
  tokens[jobAt] = played.job;
  return tokens;
}

function typedLine(
  context: LineContext,
  draft: LineDraft,
  key: LineKey,
  line: MapScriptLine,
): GoalLine | ResultLine {
  const mismatches: MissionDecodeWarning[] = [];
  const warn = (warning: MissionDecodeWarning): void => {
    mismatches.push(warning);
  };
  const decodeResult = context.results === 'game' ? decodeMissionResult : decodeOriginalResult;
  const decoded: Decoded = key === 'goal' ? decodeMissionGoal(line, warn) : decodeResult(line, warn);
  if (mismatches.some((warning) => warning.reason === 'unknownOpcode')) throw new Unstorable('unknownOpcode');
  const op = String(decoded.opcode);
  const fields: Readonly<Record<string, readonly LineField[]>> = key === 'goal' ? GOAL_FIELDS : RESULT_FIELDS;
  const stored: Record<string, unknown> = { op };
  for (const field of fields[op] ?? []) stored[field.name] = storedValue(context, draft, field, decoded);
  Object.assign(stored, spawnedUnit(context, draft, op, decoded));
  const parsed = (key === 'goal' ? GoalLine : ResultLine).safeParse(stored);
  if (!parsed.success) throw new Unstorable('valueOutOfRange');
  if (mismatches.length > 0) draft.changes.push('tokenCount');
  for (const warning of mismatches) if (warning.reason !== 'unknownOpcode') context.counted?.(warning);
  return parsed.data;
}

/**
 * One `goal` or `result` line as the document stores it: typed over its opcode's field table, or
 * raw with its tokens as written when its opcode is unknown or a value does not fit its field. A raw
 * line registers no place, group, signal or tribute.
 */
export function liftLine(context: LineContext, key: 'goal', line: MapScriptLine): GoalLine;
export function liftLine(context: LineContext, key: 'result', line: MapScriptLine): ResultLine;
export function liftLine(context: LineContext, key: LineKey, line: MapScriptLine): GoalLine | ResultLine {
  const draft: LineDraft = { texts: [], changes: [] };
  try {
    const typed = context.registry.attempt(() => typedLine(context, draft, key, line));
    for (const id of draft.texts) context.texts(id);
    for (const change of draft.changes) context.tally.changed(change);
    return typed;
  } catch (error) {
    if (!(error instanceof Unstorable)) throw error;
    context.tally.raw(error.reason);
    // A line without tokens names no opcode; the format's raw line holds at least one token.
    const tokens =
      line.values.length === 0 ? [''] : cutTokens(playedTokens(context, key, line), context.tally);
    return { op: 'raw', tokens };
  }
}
