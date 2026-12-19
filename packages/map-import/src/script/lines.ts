import {
  ANIMAL_AGE_JOBS,
  type BuildingIdentity,
  CAMPAIGN_FILM_SLOTS,
  decodeOriginalGoal,
  decodeOriginalResult,
  KEEP_GROUP_NUMBER,
  logicSoundName,
  type MapScriptLine,
  type MissionDecodeWarning,
  type MissionNameRef,
  NAMED_SEAT_PLAYER,
  nameOfChestType,
  UNTAGGED_GROUP_NUMBER,
} from '@open-northland/data';
import {
  ActionLine,
  ANIMAL_TRAITS,
  BUILDING_TRAITS,
  CHEST_CONTENTS,
  ConditionLine,
  FIRST_BUILDING_STAGE,
  GOAL_IMPORTS,
  GOAL_KINDS,
  LANDSCAPE_SIZE_MAX,
  LINE_VALUES,
  type LineField,
  type LinePick,
  type LineValue,
  MASK_BITS,
  type MaskTable,
  NORMAL_SIGHT,
  nameOfBit,
  PageId,
  PERSON_TRAITS,
  RESULT_IMPORTS,
  RESULT_KINDS,
  type RuleId,
  SEAT_VALUES,
  type SeatTribe,
  TextId,
  tintColour,
  UNARMED_FIGURE_LINES,
  UNTAGGED_GROUPS,
  WEATHER_DENSITY_MAX,
  WEATHER_DENSITY_STEP,
} from '@open-northland/map-format';
import type { NameTable, ScriptNames } from './names.js';
import type { ScriptRegistry } from './registry.js';
import { type ChangeKind, type LiftTally, type ResolvedLine, Unstorable } from './report.js';
import { campaignNumber, isInt32, isSeat, namesOfMask } from './values.js';

/** The table each mask of a line names its bits by. */
const MASK_TABLES = {
  personTraits: PERSON_TRAITS,
  animalTraits: ANIMAL_TRAITS,
  chestContents: CHEST_CONTENTS,
} as const satisfies Readonly<Record<string, MaskTable>>;

/** The spawn results, whose settler takes the tribe and trade an authored placement of it does. */
const SPAWN_OPCODES: ReadonlySet<string> = new Set(['SetHuman', 'SetHumanX']);
/** The parameters of a decoded line a house's name and level are read from. */
const HOUSE_NAME_PARAM = 'houseName';
const HOUSE_LEVEL_PARAM = 'level';
/** The parameters a decoded line says a whole-map reveal and a cleared marker by. */
const WHOLE_MAP_PARAM = 'wholeMap';
const CLEAR_PARAM = 'clear';

/** What a script's lines are lifted over. */
export interface LineContext {
  readonly names: ScriptNames;
  readonly registry: ScriptRegistry;
  readonly tally: LiftTally;
  /** How many rules the script has: an action naming a rule past them does nothing. */
  readonly rules: number;
  /** Called with every text id a typed line names. */
  readonly texts: (id: TextId) => void;
  /** The tribe each seat of the roster plays. */
  readonly seatTribe: SeatTribe;
}

type LineKey = 'goal' | 'result';
type Decoded = Readonly<Record<string, unknown>>;

/** What one line names and changes while it is lifted, which counts only once the line is typed. */
interface LineDraft {
  readonly key: LineKey;
  /** The line as the original's table reads it, once that table knew its name. */
  decoded: Decoded | null;
  /** The tribe of the seat the line names first; none where it names none or one the roster lacks. */
  ownTribe: string | undefined;
  readonly texts: TextId[];
  readonly changes: ChangeKind[];
}

/** The conditions that hold once nothing of their group is left: one whose group no typed line can
 *  name holds, since nothing carries such a number. */
const HOLD_FOR_NOTHING: ReadonlySet<string> = new Set([
  'HumansDied',
  'VehiclesDied',
  'HousesDied',
  'AnimalsDied',
]);
/** The counting conditions that compare once after counting, so each holds at once when asked for
 *  none or fewer, whatever its other values. */
