import { randomUUID } from 'node:crypto';
import {
  type AccountId,
  type HallChatLine,
  MAX_HALL_ACCOUNTS,
  MAX_HALL_CHAT_LINES,
  MAX_PRESENCE_ENTRIES,
  type OfficialChatLine,
  type OfficialName,
  type OnlinePlayer,
  type PlayerFlag,
  type RecentPlayer,
  type RemoteChatLine,
  type ServerMessage,
  withFlag,
} from '@open-northland/net-protocol';
import { goesBy, sameNick } from '../nick.js';
import { HALL_RECORD_VERSION, type HallRecord, type KeptLine, type KeptVisit } from './record.js';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
/** How long a line of the relay's chat stays, besides the `MAX_HALL_CHAT_LINES` cap. */
export const HALL_CHAT_KEPT_MS = 14 * MS_PER_DAY;
/** How long a nick that left stays in the recent list. */
const SEEN_KEPT_MS = 7 * MS_PER_DAY;
/** Lines one peer address may say at once; after that one more each `HALL_CHAT_REFILL_MS`. */
export const HALL_CHAT_BURST = 5;
export const HALL_CHAT_REFILL_MS = 2000;
/** How much older than the newest line one from another relay may be and still follow it. Lines come a few
 *  seconds late, and the relays' clocks need not agree to the second. */
const LATE_LINE_MS = 60_000;
/** The most players the hall remembers the accounts of beside the names it shows. */
const MAX_PROVEN = MAX_HALL_ACCOUNTS - MAX_HALL_CHAT_LINES - MAX_PRESENCE_ENTRIES;

type PresenceMessage = Extract<ServerMessage, { kind: 'presence' }>;

/** A connection as the hall knows it. */
export interface Visitor {
  /** A digest of its token: the same player again, after a restart too. */
  readonly by: string;
  /** Null for a player who goes by the account it proved. */
  readonly nick: string | null;
}

/** The account a player proved and the name it has, or had until it was deleted: null then. */
interface Proven {
  readonly account: AccountId | null;
  readonly name: string;
}

/** What today's names changed. */
export interface Renaming {
  /** The chat reads differently: no listener's is good any more, as with `hear`. */
  readonly chat: boolean;
  /** The players whose account has another name, by their `by`. */
  readonly players: ReadonlyMap<string, { readonly was: string; readonly name: string }>;
}

/**
 * Everything the relay shows outside its rooms that outlives a connection: its chat and who was seen
 * when. Wall-clock times throughout, since they survive a restart through `record`; `changed` tells
 * the host there is something new to keep.
 *
 * What was said or seen under an account's name by a player who proved that account is the account's: it follows
 * a new name, and loses the name when the account is deleted. The nick a second player of one account gets counts
 * as its name. Anything else, such as from a time without accounts, stays as it was said.
 */
export class Hall {
  private lines: KeptLine[];
  /** Lines said since the hall began, kept ones included: the count a listener has heard up to. It skips
   *  ahead when lines went between those a listener heard. */
  said: number;
  /** Oldest first; one of each account and of each mere nick. */
  private seen: readonly KeptVisit[];
  /** The accounts players proved, by their `by`, the latest last. */
  private readonly proven = new Map<string, Proven>();

  constructor(
    record: HallRecord | null,
    private readonly changed: () => void,
  ) {
    this.lines = [...(record?.chat ?? [])].slice(-MAX_HALL_CHAT_LINES);
    this.said = this.lines.length;
    this.seen = [...(record?.seen ?? [])].sort((a, b) => a.at - b.at).slice(-MAX_PRESENCE_ENTRIES);
    for (const { by, account, from } of this.lines)
      if (by !== undefined && account !== undefined && from !== null)
        this.remember(by, { account, name: from });
    for (const { by, account, nick } of this.seen)
      if (account !== undefined) this.remember(by, { account, name: nick });
  }

  say(by: string, from: string, text: string, at: number, flag?: PlayerFlag): OfficialChatLine {
    const line: KeptLine = {
      id: randomUUID(),
      from,
      ...withFlag(flag),
      text,
      at,
      ...this.accountOf(by, from),
      by,
    };
    this.lines.push(line);
    if (this.lines.length > MAX_HALL_CHAT_LINES) this.lines.shift();
    this.said++;
    this.changed();
    return handedOn(line);
  }

