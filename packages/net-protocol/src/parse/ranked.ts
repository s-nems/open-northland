import type { DuelCause } from '@open-northland/sim';
import {
  MAX_NICK_LENGTH,
  MAX_RANKED_ID_LENGTH,
  MAX_RANKED_MAPS,
  MAX_RANKED_NATIONS,
  MAX_RANKED_SPEEDS,
  MAX_SPEED,
  MAX_TICKET_LENGTH,
  MAX_WORLD_ID_LENGTH,
  RANKED_PLAYERS,
} from '../limits.js';
import type {
  AccountId,
  DuelEnd,
  RankedChange,
  RankedMapChoice,
  RankedPhase,
  RankedPlayerView,
  RankedReason,
  RankedResultState,
  RankedRoomSummary,
  RankedRoomView,
  RankedSeat,
  RankedStake,
  RankedStakes,
} from '../ranked.js';
import {
  asArray,
  asBoolean,
  asCount,
  asInteger,
  asNonNegativeNumber,
  asOneOf,
  asPositiveNumber,
  asRecord,
  asString,
  keysOf,
} from '../untrusted.js';
import { parseRelayReason } from './reason.js';
import { parseSeatIndex, parseTribe } from './seats.js';
import { assertNever, parseLine, parseNick } from './text.js';

const RANKED_PHASES = keysOf<RankedPhase>({
  open: true,
  veto: true,
  setup: true,
  playing: true,
  decided: true,
});
export const RANKED_REASONS = keysOf<RankedReason>({
  map: true,
  defeat: true,
  resigned: true,
  left: true,
  absent: true,
  aborted: true,
  server: true,
  review: true,
});
const DUEL_CAUSES = keysOf<DuelCause>({ map: true, defeat: true });
export const RANKED_RESULT_STATES = keysOf<RankedResultState>({
  rated: true,
  pending: true,
  review: true,
  unrated: true,
});
const OPAQUE_ID = /^[A-Za-z0-9_-]+$/;
const TICKET = /^[A-Za-z0-9_.-]+$/;

/** An account or match id: opaque, and safe in an address. */
export function parseRankedId(value: unknown, at: string): AccountId {
  const id = asString(value, at, MAX_RANKED_ID_LENGTH);
  if (!OPAQUE_ID.test(id)) throw new Error(`${at}: expected url-safe characters`);
  return id;
}

/** The shape alone; what the ticket says and who signed it is the relay's host's to check. */
export function parseTicket(value: unknown, at: string): string {
  const ticket = asString(value, at, MAX_TICKET_LENGTH);
  if (!TICKET.test(ticket)) throw new Error(`${at}: expected base64url text`);
  return ticket;
}

export function parseRankedMapId(value: unknown, at: string): string {
  return parseLine(value, at, MAX_WORLD_ID_LENGTH);
}

export function parseRankedMapChoice(value: unknown, at: string): RankedMapChoice {
  const raw = asRecord(value, at);
  const kind = asOneOf(raw.kind, ['veto', 'map'], `${at}.kind`);
  switch (kind) {
    case 'veto':
      return { kind };
    case 'map':
      return { kind, mapId: parseRankedMapId(raw.mapId, `${at}.mapId`) };
    default:
      return assertNever(kind);
  }
}

/** Distinct nations; a player's own choice names at least one. */
export function parseNations(value: unknown, at: string): readonly number[] {
  return distinct(value, at, MAX_RANKED_NATIONS, parseTribe);
}

export function parseChosenNations(value: unknown, at: string): readonly number[] {
  const nations = parseNations(value, at);
  if (nations.length === 0) throw new Error(`${at}: expected at least one nation`);
  return nations;
}

/** Distinct speeds, at least one; the first is where a new room starts. */
export function parseRankedSpeeds(value: unknown, at: string): readonly [number, ...number[]] {
  const [first, ...rest] = distinct(value, at, MAX_RANKED_SPEEDS, parseSpeed);
  if (first === undefined) throw new Error(`${at}: expected at least one speed`);
  return [first, ...rest];
}

export function parseSpeed(value: unknown, at: string): number {
  return asPositiveNumber(value, at, MAX_SPEED);
}

/** Distinct map ids, none included. */
export function parseRankedMaps(value: unknown, at: string): readonly string[] {
  return distinct(value, at, MAX_RANKED_MAPS, parseRankedMapId);
}

export function parseDuelEnd(value: unknown, at: string): DuelEnd {
  const raw = asRecord(value, at);
  return {
    winner: raw.winner === null ? null : parseSeatIndex(raw.winner, `${at}.winner`),
    by: asOneOf(raw.by, DUEL_CAUSES, `${at}.by`),
  };
}

