import {
  MAP_SEAT_LINE_SECTIONS,
  MAP_SPECIAL_ITEM_NO_PARAM,
  MAP_WEATHER_DENSITY_FULL,
  type MapScript,
  type MapSectionLine,
  PLAYER_COLOR_NAMES,
} from '@open-northland/data';
import {
  type Ban,
  FIRST_SEEN_KEY,
  MAX_LIST_ENTRIES,
  MAX_LONG_LIST_ENTRIES,
  PAPER_KIND_CODES,
  type Paper,
  type PaperKind,
  RELATION_FLAG_ROW_KINDS,
  type ScriptDocument,
  SEAT_LINE_KEYS,
  TextId,
  type VictoryRow,
} from '@open-northland/data/map-format';
import type { NameTable, ScriptNames } from './names.js';

import { type LiftTally, type LostReason, withinCap } from './report.js';
import { isAmount, isInt32, isSeat } from './values.js';

export interface RosterContext {
  readonly names: ScriptNames;
  readonly tally: LiftTally;
  /** Called with every text id a seat's name is. */
  readonly texts: (id: TextId) => void;
}

type Roster = Pick<ScriptDocument, 'seats' | 'lobby' | 'victory' | 'relations' | 'relationFlags' | 'start'>;
type SeatEntry = ScriptDocument['seats'][number];
type SeatControl = SeatEntry['control'];
type FlagKind = ScriptDocument['relationFlags'][number]['kind'];
type PlayerType = MapScript['players'][number]['type'];
type RowFlagKind = MapScript['relationFlags'][number]['kind'];

const SEAT_CONTROLS = { none: 'none', human: 'human', ai: 'computer' } as const satisfies Record<
  PlayerType,
  SeatControl
>;
/** The flag of a pair each relation flag row is stored as. */
const FLAG_KINDS = Object.fromEntries(
  Object.entries(RELATION_FLAG_ROW_KINDS).map(([kind, row]) => [row, kind]),
) as Readonly<Record<RowFlagKind, FlagKind>>;
/** The seat field each `[playermisc]` name line sets. */
const SEAT_NAME_FIELDS: ReadonlyMap<string, 'name' | 'shortName'> = new Map([
  [SEAT_LINE_KEYS.name, 'name'],
  [SEAT_LINE_KEYS.shortName, 'shortName'],
]);
/** The paper kind of each `SPECIAL_ITEM_TYPE_*` code. */
const PAPER_KINDS: ReadonlyMap<number, PaperKind> = new Map(
  Object.entries(PAPER_KIND_CODES).map(([kind, code]) => [code, kind as PaperKind]),
);

/** How many tokens a seat's name line is read by: the seat and the text. */
const NAME_LINE_TOKENS = 2;

/** The integers `tokens` hold, or undefined when one of them is none. */
function integers(tokens: readonly string[]): number[] | undefined {
  const numbers = tokens.map((token) =>
    /^-?\d+$/.test(token.trim()) ? Number.parseInt(token, 10) : Number.NaN,
  );
  return numbers.some(Number.isNaN) ? undefined : numbers;
}

/**
 * The roster half of a script document: its seats with their names and flags, the lobby table, the
 * victory table, the start relations and their flags, the starting papers, bans and weather. A row the
 * typed form cannot hold is left out and counted: as lost where the game reads it, as dropped where
 * the game does nothing with it, a `misc` line no field is made of among them.
 */
