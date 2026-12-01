import {
  MAP_SEAT_LINE_SECTIONS,
  MAP_SPECIAL_ITEM_NO_PARAM,
  MAP_WEATHER_DENSITY_FULL,
  type MapScript,
  type MapSectionLine,
  PLAYER_COLOR_NAMES,
} from '@open-northland/data';
import {
  FIRST_SEEN_KEY,
  LOCK_LINE_KEYS,
  MAX_LIST_ENTRIES,
  MAX_LONG_LIST_ENTRIES,
  PAPER_KIND_CODES,
  type Paper,
  type PaperKind,
  type PermissionKind,
  type RawSection,
  type ScriptDocument,
  SEAT_LINE_KEYS,
  stanceCode,
  TextId,
} from '@open-northland/data/map-format';
import { cutTokens, keptLines } from './kept-lines.js';
import type { NameTable, ScriptNames } from './names.js';

import { type LiftTally, type UnparsedReason, withinCap } from './report.js';
import { isAmount, isInt32, isSeat } from './values.js';

export interface RosterContext {
  readonly names: ScriptNames;
  readonly tally: LiftTally;
  /** Called with every text id a seat's name is. */
  readonly texts: (id: TextId) => void;
}

type Roster = Pick<ScriptDocument, 'seats' | 'lobby' | 'goals' | 'relations' | 'relationLocks' | 'start'> & {
  /** The rows the typed form cannot hold and the game reads: every one stays in `unparsed`. */
  readonly kept: RawSection[];
  /** The lines nothing reads, which stay in `unparsed` while it has room. */
  readonly unread: RawSection[];
};
type SeatEntry = ScriptDocument['seats'][number];
type SeatControl = SeatEntry['type'];
type RowKind = NonNullable<MapScript['permissions']>[number]['kind'];
/** The permission kind each `[allowedthings]` row kind is stored as: the row's `house` is a house type. */
const PERMISSION_KIND_OF: Readonly<Record<RowKind, PermissionKind>> = {
  job: 'job',
  house: 'houseType',
  good: 'good',
};
type LockKind = ScriptDocument['relationLocks'][number]['kind'];
type MatchGoal = NonNullable<ScriptDocument['goals']>[number];
type PlayerType = MapScript['players'][number]['type'];

/** The `PLAYER_TYPE_*` code of each roster type, the number an unparsed row is written with. */
const PLAYER_TYPE_CODES = { none: 0, human: 1, ai: 2 } as const satisfies Record<PlayerType, number>;
const SEAT_CONTROLS = { none: 'none', human: 'human', ai: 'computer' } as const satisfies Record<
  PlayerType,
  SeatControl
>;
/** The seat lines the game reads from `misc` today. */
const GAME_READ_KEYS: ReadonlySet<string> = new Set([SEAT_LINE_KEYS.name, SEAT_LINE_KEYS.neverDies]);
/** The seat field each `[playermisc]` name line and flag line sets. */
const SEAT_NAME_FIELDS: ReadonlyMap<string, 'name' | 'shortName'> = new Map([
  [SEAT_LINE_KEYS.name, 'name'],
  [SEAT_LINE_KEYS.shortName, 'shortName'],
]);
const SEAT_FLAG_FIELDS: ReadonlyMap<string, 'neverDies'> = new Map([[SEAT_LINE_KEYS.neverDies, 'neverDies']]);
/** The paper kind of each `SPECIAL_ITEM_TYPE_*` code. */
const PAPER_KINDS: ReadonlyMap<number, PaperKind> = new Map(
  Object.entries(PAPER_KIND_CODES).map(([kind, code]) => [code, kind as PaperKind]),
);

const GOALS_SECTION = 'misc_multiplayer_goals';
const GOODS_GOAL_KEY = 'goalwonwhengoods';
const INHABITANTS_GOAL_KEY = 'goalwonwheninhabitants';

/** The integers `tokens` hold, or undefined when one of them is none. */
function integers(tokens: readonly string[]): number[] | undefined {
  const numbers = tokens.map((token) =>
    /^-?\d+$/.test(token.trim()) ? Number.parseInt(token, 10) : Number.NaN,
  );
  return numbers.some(Number.isNaN) ? undefined : numbers;
}

/** Keeps a row the typed form cannot hold: `section` and `key` say where it lowers back to. */
type Keep = (
  reason: UnparsedReason,
  section: string,
  key: string,
  values: readonly (number | string)[],
  /** How many typed rows of the row's list stand before it, where the game reads the list's order. */
  at?: number,
) => void;

