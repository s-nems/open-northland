import {
  MAX_HALL_CHAT_LINES,
  MAX_ONLINE_PLAYERS,
  MAX_RANKED_MAPS,
  MAX_RECENT_PLAYERS,
  MAX_REMOTE_ROOMS,
  RANKED_PLAYERS,
} from '../limits.js';
import type { RemoteRoom, RoomSummary } from '../messages.js';
import {
  parseNations,
  parseRankedId,
  parseRankedMapId,
  parseRankedSpeeds,
  parseRankedStakes,
  parseSpeed,
  RANKED_REASONS,
} from '../parse/ranked.js';
import { parsePeace, parseRelayId, parseRemoteRoom, parseRoomSummary } from '../parse/room.js';
import { parseSeatIndex, parseTribe } from '../parse/seats.js';
import { parseHallChatLine, parseOnlinePlayer, parseRecentPlayer } from '../parse/server.js';
import { asTimestamp, parseLine, parseNick } from '../parse/text.js';
import { asArray, asBoolean, asCount, asInteger, asOneOf, asRecord, asString, keysOf } from '../untrusted.js';
import {
  MAX_HALL_ACCOUNTS,
  MAX_LIVE_MATCHES,
  MAX_OFFICIAL_MEMBERS,
  MAX_OFFICIAL_RELAYS,
  MAX_OFFICIAL_ROOMS,
  MAX_SEASON_NAME_LENGTH,
  MAX_SYNC_CHAT_LINES,
  MAX_SYNC_CURSOR_LENGTH,
  type OfficialChange,
  type OfficialChatLine,
  type OfficialMap,
  type OfficialMatchPlayer,
  type OfficialMatchResult,
  type OfficialMatchStart,
  type OfficialName,
  type OfficialOutcome,
  type OfficialPlayer,
  type OfficialResultAnswer,
  type OfficialSettings,
  type OfficialStakesAnswer,
  type OfficialStakesRequest,
  type OfficialStanding,
  type OfficialSyncAnswer,
  type OfficialSyncRequest,
  type OfficialVisit,
  type RemotePlayers,
  type ToldPlayers,
} from './bodies.js';

/** Both directions of the link, strict like the wire's: a value out of its bounds refuses the whole body, but for
 *  a room of another relay. A field this build does not know is left out, so one side can be deployed before the
 *  other. */

const PUBLIC_KEY = /^[A-Za-z0-9_-]{43}$/;
const CURSOR = /^[A-Za-z0-9_.:-]+$/;
const RESULT_STATES = keysOf<OfficialResultAnswer['state']>({ rated: true, review: true, unrated: true });

/** A raw Ed25519 public key in base64url. */
export function parseOfficialKey(value: unknown, at: string): string {
  if (typeof value !== 'string' || !PUBLIC_KEY.test(value))
    throw new Error(`${at}: expected 32 bytes in base64url`);
  return value;
}

export function parseSyncRequest(value: unknown): OfficialSyncRequest {
  const raw = asRecord(value, 'sync');
  return {
    rooms: list(raw.rooms, 'sync.rooms', MAX_OFFICIAL_ROOMS, parseOwnRoom),
    players: raw.players === null ? null : parsePlayers(raw.players, 'sync.players', parsePlayer),
    playersHeard: raw.playersHeard === null ? null : parseCursor(raw.playersHeard, 'sync.playersHeard'),
    chat: list(raw.chat, 'sync.chat', MAX_SYNC_CHAT_LINES, parseOfficialChatLine),
    accounts: list(raw.accounts, 'sync.accounts', MAX_HALL_ACCOUNTS, parseRankedId),
    cursor: raw.cursor === null ? null : parseCursor(raw.cursor, 'sync.cursor'),
    live: list(raw.live, 'sync.live', MAX_LIVE_MATCHES, parseRankedId),
  };
}

export function parseSyncAnswer(value: unknown): OfficialSyncAnswer {
  const raw = asRecord(value, 'sync');
  return {
    settings: raw.settings === null ? null : parseOfficialSettings(raw.settings, 'sync.settings'),
    season: raw.season === null ? null : parseSeason(raw.season, 'sync.season'),
    ticketKey: raw.ticketKey === null ? null : parseOfficialKey(raw.ticketKey, 'sync.ticketKey'),
    unheard: list(raw.unheard, 'sync.unheard', MAX_OFFICIAL_RELAYS, parseRelayId),
    rooms: list(raw.rooms, 'sync.rooms', MAX_REMOTE_ROOMS, roomElsewhere).filter((room) => room !== null),
    players: raw.players === null ? null : parsePlayers(raw.players, 'sync.players', parseRemotePlayer),
    playersHeard: raw.playersHeard === null ? null : parseCursor(raw.playersHeard, 'sync.playersHeard'),
    chat: list(raw.chat, 'sync.chat', MAX_HALL_CHAT_LINES, (entry, at) => ({
      ...parseOfficialChatLine(entry, at),
      relay: parseRelayId(asRecord(entry, at).relay, `${at}.relay`),
    })),
    names: list(raw.names, 'sync.names', MAX_HALL_ACCOUNTS, parseName),
    run: parseRankedId(raw.run, 'sync.run'),
    cursor: parseCursor(raw.cursor, 'sync.cursor'),
  };
}