const HOLD_FOR_NO_AMOUNT: ReadonlySet<string> = new Set([
  'NumberOfGoodsInArea',
  'NumberOfGoodsInHousesInArea',
  'NumberOfGoodsInVehiclesInArea',
  'NumberOfHousesInArea',
  'NumberOfVehiclesInArea',
  'NumberOfSoldiersNearPos',
  'NumberOfCivilainsNearPos',
  'NumberOfHumansDied',
  'SoldiersDied',
  'NumberOfHumansKilled',
  'NumberOfGoodsTraded',
]);
const AMOUNT_PARAM = 'amount';
/** The condition that a player has explored a point. */
const FIND_POS = 'FindPos';
/** The players the original keeps an explored map of, 0..15: for any other a point counts as explored at once. */
const EXPLORING_PLAYERS = 16;
/** The fields of a count whose group may be `keep`. */
const KEEPS_GROUPS: ReadonlySet<LineValue> = new Set([
  'newPeopleOrKeep',
  'newVehiclesOrKeep',
  'newBuildingsOrKeep',
]);
/** The kind of an end with a film, and of the end without one. */
const END_WITH_FILM = 'endMapWithFilm';
const END = 'endMap';

/**
 * Whether the game always meets a condition no typed line holds: one whose name it does not know
 * (`decoded` null), one that waits for nothing of an unnameable group to be left, and a count that
 * holds for no amount. Any other known condition counts or finds something and, with a player that is
 * no seat, a name of no record, a rule past the script or a group no unit carries, finds nothing. Approximation, none in the shipped maps: `GoodsInHouses` and
 * `GoodsInVehicles` asked for none of a good without a record hold once their group has a member; both
 * are stored as never met.
 */
function alwaysMet(decoded: Decoded | null): boolean {
  if (decoded === null) return true;
  const opcode = String(decoded.opcode);
  if (HOLD_FOR_NOTHING.has(opcode)) return true;
  const amount = decoded[AMOUNT_PARAM];
  return HOLD_FOR_NO_AMOUNT.has(opcode) && typeof amount === 'number' && amount <= 0;
}

function numberOf(value: unknown): number {
  if (typeof value !== 'number') throw new Unstorable('valueOutOfRange');
  return value;
}

function nodeOf(value: unknown): { readonly hx: number; readonly hy: number } {
  const node = value as { readonly hx?: unknown; readonly hy?: unknown } | undefined;
  return { hx: numberOf(node?.hx), hy: numberOf(node?.hy) };
}