/**
 * The roster half of a script document: its seats with their names and flags, the lobby table, the
 * match goals, the start relations and their locks, the starting papers, permissions and weather. A
 * row the typed form cannot hold goes to `unparsed` with the section it lowers back to, its numbers
 * as decimal tokens in the source's order; a `misc` line no field is made of goes there as written.
 */
export function liftRoster(context: RosterContext, script: MapScript): Roster {
  const { names, tally } = context;
  const kept: RawSection[] = [];
  const unread: RawSection[] = [];
  const keep: Keep = (reason, section, key, values, at) => {
    kept.push({ section, key, values: values.map(String), ...(at === undefined ? {} : { at }) });
    tally.unparsed(reason);
  };

  const seats = new Map<number, SeatEntry>();
  for (const { player, type, tribeId, colorId } of script.players) {
    const tribe = names.placedTribe.typed(tribeId)?.slug;
    const colour = PLAYER_COLOR_NAMES[colorId];
    const row = [player, PLAYER_TYPE_CODES[type], tribeId, colorId];
    if (!isSeat(player)) keep('seatPastSeats', 'playerdata', 'player', row);
    else if (tribe === undefined || colour === undefined)
      keep('nameWithoutRecord', 'playerdata', 'player', row);
    else if (!seats.has(player))
      seats.set(player, { seat: player, type: SEAT_CONTROLS[type], tribe, colour });
    else tally.dropped('repeatedRow');
  }

  const locks = new Map<string, ScriptDocument['relationLocks'][number]>();
  const lock = (kind: LockKind, key: string, first: number, second: number): void => {
    const [a, b] = first < second ? [first, second] : [second, first];
    if (!isSeat(a) || !isSeat(b)) keep('seatPastSeats', 'playermisc', key, [first, second]);
    else if (a === b) keep('pairOfOneSeat', 'playermisc', key, [first, second]);
    else if (locks.has(`${kind}:${a}:${b}`)) tally.dropped('repeatedRow');
    else locks.set(`${kind}:${a}:${b}`, { kind, a, b });
  };
  for (const { kind, a, b } of script.relationFlags) lock(kind, LOCK_LINE_KEYS[kind], a, b);

  for (const line of script.misc) {
    const left = seatLine(context, line, seats, lock);
    if (left !== undefined) (isGameRead(line) ? kept : unread).push(left);
  }

  const relations = new Map<string, ScriptDocument['relations'][number]>();
  for (const { from, to, state } of script.diplomacy) {
    if (!isSeat(from) || !isSeat(to))
      keep('seatPastSeats', 'playerdata', 'diplomacy', [from, to, stanceCode(state)]);
    else if (from === to) keep('pairOfOneSeat', 'playerdata', 'diplomacy', [from, to, stanceCode(state)]);
    else {
      // A pair written again takes the later stance, as the world build reads it.
      if (relations.has(`${from}:${to}`)) tally.dropped('repeatedRow');
      relations.set(`${from}:${to}`, { from, to, stance: state });
    }
  }

  const goals = liftGoals(names, script.multiplayerGoals ?? [], keep);
  const start = liftStart(names, script, keep);
  const lobby = script.multiplayer === undefined ? undefined : liftLobby(context, script.multiplayer);
  return {
    seats: [...seats.values()],
    ...(lobby === undefined ? {} : { lobby }),
    ...(goals.length === 0 ? {} : { goals }),
    relations: [...relations.values()],
    relationLocks: [...locks.values()],
    start,
    kept,
    unread,
  };
}

/** The `[misc_multiplayer_goals]` rows whose goods the content has and whose counts start at 1. */
function liftGoals(
  names: ScriptNames,
  rows: NonNullable<MapScript['multiplayerGoals']>,
  keep: Keep,
): MatchGoal[] {
  const goals: MatchGoal[] = [];
  for (const goal of rows) {
    if (goal.kind === 'goods') {
      const goods = goal.goods.map(({ good, amount }) => ({ good: names.good.typed(good)?.slug, amount }));
      const typed = goods.flatMap(({ good, amount }) =>
        good === undefined || !isAmount(amount) ? [] : [{ good, amount }],
      );
      const numbers = goal.goods.flatMap(({ good, amount }) => [good, amount]);
      if (typed.length === goods.length) goals.push({ kind: 'goods', goods: typed });
      else if (goods.some(({ good }) => good === undefined))
        keep('nameWithoutRecord', GOALS_SECTION, GOODS_GOAL_KEY, numbers, goals.length);
      else keep('valueOutOfRange', GOALS_SECTION, GOODS_GOAL_KEY, numbers, goals.length);
    } else if (goal.kind === 'inhabitants') {
      if (isAmount(goal.count)) goals.push(goal);
      else
        keep(
          'valueOutOfRange',
          GOALS_SECTION,
          INHABITANTS_GOAL_KEY,
          [goal.count, goal.soldiers ? 1 : 0],
          goals.length,
        );
    } else goals.push(goal);
  }
  return goals;
}