export function liftRoster(context: RosterContext, script: MapScript): Roster {
  const { names, tally } = context;

  const seats = new Map<number, SeatEntry>();
  for (const { player, type, tribeId, colorId } of script.players) {
    const tribe = names.placedTribe.typed(tribeId)?.slug;
    const color = PLAYER_COLOR_NAMES[colorId];
    if (!isSeat(player)) tally.lost('seatPastSeats');
    else if (tribe === undefined || color === undefined) tally.lost('nameWithoutRecord');
    else if (!seats.has(player))
      seats.set(player, { seat: player, control: SEAT_CONTROLS[type], tribe, color });
    else tally.dropped('repeatedRow');
  }

  const flags = new Map<string, ScriptDocument['relationFlags'][number]>();
  const flag = (kind: FlagKind, first: number, second: number): void => {
    const [a, b] = first < second ? [first, second] : [second, first];
    if (!isSeat(a) || !isSeat(b)) tally.dropped('relationOfNoSeat');
    else if (a === b) tally.dropped('pairOfOneSeat');
    else if (flags.has(`${kind}:${a}:${b}`)) tally.dropped('repeatedRow');
    else flags.set(`${kind}:${a}:${b}`, { kind, a, b });
  };
  for (const { kind, a, b } of script.relationFlags) flag(FLAG_KINDS[kind], a, b);

  for (const line of script.misc) seatLine(context, line, seats, flag);

  const relations = new Map<string, ScriptDocument['relations'][number]>();
  for (const { from, to, state } of script.diplomacy) {
    // The game keeps a stance between two seats and ignores a row naming any other player.
    if (!isSeat(from) || !isSeat(to)) tally.dropped('relationOfNoSeat');
    else if (from === to) tally.dropped('pairOfOneSeat');
    else {
      // A pair written again takes the later stance, as the world build reads it.
      if (relations.has(`${from}:${to}`)) tally.dropped('repeatedRow');
      relations.set(`${from}:${to}`, { from, to, stance: state });
    }
  }

  const victory = liftVictory(context, script.multiplayerGoals ?? []);
  const start = liftStart(context, script);
  const lobby = script.multiplayer === undefined ? undefined : liftLobby(context, script.multiplayer);
  return {
    seats: [...seats.values()],
    ...(lobby === undefined ? {} : { lobby }),
    victory,
    relations: [...relations.values()],
    relationFlags: [...flags.values()],
    start,
  };
}

/** The `[misc_multiplayer_goals]` rows whose goods the content has and whose counts start at 1; a
 *  goods row names one good at least. */
function liftVictory(
  { names, tally }: RosterContext,
  rows: NonNullable<MapScript['multiplayerGoals']>,
): VictoryRow[] {
  const victory: VictoryRow[] = [];
  for (const goal of rows) {
    if (goal.kind === 'goods' && goal.goods.length === 0) tally.lost('goalOfNoGoods');
    else if (goal.kind === 'goods') {
      const goods = goal.goods.map(({ good, amount }) => ({ good: names.good.typed(good)?.slug, amount }));
      const typed = goods.flatMap(({ good, amount }) =>
        good === undefined || !isAmount(amount) ? [] : [{ good, amount }],
      );
      if (typed.length === goods.length) victory.push({ kind: 'goods', goods: typed });
      else tally.lost(goods.some(({ good }) => good === undefined) ? 'nameWithoutRecord' : 'valueOutOfRange');
    } else if (goal.kind === 'inhabitants') {
      if (!isAmount(goal.count)) tally.lost('valueOutOfRange');
      else
        victory.push({
          kind: 'inhabitants',
          count: goal.count,
          ...(goal.soldiers ? { soldiers: true } : {}),
        });
    } else victory.push({ kind: goal.kind === 'wonByMission' ? 'wonByRule' : 'lostByRule' });
  }
  return victory;
}

/** What the seats start with: the `[specialItems]` papers, the `[allowedthings]` bans and the
 *  `[misc_weather]` rectangles. */
function liftStart({ names, tally }: RosterContext, script: MapScript): ScriptDocument['start'] {
  const papers: Paper[] = [];
  for (const { player, kind, param } of script.specialItems) {
    const paper = isSeat(player) ? liftPaper(names, player, kind, param) : 'seatPastSeats';
    if (typeof paper === 'string') tally.lost(paper);
    else papers.push(paper);
  }

  const bans: Ban[] = [];
  for (const { player, tribe, kind, typeId, allowed } of script.permissions ?? []) {
    const tribeSlug = names.placedTribe.typed(tribe)?.slug;
    const subject = (table: NameTable) => table.typed(typeId)?.slug;
    if (!isSeat(player)) tally.lost('seatPastSeats');
    else if (allowed) tally.lost('allowRow');
    else if (tribeSlug === undefined) tally.lost('nameWithoutRecord');
    else {
      const whose = { seat: player, tribe: tribeSlug };
      const table = { job: names.job, house: names.houseType, good: names.good }[kind];
      const job = kind === 'job' ? subject(names.job) : undefined;
      const houseType = kind === 'house' ? subject(names.houseType) : undefined;
      const good = kind === 'good' ? subject(names.good) : undefined;
      if (job !== undefined) bans.push({ ...whose, kind: 'job', job });
      else if (houseType !== undefined) bans.push({ ...whose, kind: 'houseType', houseType });
      else if (good !== undefined) bans.push({ ...whose, kind: 'good', good });
      // A record no slug leads back to is still banned in the game, so its ban is a loss.
      else if (table.recorded(typeId)) tally.lost('nameUnfaithful');
      else tally.dropped('banOfNothing');
    }
  }

  const weather: ScriptDocument['start']['weather'] = [];
  for (const { weather: kind, min, max, density } of script.weather) {
    const fits =
      [min.hx, min.hy, max.hx, max.hy].every(isInt32) &&
      Number.isInteger(density) &&
      density >= 0 &&
      density <= MAP_WEATHER_DENSITY_FULL;
    if (fits) weather.push({ kind, min, max, density });
    else tally.lost('valueOutOfRange');
  }
  withinCap(papers.length, MAX_LIST_ENTRIES, 'the starting papers');
  withinCap(bans.length, MAX_LONG_LIST_ENTRIES, 'the bans');
  withinCap(weather.length, MAX_LIST_ENTRIES, 'the weather rectangles');
  return { papers, bans, weather };
}