/** The seat `value` names, or the named form `named` of script player 20 where the field has one. */
function seatOf(value: number, named: 'wild' | 'every' | null): number | 'wild' | 'every' {
  if (isSeat(value)) return value;
  if (value === NAMED_SEAT_PLAYER && named !== null) return named;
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

/** `value` held to `min..max`, a change of form where the game reads the two alike. */
function clamped(draft: LineDraft, value: number, min: number, max: number): number {
  const held = Math.min(Math.max(value, min), max);
  if (held !== value) draft.changes.push('clampedValue');
  return held;
}

/** The building a line names by `name` and its level parameter; throws {@link Unstorable} where the
 *  game joins the name to no record or to one no building set holds. */
function houseOf(context: LineContext, decoded: Decoded, name: unknown): BuildingIdentity {
  const level = decoded[HOUSE_LEVEL_PARAM];
  const house = context.names.house(String(name), typeof level === 'number' ? level : 0);
  if (typeof house === 'string') throw new Unstorable('nameUnresolved');
  return house;
}

/** The names of the content kinds a typed line holds as slugs. */
const NAME_TABLES = {
  tribe: 'tribe',
  vehicleType: 'vehicleType',
  good: 'good',
  houseType: 'houseType',
} as const satisfies Partial<Record<LineValue, keyof ScriptNames>>;

type GroupKind = 'people' | 'vehicles' | 'buildings' | 'animals';
/** The kind of group each group field of one kind holds. */
const GROUP_KINDS = {
  people: 'people',
  vehicles: 'vehicles',
  buildings: 'buildings',
  animals: 'animals',
  newPeople: 'people',
  newPeopleOrKeep: 'people',
  newVehicles: 'vehicles',
  newVehiclesOrKeep: 'vehicles',
  newBuildings: 'buildings',
  newBuildingsOrKeep: 'buildings',
  newAnimals: 'animals',
  buildingsOrNone: 'buildings',
} as const satisfies Partial<Record<LineValue, GroupKind>>;
/** The group fields of a line that reads a group, rather than one that gives what it makes a group. */
const READS_GROUP: ReadonlySet<LineValue> = new Set([
  'people',
  'vehicles',
  'buildings',
  'animals',
  'buildingsOrNone',
]);

/** `figure` without its weapon. */
function unarmedFigure(figure: unknown): unknown {
  if (typeof figure !== 'object' || figure === null || !('weapon' in figure)) return figure;
  const { weapon: _class, ...profession } = figure;
  return profession;
}

/** What `field` stores for a line's decoded parameters. Throws {@link Unstorable} for a value the field
 *  cannot hold. */
function storedValue(context: LineContext, draft: LineDraft, field: LineField, decoded: Decoded): unknown {
  const { names, registry } = context;
  const [first = field.name, second = first] = field.into;
  const value = decoded[first];
  switch (field.value) {
    case 'seat':
      return seatOf(numberOf(value), null);
    case 'wildSeat':
      return seatOf(numberOf(value), 'wild');
    case 'everySeat':
      return seatOf(numberOf(value), 'every');
    case 'tribe': {
      const tribe = slugOf(names.tribe, value);
      // A tribe a line may leave out is left out where it is its seat's own.
      return field.optional === true && tribe === draft.ownTribe ? undefined : tribe;
    }
    case 'vehicleType':
    case 'good':
    case 'houseType':
      return slugOf(names[NAME_TABLES[field.value]], value);
    case 'figure': {
      const tribe = names.tribe.resolve(value as MissionNameRef);
      const job = names.job.resolve(decoded[second] as MissionNameRef);
      if (tribe === undefined || job === undefined) throw new Unstorable('nameUnresolved');
      // A spawned settler plays as the tribe and trade an authored placement of the pair does.
      const authored = { tribe: tribe.slug, job: job.slug };
      const played = SPAWN_OPCODES.has(String(decoded.opcode)) ? names.unit(tribe, job) : authored;
      const figure = names.people.named(played, draft.ownTribe);
      if ('miss' in figure) throw new Unstorable('figureNotPlayed');
      if (played.tribe !== authored.tribe || played.job !== authored.job) draft.changes.push('legacyUnit');
      return figure;
    }
    case 'identity': {
      // An identity names a person of whatever people, so its job is one every people names alike.
      const job = slugOf(names.job, value);
      const identity = names.people.identityOf(job);
      if (identity === undefined || names.people.jobOf(identity) !== job)
        throw new Unstorable('figureNotPlayed');
      return identity;
    }
    case 'building':
      return houseOf(context, decoded, value).houseType;
    case 'buildingSet':
      return houseOf(context, decoded, value).set;
    case 'buildingVariant':
      return houseOf(context, decoded, value).variant;
    case 'buildingStage':
      // The line's level picked its record; the stage of that record's look says the same.
      return houseOf(context, decoded, decoded[HOUSE_NAME_PARAM]).stage ?? FIRST_BUILDING_STAGE;
    case 'landscape': {
      const landscape = names.landscape(String(value));
      if (landscape === undefined) throw new Unstorable('nameUnresolved');
      return landscape;
    }
    case 'point':
    case 'pointOrClear':
    case 'pointOrAnywhere':
    case 'pointOrEverywhere': {
      if (field.value === 'pointOrClear' && decoded[CLEAR_PARAM] === true) {
        draft.changes.push('namedForm');
        return 'clear';
      }
      // A point field made of two number parameters holds their values as its node.
      const node =
        field.into.length > 1 ? { hx: numberOf(value), hy: numberOf(decoded[second]) } : nodeOf(value);
      return registry.point(node.hx, node.hy);
    }
    case 'area':
    case 'areaOrWholeMap':
    case 'square': {
      const { hx, hy } = nodeOf(value);
      const range = numberOf(decoded[second]);
      if (field.value === 'square') return registry.square(hx, hy, range);
      if (field.value === 'areaOrWholeMap' && decoded[WHOLE_MAP_PARAM] === true) {
        draft.changes.push('wholeMap');
        return 'wholeMap';
      }
      return registry.area(hx, hy, range);
    }
    case 'people':
    case 'vehicles':
    case 'buildings':
    case 'animals':
    case 'newPeople':
    case 'newPeopleOrKeep':
    case 'newVehicles':
    case 'newVehiclesOrKeep':
    case 'newBuildings':
    case 'newBuildingsOrKeep':
    case 'newAnimals':
    case 'buildingsOrNone': {
      const number = numberOf(value);
      const kind = GROUP_KINDS[field.value];
      // A line that reads a group reads number 0 as every unit of its kind never given one; a line that
      // makes, counts or renumbers gives none.
      if (number === UNTAGGED_GROUP_NUMBER) {
        if (READS_GROUP.has(field.value)) return UNTAGGED_GROUPS[kind];
        draft.changes.push('namedForm');
        return 'none';
      }
      // The people count leaves its matches' groups at this number. The vehicle and building counts
      // stamp it, which no group id holds: stored as `keep` by approximation (`keptGroups`).
      if (KEEPS_GROUPS.has(field.value) && number === KEEP_GROUP_NUMBER) {
        if (field.value !== 'newPeopleOrKeep') draft.changes.push('keptGroups');
        return 'keep';
      }
      return registry.group(kind, number);
    }
    case 'group':
      // A pick reads one kind of group (`lineTable`).
      throw new Error(`script lift: a pick reads ${field.name} as several kinds of group`);
    case 'casualtyTally':
    case 'markerStyle':
    case 'removalObjects':
      // The pick of the opcode gives these (`LinePick.values`).
      throw new Error(`script lift: a pick reads ${field.name}, which only picks the opcode`);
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
      return {
        campaign: campaignNumber(numberOf(value)),
        mission: campaignNumber(numberOf(decoded[second])),
      };
    case 'stance':
      if (value === undefined) throw new Unstorable('stanceUnreadable');
      return value;
    case 'atLeastOne': {
      // Original behavior: these conditions compare as they count, so fewer than one still needs one.
      const amount = numberOf(value);
      if (amount < 1) draft.changes.push('neededOne');
      return Math.max(amount, 1);
    }
    case 'count':
    case 'sourcedCount': {
      // A condition compares its count with the amount, so every amount below 0 reads as 0 does.
      const count = numberOf(value);
      return draft.key === 'goal' ? clamped(draft, count, 0, Math.max(count, 0)) : count;
    }
    case 'limit': {
      // Original behavior: an amount below one hands over every animal there.
      const limit = numberOf(value);
      if (limit >= 1) return limit;
      draft.changes.push('namedForm');
      return 'all';
    }
    case 'weather':
      return value === true ? 'snow' : 'rain';
    case 'casualtySince':
      // An original tally counts from the start.
      return value === true ? 'activation' : 'start';
    case 'hitpointUnit':
      // An original line takes hit points.
      return value === true ? 'percent' : 'points';
    case 'musicPlay':
      return value === true ? 'once' : 'loop';
    case 'density':
      // Original behavior: a line gives hundredths of the full density, clamped to it and below 0 to
      // none.
      return (
        clamped(draft, numberOf(value), 0, WEATHER_DENSITY_MAX / WEATHER_DENSITY_STEP) * WEATHER_DENSITY_STEP
      );
    case 'landscapeSize': {
      // Original behavior: a size below 0 reads as the largest the object has.
      const size = numberOf(value);
      if (size >= 0) return clamped(draft, size, 0, LANDSCAPE_SIZE_MAX);
      draft.changes.push('clampedValue');
      return LANDSCAPE_SIZE_MAX;
    }
    case 'seconds': {
      // A condition compares the time gone with its seconds, so every time below 0 reads as 0 does.
      const seconds = numberOf(value);
      return draft.key === 'goal' ? clamped(draft, seconds, 0, Math.max(seconds, 0)) : seconds;
    }
    case 'personTraits':
    case 'animalTraits':
    case 'chestContents': {
      // The game reads a mask's bits, which a negative number holds as its unsigned twin does.
      const mask = numberOf(value);
      if (mask >= 0 || !isInt32(mask)) return namesOfMask(MASK_TABLES[field.value], mask);
      draft.changes.push('unsignedMask');
      return namesOfMask(MASK_TABLES[field.value], mask >>> 0);
    }
    case 'buildingTrait': {
      const bit = numberOf(value);
      if (!Number.isInteger(bit) || bit < 0 || bit >= MASK_BITS) throw new Unstorable('valueOutOfRange');
      return nameOfBit(BUILDING_TRAITS, bit);
    }
    case 'range':
    case 'flag':
    case 'integer':
    case 'marker':
    case 'infoLine':
      return value;
    case 'film':
      // A film past the campaign's slots is the plain end `filmlessEnd` makes of the line; one below 0
      // is refused by the line's schema.
      return numberOf(value);
    case 'tint': {
      const colour = names.tint(numberOf(value));
      if (colour === undefined) throw new Unstorable('valueOutOfRange');
      return tintColour(colour);
    }
    case 'overlay':
    // Only lines of our own hold a person's body or fight experience, a counter, a chance, a list of
    // rules, a health share, a group's share, a darkness, an optional text, fish, an interface control,
    // music or a film of the map, or whose units an info line counts, which no original script spells.
    case 'personHitpoints':
    case 'countedSeat':
    case 'uiControl':
    case 'effect':
    case 'effectShare':
    case 'healthShare':
    case 'share':
    case 'darkness':
    case 'textOrNone':
    case 'fishCount':
    case 'personScale':
    case 'fightPoints':
    case 'counter':
    case 'button':
    case 'question':
    case 'questionAnswer':
    case 'counterValue':
    case 'movedPlace':
    case 'route':
    case 'pointOrRoute':
    case 'routeEnd':
    case 'namedGroup':
    case 'counterComparison':
    case 'counterOperation':
    case 'healthComparison':
    case 'memberQuantifier':
    case 'minSeconds':
    case 'chance':
    case 'rules':
    case 'palettes':
    case 'music':
    case 'mapFilm':
      if (!LINE_VALUES[field.value].safeParse(value).success) throw new Unstorable('valueOutOfRange');
      return value;
    case 'sightRange':
      // A line without a range gives the seat its own sight back.
      if (value === undefined) return NORMAL_SIGHT;
      if (!LINE_VALUES.sightRange.safeParse(value).success) throw new Unstorable('valueOutOfRange');
      return value;
    case 'sound': {
      const sound = logicSoundName(numberOf(value));
      if (sound === undefined) throw new Unstorable('valueOutOfRange');
      return sound;
    }
    case 'animalAge': {
      // Original behavior: the young animal's job spawns it young, any other job grown.
      const job = names.job.resolve(value as MissionNameRef)?.slug;
      if (job === ANIMAL_AGE_JOBS.young) return 'young';
      if (job !== ANIMAL_AGE_JOBS.adult) draft.changes.push('grownAnimal');
      return 'adult';
    }
    case 'chestType': {
      const contents = nameOfChestType(numberOf(value));
      if (contents === undefined) throw new Unstorable('valueOutOfRange');
      return contents;
    }
    default: {
      const unstored: never = field.value;
      throw new Error(`script lift: no reading for ${String(unstored)}`);
    }
  }
}

/**
 * A `placeObject` line that lays a closed chest at a size the chest table names, as the `placeChest`
 * line it is; any other line as it is. A size the table lacks stays a `placeObject`: such a chest
 * hands out nothing.
 */
function chestPlaced(context: LineContext, line: Readonly<Record<string, unknown>>) {
  const { kind, object, size, ...rest } = line;
  if (kind !== 'placeObject' || typeof object !== 'string' || !context.names.isChest(object)) return line;
  const contents = typeof size === 'number' ? nameOfChestType(size) : undefined;
  return contents === undefined ? line : { ...rest, kind: 'placeChest', object, contents };
}

/**
 * An end with a film past the campaign's film slots as the end without a film it plays as: play finds
 * no such film and ends the map. Any other line as it is.
 */
function filmlessEnd(draft: LineDraft, line: Readonly<Record<string, unknown>>) {
  const { kind, film } = line;
  if (kind !== END_WITH_FILM || typeof film !== 'number' || film < CAMPAIGN_FILM_SLOTS) return line;
  draft.changes.push('filmlessEnd');
  return { kind: END };
}

/**
 * `decoded` with the range of the one area field of `pick` shortened by the rings the opcode falls
 * short of it by, the circle the line stores; a range inside them acts as none does.
 */
function ringStored(draft: LineDraft, pick: LinePick, decoded: Decoded): Decoded {
  const range = pick.fields.find((field) => field.value === 'area')?.into[1];
  if (pick.ringsShort === undefined || range === undefined) return decoded;
  const held = numberOf(decoded[range]) - pick.ringsShort;
  if (held < 0) draft.changes.push('clampedValue');
  return { ...decoded, [range]: Math.max(held, 0) };
}

/** The typed line of a source line, as the pick of its opcode stores it; throws {@link Unstorable}
 *  where no typed line holds it. */
function typedLine(context: LineContext, draft: LineDraft, line: MapScriptLine): ConditionLine | ActionLine {
  const mismatches: MissionDecodeWarning[] = [];
  const warn = (warning: MissionDecodeWarning): void => {
    mismatches.push(warning);
  };
  const goal = draft.key === 'goal';
  const decoded: Decoded = goal ? decodeOriginalGoal(line, warn) : decodeOriginalResult(line, warn);
  if (mismatches.some((warning) => warning.reason === 'unknownOpcode')) throw new Unstorable('unknownOpcode');
  const opcode = String(decoded.opcode);
  draft.decoded = decoded;
  const imports: Readonly<Partial<Record<string, LinePick>>> = goal ? GOAL_IMPORTS : RESULT_IMPORTS;
  const kinds: Readonly<Partial<Record<string, string>>> = goal ? GOAL_KINDS : RESULT_KINDS;
  const pick = imports[opcode];
  // A name the table knows that has no kind is a result the game does not run.
  if (pick === undefined) throw new Unstorable('notRun');
  const [seatParam] = pick.fields.find((field) => SEAT_VALUES.has(field.value))?.into ?? [];
  const player = seatParam === undefined ? undefined : decoded[seatParam];
  // The game keeps no explored map of such a player, so every point counts as explored at once.
  if (opcode === FIND_POS && typeof player === 'number' && player >= EXPLORING_PLAYERS) {
    draft.changes.push('exploredAtOnce');
    return { kind: 'always' };
  }
  draft.ownTribe = typeof player === 'number' && isSeat(player) ? context.seatTribe(player) : undefined;
  const read = ringStored(draft, pick, decoded);
  const stored: Record<string, unknown> = { kind: kinds[opcode], ...pick.values };
  const unarmed = UNARMED_FIGURE_LINES.has(String(stored.kind));
  for (const field of pick.fields) {
    // A field of ours added to the original's line, which the original never holds, reads as its default.
    if (field.added === true && field.into.every((name) => read[name] === undefined)) continue;
    const value = storedValue(context, draft, field, read);
    // An optional field that holds nothing is left out.
    if (value === undefined) continue;
    // A profession line permits the soldier's one job whatever weapon his class fights with.
    stored[field.name] = unarmed && field.value === 'figure' ? unarmedFigure(value) : value;
  }
  const parsed = (goal ? ConditionLine : ActionLine).safeParse(
    filmlessEnd(draft, chestPlaced(context, stored)),
  );
  if (!parsed.success) throw new Unstorable('valueOutOfRange');
  if (mismatches.length > 0) draft.changes.push('tokenCount');
  return parsed.data;
}

/**
 * One `goal` or `result` line of rule `rule` as the document stores it: typed over its kind's field
 * table. A line no typed line holds is resolved and named in the report ({@link ResolvedLine}): an
 * action is left out, null here, and a condition becomes `always` where the game always meets it
 * ({@link alwaysMet}), else `never`. Such a line registers no
 * place, group, signal or tribute.
 */
export function liftLine(context: LineContext, key: 'goal', line: MapScriptLine, rule: number): ConditionLine;
export function liftLine(
  context: LineContext,
  key: 'result',
  line: MapScriptLine,
  rule: number,
): ActionLine | null;
export function liftLine(
  context: LineContext,
  key: LineKey,
  line: MapScriptLine,
  rule: number,
): ConditionLine | ActionLine | null {
  const draft: LineDraft = { key, decoded: null, ownTribe: undefined, texts: [], changes: [] };
  try {
    const typed = context.registry.attempt(() => typedLine(context, draft, line));
    for (const id of draft.texts) context.texts(id);
    for (const change of draft.changes) context.tally.changed(change);
    return typed;
  } catch (error) {
    if (!(error instanceof Unstorable)) throw error;
    const { reason } = error;
    const resolved = (list: ResolvedLine['list'], became: ResolvedLine['became']): void =>
      context.tally.resolved({ rule, list, tokens: line.values, reason, became });
    if (key === 'result') {
      resolved('actions', 'dropped');
      return null;
    }
    const became = alwaysMet(draft.decoded) ? 'always' : 'never';
    resolved('conditions', became);
    return { kind: became };
  }
}