/** What the seats start with: the `[specialItems]` papers, the `[allowedthings]` permissions and the
 *  `[misc_weather]` rectangles. */
function liftStart(names: ScriptNames, script: MapScript, keep: Keep): ScriptDocument['start'] {
  const papers: Paper[] = [];
  for (const { player, kind, param } of script.specialItems) {
    const row = [player, kind, param];
    const paper = isSeat(player) ? liftPaper(names, player, kind, param) : 'seatPastSeats';
    if (typeof paper === 'string') keep(paper, 'specialitems', 'add', row, papers.length);
    else papers.push(paper);
  }

  const permissions: ScriptDocument['start']['permissions'] = [];
  for (const { player, tribe, kind: rowKind, typeId, allowed } of script.permissions ?? []) {
    const kind = PERMISSION_KIND_OF[rowKind];
    const table = { job: names.job, houseType: names.houseType, good: names.good }[kind];
    const tribeSlug = names.placedTribe.typed(tribe)?.slug;
    const name = table.typed(typeId)?.slug;
    const key = `${allowed ? 'allow' : 'forbid'}${rowKind}`;
    const row = [player, tribe, typeId];
    if (!isSeat(player)) keep('seatPastSeats', 'allowedthings', key, row, permissions.length);
    else if (tribeSlug === undefined || name === undefined)
      keep('nameWithoutRecord', 'allowedthings', key, row, permissions.length);
    else permissions.push({ seat: player, tribe: tribeSlug, kind, name, allowed });
  }

  const weather: ScriptDocument['start']['weather'] = [];
  for (const row of script.weather) {
    const { min, max, density } = row;
    const corners = [min.hx, min.hy, max.hx, max.hy];
    const fits =
      corners.every(isInt32) &&
      Number.isInteger(density) &&
      density >= 0 &&
      density <= MAP_WEATHER_DENSITY_FULL;
    if (fits) weather.push(row);
    else
      keep(
        'valueOutOfRange',
        'misc_weather',
        `set${row.weather}rectangle`,
        [...corners, density],
        weather.length,
      );
  }
  withinCap(papers.length, MAX_LIST_ENTRIES, 'the starting papers');
  withinCap(permissions.length, MAX_LONG_LIST_ENTRIES, 'the permissions');
  withinCap(weather.length, MAX_LIST_ENTRIES, 'the weather rectangles');
  return { papers, permissions, weather };
}

/** The paper a `[specialItems]` row of a seat adds, with the house, job or good its kind names by its
 *  parameter; why it stays a line when the paper names a record the content lacks, or its kind is none
 *  or names nothing yet carries a parameter. */
function liftPaper(
  names: ScriptNames,
  seat: number,
  code: number,
  param: number,
): Paper | 'nameWithoutRecord' | 'valueOutOfRange' {
  const kind = PAPER_KINDS.get(code);
  if (kind === undefined) return 'valueOutOfRange';
  const named = kind !== 'indulgence' && kind !== 'placeAny';
  if (named !== (param !== MAP_SPECIAL_ITEM_NO_PARAM)) return 'valueOutOfRange';
  const slug = (table: NameTable) => table.typed(param)?.slug;
  switch (kind) {
    case 'indulgence':
    case 'placeAny':
      return { seat, kind };
    case 'placeHouse':
    case 'placeStockedHouse':
    case 'buildPermit': {
      const house = slug(names.houseType);
      return house === undefined ? 'nameWithoutRecord' : { seat, kind, house };
    }
    case 'learnPermit': {
      const job = slug(names.job);
      return job === undefined ? 'nameWithoutRecord' : { seat, kind, job };
    }
    case 'producePermit': {
      const good = slug(names.good);
      return good === undefined ? 'nameWithoutRecord' : { seat, kind, good };
    }
  }
}

/**
 * Reads one `misc` line: a seat's name, short name or flag, a first-sighting lock, or a line nothing
 * is made of, which comes back to be kept as written. A name line of a seat the roster lacks is
 * dropped, as the game skips it, and of two name lines for one seat the first counts.
 */