  /** The player proved an account: what it said and was seen as under the account's name before is the
   *  account's too. Returns those of its lines, for the other relays. */
  prove(by: string, account: AccountId, name: string): readonly OfficialChatLine[] {
    const before = this.proven.get(by);
    this.remember(by, { account, name });
    if (before?.account === account && before.name === name) return [];
    const isMine = (entry: KeptLine | KeptVisit, nick: string | null): boolean =>
      entry.by === by && entry.account === undefined && nick !== null && goesBy(nick, name);
    const claimed: OfficialChatLine[] = [];
    this.lines = this.lines.map((line) => {
      if (!isMine(line, line.from)) return line;
      claimed.push(handedOn({ ...line, account }));
      return { ...line, account };
    });
    this.seen = this.seen.map((visit) => (isMine(visit, visit.nick) ? { ...visit, account } : visit));
    this.changed();
    return claimed;
  }

  /** The accounts whose names the hall holds. */
  accounts(): readonly AccountId[] {
    const named = [...this.lines, ...this.seen, ...this.proven.values()];
    return [...new Set(named.flatMap(({ account }) => account ?? []))];
  }

  /** What accounts are called today. */
  learn(names: readonly OfficialName[]): Renaming {
    const today = new Map(names.map(({ account, name }) => [account, name]));
    /** What stands in the place of `nick` now: itself while the account goes by it, or is not `account`'s. */
    const now = (account: AccountId | undefined, nick: string): string | null => {
      const name = account === undefined ? undefined : today.get(account);
      return name === undefined || (name !== null && goesBy(nick, name)) ? nick : name;
    };
    let [chatChanged, seenChanged] = [false, false];
    this.lines = this.lines.map((line) => {
      const from = line.from === null ? null : now(line.account, line.from);
      if (from === line.from) return line;
      chatChanged = true;
      const { id, text, at, relay } = line;
      return from === null
        ? { id, from, text, at, ...(relay === undefined ? {} : { relay }) }
        : { ...line, from };
    });
    // Nobody can meet a deleted player again.
    this.seen = this.seen.flatMap((visit) => {
      const nick = now(visit.account, visit.nick);
      if (nick === visit.nick) return [visit];
      seenChanged = true;
      return nick === null ? [] : [{ ...visit, nick }];
    });
    const players = new Map<string, { was: string; name: string }>();
    for (const [by, { account, name: was }] of this.proven) {
      const name = account === null ? undefined : today.get(account);
      if (name === null) this.proven.set(by, { account: null, name: was });
      else if (name !== undefined && !sameNick(name, was)) {
        this.proven.set(by, { account, name });
        players.set(by, { was, name });
      }
    }
    if (chatChanged) this.said += MAX_HALL_CHAT_LINES;
    if (chatChanged || seenChanged) this.changed();
    return { chat: chatChanged, players };
  }

  /** Take lines said on the other official relays, oldest first; one heard before may have another name now.
   *  Returns the new ones when they follow what was said here. After a restart or an outage they may be older,
   *  and go to where they belong: null then, as no listener's chat is good any more, and `history` gives each
   *  the whole of it. */
  hear(lines: readonly RemoteChatLine[]): readonly HallChatLine[] | null {
    const kept = new Map(this.lines.map((line) => [keyOf(line), line]));
    const newest = this.lines.at(-1)?.at ?? 0;
    const fresh: RemoteChatLine[] = [];
    let [follow, news] = [true, false];
    for (const line of lines) {
      const before = kept.get(keyOf(line));
      if (before !== undefined && before.from === line.from && before.account === line.account) continue;
      news = true;
      if (before === undefined) {
        kept.set(keyOf(line), line);
        fresh.push(line);
        if (line.at < newest - LATE_LINE_MS) follow = false;
      } else {
        kept.set(keyOf(line), { ...line, at: before.at });
        if (before.from !== line.from) follow = false;
      }
    }
    if (!news) return [];
    const all = [...kept.values()];
    this.said += fresh.length;
    if (!follow) {
      all.sort((a, b) => a.at - b.at);
      this.said += MAX_HALL_CHAT_LINES;
    }
    this.lines = all.slice(-MAX_HALL_CHAT_LINES);
    this.changed();
    return follow ? fresh.map(shown) : null;
  }