export function parseRankedRoomView(value: unknown, at: string): RankedRoomView {
  const raw = asRecord(value, at);
  return {
    phase: asOneOf(raw.phase, RANKED_PHASES, `${at}.phase`),
    choice: parseRankedMapChoice(raw.choice, `${at}.choice`),
    rulesRevision: asCount(raw.rulesRevision, `${at}.rulesRevision`),
    mapId: raw.mapId === null ? null : parseRankedMapId(raw.mapId, `${at}.mapId`),
    mapPool: parseRankedMaps(raw.mapPool, `${at}.mapPool`),
    speeds: parseRankedSpeeds(raw.speeds, `${at}.speeds`),
    nationPool: parseNations(raw.nationPool, `${at}.nationPool`),
    vetoes: asCount(raw.vetoes, `${at}.vetoes`),
    endsInMs: raw.endsInMs === null ? null : asNonNegativeNumber(raw.endsInMs, `${at}.endsInMs`),
    players: rankedPair(raw.players, `${at}.players`, parseRankedPlayerView),
    stakes: raw.stakes === null ? null : parseRankedStakes(raw.stakes, `${at}.stakes`),
    setback: raw.setback === null ? null : parseRelayReason(raw.setback, `${at}.setback`),
  };
}

export function parseRankedRoomSummary(value: unknown, at: string): RankedRoomSummary {
  const raw = asRecord(value, at);
  return {
    choice: parseRankedMapChoice(raw.choice, `${at}.choice`),
    mapId: raw.mapId === null ? null : parseRankedMapId(raw.mapId, `${at}.mapId`),
    speed: parseSpeed(raw.speed, `${at}.speed`),
    rating: asInteger(raw.rating, `${at}.rating`),
    account: parseRankedId(raw.account, `${at}.account`),
  };
}

export function parseRankedSeats(value: unknown, at: string): readonly RankedSeat[] {
  return rankedPair(value, at, (entry, place) => {
    const raw = asRecord(entry, place);
    return {
      nick: parseNick(raw.nick, `${place}.nick`),
      seat: parseSeatIndex(raw.seat, `${place}.seat`),
      nation: parseTribe(raw.nation, `${place}.nation`),
    };
  });
}

export function parseRankedChanges(value: unknown, at: string): readonly RankedChange[] {
  return rankedPair(value, at, (entry, place) => {
    const raw = asRecord(entry, place);
    return {
      account: parseRankedId(raw.account, `${place}.account`),
      nick: parseNick(raw.nick, `${place}.nick`),
      before: asInteger(raw.before, `${place}.before`),
      after: asInteger(raw.after, `${place}.after`),
      place: asCount(raw.place, `${place}.place`),
      placeBefore: raw.placeBefore === null ? null : asCount(raw.placeBefore, `${place}.placeBefore`),
    };
  });
}

function parseRankedPlayerView(value: unknown, at: string): RankedPlayerView {
  const raw = asRecord(value, at);
  return {
    nick: parseNick(raw.nick, `${at}.nick`),
    inside: asBoolean(raw.inside, `${at}.inside`),
    gaveUp: asBoolean(raw.gaveUp, `${at}.gaveUp`),
    account: parseRankedId(raw.account, `${at}.account`),
    name: parseLine(raw.name, `${at}.name`, MAX_NICK_LENGTH),
    rating: asInteger(raw.rating, `${at}.rating`),
    games: asCount(raw.games, `${at}.games`),
    won: asCount(raw.won, `${at}.won`),
    lost: asCount(raw.lost, `${at}.lost`),
    ready: asBoolean(raw.ready, `${at}.ready`),
    decided: asBoolean(raw.decided, `${at}.decided`),
    pausesLeft: asCount(raw.pausesLeft, `${at}.pausesLeft`),
    awayLeftMs: asNonNegativeNumber(raw.awayLeftMs, `${at}.awayLeftMs`),
    ...(raw.nations === undefined ? {} : { nations: parseNations(raw.nations, `${at}.nations`) }),
  };
}

export function parseRankedStakes(value: unknown, at: string): RankedStakes {
  const entries = Object.entries(asRecord(value, at));
  if (entries.length > RANKED_PLAYERS) throw new Error(`${at}: more than ${RANKED_PLAYERS} accounts`);
  return Object.fromEntries(
    entries.map(([account, stake]) => [
      parseRankedId(account, at),
      parseRankedStake(stake, `${at}.${account}`),
    ]),
  );
}

function parseRankedStake(value: unknown, at: string): RankedStake {
  const raw = asRecord(value, at);
  return { win: asCount(raw.win, `${at}.win`), loss: asCount(raw.loss, `${at}.loss`) };
}

function rankedPair<T>(value: unknown, at: string, parse: (entry: unknown, at: string) => T): readonly T[] {
  const list = asArray(value, at);
  if (list.length > RANKED_PLAYERS) throw new Error(`${at}: more than ${RANKED_PLAYERS} players`);
  return list.map((entry, i) => parse(entry, `${at}[${i}]`));
}

function distinct<T>(
  value: unknown,
  at: string,
  max: number,
  parse: (entry: unknown, at: string) => T,
): readonly T[] {
  const list = asArray(value, at);
  if (list.length > max) throw new Error(`${at}: more than ${max} entries`);
  const parsed = list.map((entry, i) => parse(entry, `${at}[${i}]`));
  if (new Set(parsed).size !== parsed.length) throw new Error(`${at}: an entry named twice`);
  return parsed;
}