function seatLine(
  context: RosterContext,
  line: MapSectionLine,
  seats: Map<number, SeatEntry>,
  lock: (kind: LockKind, key: string, a: number, b: number) => void,
): RawSection | undefined {
  const numbers = MAP_SEAT_LINE_SECTIONS.has(line.section) ? integers(line.values) : undefined;
  if (numbers !== undefined && seatLineRead(context, line.key, numbers, seats, lock)) return undefined;
  context.tally.unparsed('undecodedLine');
  return { section: line.section, key: line.key, values: cutTokens(line.values, context.tally) };
}

/** Whether the game reads `line` where it stands, though no field is made of it: its readers take a
 *  seat line's first numbers and pass over what follows. */
function isGameRead(line: MapSectionLine): boolean {
  return MAP_SEAT_LINE_SECTIONS.has(line.section) && GAME_READ_KEYS.has(line.key);
}

/** Whether the seat line `key` with `numbers` was read into the seats or the locks, or dropped. */
function seatLineRead(
  { tally, texts }: RosterContext,
  key: string,
  numbers: readonly number[],
  seats: Map<number, SeatEntry>,
  lock: (kind: LockKind, key: string, a: number, b: number) => void,
): boolean {
  const [seat, second] = numbers;
  const pair = seat !== undefined && second !== undefined && numbers.length === 2;
  if (key === FIRST_SEEN_KEY) {
    if (pair) lock('noFirstSeenMessage', key, seat, second);
    return pair;
  }
  const nameField = SEAT_NAME_FIELDS.get(key);
  if (nameField !== undefined) {
    if (!pair) return false;
    const entry = seats.get(seat);
    const text = TextId.safeParse(`t${second}`).data;
    if (entry === undefined) tally.dropped('nameOfUnlistedSeat');
    else if (entry[nameField] !== undefined) tally.dropped('repeatedRow');
    else if (text === undefined) return false;
    else {
      seats.set(seat, { ...entry, [nameField]: text });
      texts(text);
    }
    return true;
  }
  const flagField = SEAT_FLAG_FIELDS.get(key);
  // The game reads the first seat of a `playerneverdies` line and passes over what follows.
  const flaggedSeats = flagField === 'neverDies' ? numbers.slice(0, 1) : numbers;
  if (
    flagField === undefined ||
    flaggedSeats.length === 0 ||
    flaggedSeats.some((flagged) => !seats.has(flagged))
  )
    return false;
  for (const flagged of flaggedSeats) {
    const entry = seats.get(flagged);
    if (entry !== undefined) seats.set(flagged, { ...entry, [flagField]: true });
  }
  return true;
}

/** The `[multiplayer]` table. A row for a seat past 15 goes to the table's own `unparsed`, before the
 *  lines nothing reads. */
function liftLobby(
  { tally }: RosterContext,
  table: NonNullable<MapScript['multiplayer']>,
): NonNullable<ScriptDocument['lobby']> {
  const unread: RawSection[] = table.other.map(({ key, values }) => ({
    section: 'multiplayer',
    key,
    values: cutTokens(values, tally),
  }));
  tally.unparsed('undecodedLine', unread.length);
  const kept: RawSection[] = [];
  const offers: NonNullable<ScriptDocument['lobby']>['offers'] = [];
  for (const { player, allowed } of table.slotOptions) {
    if (!isSeat(player)) {
      const codes = allowed.map((type) => PLAYER_TYPE_CODES[type]);
      kept.push({ section: 'multiplayer', key: 'playeroption', values: [player, ...codes].map(String) });
      tally.unparsed('seatPastSeats');
    } else if (offers.some((offer) => offer.seat === player)) tally.dropped('repeatedRow');
    else offers.push({ seat: player, allowed: [...new Set(allowed.map((type) => SEAT_CONTROLS[type]))] });
  }
  const hidden = [...new Set(table.hiddenSlots.filter(isSeat))];
  const pastSeats = table.hiddenSlots.filter((seat) => !isSeat(seat));
  if (pastSeats.length > 0) {
    kept.push({
      section: 'multiplayer',
      key: 'playerhideinmenu',
      values: cutTokens(pastSeats.map(String), tally),
    });
    tally.unparsed('seatPastSeats');
  }
  const unparsed = keptLines(kept, unread, tally, 'the kept lines of the lobby table');
  return { offers, hidden, fixedColours: table.fixedColors === true, unparsed };
}