export function parseStakesRequest(value: unknown): OfficialStakesRequest {
  const raw = asRecord(value, 'stakes');
  const accounts = list(raw.accounts, 'stakes.accounts', RANKED_PLAYERS, parseRankedId);
  if (accounts.length === 0 || new Set(accounts).size < accounts.length)
    throw new Error('stakes.accounts: expected one account or two different ones');
  return { accounts };
}

export function parseStakesAnswer(value: unknown): OfficialStakesAnswer {
  const raw = asRecord(value, 'stakes');
  const standings = Object.entries(asRecord(raw.standings, 'stakes.standings'));
  if (standings.length > RANKED_PLAYERS) throw new Error('stakes.standings: too many accounts');
  return {
    stakes: raw.stakes === null ? null : parseRankedStakes(raw.stakes, 'stakes.stakes'),
    standings: Object.fromEntries(
      standings.map(([account, standing]) => [
        parseRankedId(account, 'stakes.standings'),
        parseStanding(standing, `stakes.standings.${account}`),
      ]),
    ),
  };
}

export function parseMatchStart(value: unknown): OfficialMatchStart {
  const raw = asRecord(value, 'match');
  const [first, second] = pair(raw.players, 'match.players', parseMatchPlayer);
  if (first.account === second.account || first.seat === second.seat)
    throw new Error('match.players: two different accounts play on two different seats');
  return {
    map: parseRankedMapId(raw.map, 'match.map'),
    speed: parseSpeed(raw.speed, 'match.speed'),
    players: [first, second],
    at: parseTime(raw.at, 'match.at'),
    sentAt: parseTime(raw.sentAt, 'match.sentAt'),
  };
}

export function parseMatchResult(value: unknown): OfficialMatchResult {
  const raw = asRecord(value, 'result');
  return {
    outcome: parseOutcome(raw.outcome, 'result.outcome'),
    endedAt: parseTime(raw.endedAt, 'result.endedAt'),
    sentAt: parseTime(raw.sentAt, 'result.sentAt'),
  };
}

export function parseResultAnswer(value: unknown): OfficialResultAnswer {
  const raw = asRecord(value, 'result');
  return {
    state: asOneOf(raw.state, RESULT_STATES, 'result.state'),
    changes: list(raw.changes, 'result.changes', RANKED_PLAYERS, parseChange),
  };
}

/** Also the relay's own reader of the lines it kept. */
export function parseOfficialChatLine(value: unknown, at: string): OfficialChatLine {
  const raw = asRecord(value, at);
  const { relay: _relay, ...line } = parseHallChatLine(raw, at);
  if (line.from === null && raw.account !== undefined)
    throw new Error(`${at}.account: a deleted account is not named`);
  return {
    id: parseRankedId(raw.id, `${at}.id`),
    ...line,
    ...(raw.account === undefined ? {} : { account: parseRankedId(raw.account, `${at}.account`) }),
  };
}

function parseName(value: unknown, at: string): OfficialName {
  const raw = asRecord(value, at);
  return {
    account: parseRankedId(raw.account, `${at}.account`),
    name: raw.name === null ? null : parseNick(raw.name, `${at}.name`),
  };
}

/** Null for a room this build cannot read, such as one of a newer relay. The halls do without it, as refusing the
 *  answer would close the ranked games here for as long as that room is open. */
function roomElsewhere(value: unknown, at: string): RemoteRoom | null {
  try {
    return parseRemoteRoom(value, at);
  } catch {
    return null;
  }
}

function parseOwnRoom(value: unknown, at: string): RoomSummary {
  const room = parseRoomSummary(value, at);
  if (room.members.length > MAX_OFFICIAL_MEMBERS)
    throw new Error(`${at}.members: more than ${MAX_OFFICIAL_MEMBERS} entries`);
  return room;
}

function parsePlayers<Player extends OfficialPlayer>(
  value: unknown,
  at: string,
  parseOnline: (value: unknown, at: string) => Player,
): ToldPlayers & { readonly online: readonly Player[] } {
  const raw = asRecord(value, at);
  return {
    revision: parseCursor(raw.revision, `${at}.revision`),
    online: list(raw.online, `${at}.online`, MAX_ONLINE_PLAYERS, parseOnline),
    recent: list(raw.recent, `${at}.recent`, MAX_RECENT_PLAYERS, parseVisit),
  };
}

function parseRemotePlayer(value: unknown, at: string): RemotePlayers['online'][number] {
  return { ...parsePlayer(value, at), relay: parseRelayId(asRecord(value, at).relay, `${at}.relay`) };
}

