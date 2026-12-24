import {
  type AccountId,
  type OfficialChatLine,
  parseNick,
  parseOfficialChatLine,
  parseRankedId,
  parseRelayId,
  type RecentPlayer,
} from '@open-northland/net-protocol';

/** Bumped with any change to the record's layout; a file of another version is set aside, not read. */
export const HALL_RECORD_VERSION = 2;

/** A line of the chat as the hall keeps it. */
export interface KeptLine extends OfficialChatLine {
  /** The official relay it was said on; absent for this one. */
  readonly relay?: string;
  /** The `by` of its speaker on a line said here, until the account it was said under is deleted. */
  readonly by?: string;
}

/** Somebody who was here. */
export interface KeptVisit extends RecentPlayer {
  /** A digest of the player's token: who proves an account later is known by it as the speaker of earlier
   *  lines. Never sent out. */
  readonly by: string;
  /** The account `nick` is the name of; absent for a mere nick. */
  readonly account?: AccountId;
}

/** What the hall keeps across a relay restart: its chat, the other relays' lines included, and who was last
 *  seen when. */
export interface HallRecord {
  readonly version: typeof HALL_RECORD_VERSION;
  readonly chat: readonly KeptLine[];
  readonly seen: readonly KeptVisit[];
}

/** A record as the host read it from disk; it passes the wire's own text rules, since every line goes
 *  out to clients again. */
export function parseHallRecord(value: unknown): HallRecord {
  if (typeof value !== 'object' || value === null) throw new Error('hall record: expected an object');
  const raw = value as Record<string, unknown>;
  if (raw.version !== HALL_RECORD_VERSION)
    throw new Error(`hall record: version ${String(raw.version)}, expected ${HALL_RECORD_VERSION}`);
  return {
    version: HALL_RECORD_VERSION,
    chat: list(raw.chat, 'chat').map((line, i) => {
      const at = `chat[${i}]`;
      return {
        ...parseOfficialChatLine(line, at),
        ...(line.relay === undefined ? {} : { relay: parseRelayId(line.relay, `${at}.relay`) }),
        ...(line.by === undefined ? {} : { by: parseRankedId(line.by, `${at}.by`) }),
      };
    }),
    seen: list(raw.seen, 'seen').map((entry, i) => {
      const at = `seen[${i}]`;
      return {
        nick: parseNick(entry.nick, `${at}.nick`),
        at: timestamp(entry.at, `${at}.at`),
        by: parseRankedId(entry.by, `${at}.by`),
        ...(entry.account === undefined ? {} : { account: parseRankedId(entry.account, `${at}.account`) }),
      };
    }),
  };
}

function list(value: unknown, at: string): readonly Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new Error(`hall record: ${at} is not an array`);
  return value.map((entry, i) => {
    if (typeof entry !== 'object' || entry === null)
      throw new Error(`hall record: ${at}[${i}] is not an object`);
    return entry as Record<string, unknown>;
  });
}

function timestamp(value: unknown, at: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
    throw new Error(`hall record: ${at} is not a timestamp`);
  return value;
}