/** The paper a `[specialItems]` row of a seat adds, with the house type, job or good its kind names by
 *  its parameter; why it is lost when the paper names a record the content lacks, or its kind is none
 *  or names nothing yet carries a parameter. */
function liftPaper(
  names: ScriptNames,
  seat: number,
  code: number,
  param: number,
): Paper | Extract<LostReason, 'nameWithoutRecord' | 'valueOutOfRange'> {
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
      const houseType = slug(names.houseType);
      return houseType === undefined ? 'nameWithoutRecord' : { seat, kind, houseType };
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
 * Reads one `misc` line: a seat's name, short name or flag, a first-sighting flag of a pair, or a line
 * nothing is made of, which is left out and counted. A name or flag line of a seat the roster lacks is
 * dropped, as the game skips it, and of two name lines for one seat the first counts.
 */
function seatLine(
  { tally, texts }: RosterContext,
  line: MapSectionLine,
  seats: Map<number, SeatEntry>,
  flag: (kind: FlagKind, a: number, b: number) => void,
): void {
  const read = MAP_SEAT_LINE_SECTIONS.has(line.section);
  // A name or flag line is read by its first tokens, and what follows them is passed over.
  const first = (count: number) => (read ? integers(line.values.slice(0, count)) : undefined);
  const nameField = SEAT_NAME_FIELDS.get(line.key);
  const [seat, second] = first(nameField === undefined ? line.values.length : NAME_LINE_TOKENS) ?? [];
  const [flagged] = first(1) ?? [];
  if (line.key === FIRST_SEEN_KEY && seat !== undefined && second !== undefined && line.values.length === 2)
    flag('firstMeetingSilent', seat, second);
  else if (nameField !== undefined && seat !== undefined && second !== undefined) {
    const entry = seats.get(seat);
    const text = TextId.safeParse(`t${second}`).data;
    if (entry === undefined) tally.dropped('nameOfUnlistedSeat');
    else if (entry[nameField] !== undefined) tally.dropped('repeatedRow');
    else if (text === undefined) tally.lost('valueOutOfRange');
    else {
      seats.set(seat, { ...entry, [nameField]: text });
      texts(text);
    }
  } else if (line.key === SEAT_LINE_KEYS.neverDies && flagged !== undefined) {
    const entry = seats.get(flagged);
    if (entry === undefined) tally.dropped('flagOfUnlistedSeat');
    else seats.set(flagged, { ...entry, neverDies: true });
  } else tally.dropped('undecodedLine');
}

/** The `[multiplayer]` table. A row for a seat past 15 is lost; a line nothing reads is left out. */
function liftLobby(
  { tally }: RosterContext,
  table: NonNullable<MapScript['multiplayer']>,
): NonNullable<ScriptDocument['lobby']> {
  tally.dropped('undecodedLine', table.other.length);
  const offers: NonNullable<ScriptDocument['lobby']>['offers'] = [];
  for (const { player, allowed } of table.slotOptions) {
    if (!isSeat(player)) tally.lost('seatPastSeats');
    else if (offers.some((offer) => offer.seat === player)) tally.dropped('repeatedRow');
    else offers.push({ seat: player, allowed: [...new Set(allowed.map((type) => SEAT_CONTROLS[type]))] });
  }
  const hidden = [...new Set(table.hiddenSlots.filter(isSeat))];
  tally.lost('seatPastSeats', table.hiddenSlots.filter((seat) => !isSeat(seat)).length);
  return {
    offers,
    ...(hidden.length === 0 ? {} : { hidden }),
    ...(table.fixedColors === true ? { fixedColors: true } : {}),
  };
}