function parsePlayer(value: unknown, at: string): OfficialPlayer {
  const { relay: _relay, ...player } = parseOnlinePlayer(value, at);
  return { ...player, ...parseAccount(value, at) };
}

function parseVisit(value: unknown, at: string): OfficialVisit {
  return { ...parseRecentPlayer(value, at), ...parseAccount(value, at) };
}

function parseAccount(value: unknown, at: string): Pick<OfficialPlayer, 'account'> {
  const { account } = asRecord(value, at);
  return account === undefined ? {} : { account: parseRankedId(account, `${at}.account`) };
}

export function parseOfficialSettings(value: unknown, at: string): OfficialSettings {
  const raw = asRecord(value, at);
  const pool = list(raw.pool, `${at}.pool`, MAX_RANKED_MAPS, parseMap);
  if (pool.length === 0) throw new Error(`${at}.pool: empty`);
  return {
    accepting: asBoolean(raw.accepting, `${at}.accepting`),
    closesAt: raw.closesAt === null ? null : asTimestamp(raw.closesAt, `${at}.closesAt`),
    pool,
    nations: parseNations(raw.nations, `${at}.nations`),
    vetoes: asCount(raw.vetoes, `${at}.vetoes`),
    speeds: parseRankedSpeeds(raw.speeds, `${at}.speeds`),
  };
}

function parseMap(value: unknown, at: string): OfficialMap {
  const raw = asRecord(value, at);
  const pairs = asArray(raw.pairs, `${at}.pairs`).map((entry, i) =>
    pair(entry, `${at}.pairs[${i}]`, parseSeatIndex),
  );
  if (pairs.length === 0) throw new Error(`${at}.pairs: empty`);
  return {
    mapId: parseRankedMapId(raw.mapId, `${at}.mapId`),
    pairs,
    peace: raw.peace === null ? null : parsePeace(raw.peace, `${at}.peace`),
  };
}

function parseSeason(value: unknown, at: string): { readonly id: number; readonly name: string } {
  const raw = asRecord(value, at);
  return { id: asCount(raw.id, `${at}.id`), name: parseLine(raw.name, `${at}.name`, MAX_SEASON_NAME_LENGTH) };
}

function parseStanding(value: unknown, at: string): OfficialStanding {
  const raw = asRecord(value, at);
  return {
    rating: asInteger(raw.rating, `${at}.rating`),
    games: asCount(raw.games, `${at}.games`),
    won: asCount(raw.won, `${at}.won`),
    lost: asCount(raw.lost, `${at}.lost`),
  };
}

function parseMatchPlayer(value: unknown, at: string): OfficialMatchPlayer {
  const raw = asRecord(value, at);
  return {
    account: parseRankedId(raw.account, `${at}.account`),
    seat: parseSeatIndex(raw.seat, `${at}.seat`),
    nation: parseTribe(raw.nation, `${at}.nation`),
  };
}

function parseOutcome(value: unknown, at: string): OfficialOutcome {
  const raw = asRecord(value, at);
  return {
    winner: raw.winner === null ? null : parseRankedId(raw.winner, `${at}.winner`),
    reason: asOneOf(raw.reason, RANKED_REASONS, `${at}.reason`),
    tick: asCount(raw.tick, `${at}.tick`),
    review: asBoolean(raw.review, `${at}.review`),
    recorded: asBoolean(raw.recorded, `${at}.recorded`),
  };
}

function parseChange(value: unknown, at: string): OfficialChange {
  const raw = asRecord(value, at);
  return {
    account: parseRankedId(raw.account, `${at}.account`),
    before: asInteger(raw.before, `${at}.before`),
    after: asInteger(raw.after, `${at}.after`),
    bonus: asCount(raw.bonus, `${at}.bonus`),
    place: asCount(raw.place, `${at}.place`),
    placeBefore: raw.placeBefore === null ? null : asCount(raw.placeBefore, `${at}.placeBefore`),
  };
}

function parseCursor(value: unknown, at: string): string {
  const cursor = asString(value, at, MAX_SYNC_CURSOR_LENGTH);
  if (!CURSOR.test(cursor)) throw new Error(`${at}: expected the cursor of an earlier answer`);
  return cursor;
}

function parseTime(value: unknown, at: string): number {
  return asTimestamp(asCount(value, at), at);
}

function list<T>(
  value: unknown,
  at: string,
  max: number,
  parse: (entry: unknown, at: string) => T,
): readonly T[] {
  const entries = asArray(value, at);
  if (entries.length > max) throw new Error(`${at}: more than ${max} entries`);
  return entries.map((entry, i) => parse(entry, `${at}[${i}]`));
}

function pair<T>(value: unknown, at: string, parse: (entry: unknown, at: string) => T): readonly [T, T] {
  const entries = asArray(value, at);
  if (entries.length !== 2) throw new Error(`${at}: expected two entries`);
  return [parse(entries[0], `${at}[0]`), parse(entries[1], `${at}[1]`)];
}