  /** The kept lines said here, for the other relays. */
  ownLines(now: number): readonly OfficialChatLine[] {
    this.forgetChat(now);
    return this.lines.filter(({ relay }) => relay === undefined).map(handedOn);
  }

  /** Every kept line, or with `heard` (a `said` count) only the kept ones said after it. */
  history(now: number, heard: number | null): Extract<ServerMessage, { kind: 'hallChatHistory' }> {
    this.forgetChat(now);
    const first = this.said - this.lines.length;
    // A listener that missed lines no longer kept gets the whole chat, so no gap stays on its screen.
    if (heard === null || heard < first)
      return { kind: 'hallChatHistory', lines: this.lines.map(shown), replaces: true };
    return { kind: 'hallChatHistory', lines: this.lines.slice(heard - first).map(shown), replaces: false };
  }

  /** The visitor left at `at`. */
  saw(visitor: Visitor, at: number): void {
    this.note(visitor, at);
    this.forgetSeen(at);
    this.changed();
  }

  /** `online` lists every connection; a nick on several shows once, in a room if any of them is. So does a
   *  nick seen lately. */
  presence(online: readonly OnlinePlayer[], now: number): PresenceMessage {
    const players = new Map<string, OnlinePlayer>();
    for (const player of online) {
      if (!players.has(player.nick) || player.room !== null) players.set(player.nick, player);
    }
    this.forgetSeen(now);
    const recent = new Map<string, RecentPlayer>();
    for (const { nick, at } of [...this.seen].reverse()) {
      if (!players.has(nick) && !recent.has(nick)) recent.set(nick, { nick, at });
    }
    return {
      kind: 'presence',
      online: [...players.values()].slice(0, MAX_PRESENCE_ENTRIES),
      recent: [...recent.values()],
    };
  }

  /** What to keep across a restart; whoever is still connected was last seen `now`. */
  record(online: readonly Visitor[], now: number): HallRecord {
    for (const visitor of online) this.note(visitor, now);
    this.forgetChat(now);
    this.forgetSeen(now);
    return {
      version: HALL_RECORD_VERSION,
      chat: [...this.lines],
      seen: this.seen,
    };
  }

  private note(visitor: Visitor, at: number): void {
    const { by } = visitor;
    const proven = this.proven.get(by);
    const nick = visitor.nick ?? proven?.name;
    // The name of a deleted account is not kept, though the player may still go by it as a nick.
    if (nick === undefined || (proven?.account === null && goesBy(nick, proven.name))) return;
    const visit: KeptVisit = { nick, at, by, ...this.accountOf(by, nick) };
    const isSame = (other: KeptVisit): boolean =>
      other.account === visit.account && (visit.account !== undefined || other.nick === nick);
    this.seen = [...this.seen.filter((other) => !isSame(other)), visit];
  }

  /** The account `nick` is the name of, if the player proved it. */
  private accountOf(by: string, nick: string): { readonly account?: AccountId } {
    const proven = this.proven.get(by);
    if (proven === undefined || proven.account === null || !goesBy(nick, proven.name)) return {};
    return { account: proven.account };
  }

  private remember(by: string, named: Proven): void {
    this.proven.delete(by);
    this.proven.set(by, named);
    const [oldest] = this.proven.keys();
    if (oldest !== undefined && this.proven.size > MAX_PROVEN) this.proven.delete(oldest);
  }

  private forgetChat(now: number): void {
    const first = this.lines.findIndex((line) => now - line.at < HALL_CHAT_KEPT_MS);
    if (first !== 0) this.lines = first < 0 ? [] : this.lines.slice(first);
  }

  private forgetSeen(now: number): void {
    this.seen = this.seen.filter(({ at }) => now - at < SEEN_KEPT_MS).slice(-MAX_PRESENCE_ENTRIES);
  }
}

/** Relays name their lines each for itself. */
function keyOf({ relay, id }: KeptLine): string {
  return `${relay ?? ''} ${id}`;
}

/** The line as it leaves for the other relays. */
function handedOn({ id, from, flag, text, at, account }: KeptLine): OfficialChatLine {
  return { id, from, ...withFlag(flag), text, at, ...(account === undefined ? {} : { account }) };
}

/** The line as clients get it. */
export function shown({ from, flag, text, at, relay }: KeptLine): HallChatLine {
  return { from, ...withFlag(flag), text, at, ...(relay === undefined ? {} : { relay }) };
}
