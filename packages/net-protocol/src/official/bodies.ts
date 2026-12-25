import type { PeaceMinutes } from '@open-northland/lockstep';
import type { HallChatLine, OnlinePlayer, RecentPlayer, RemoteRoom, RoomSummary } from '../messages.js';
import type {
  AccountId,
  RankedChange,
  RankedReason,
  RankedResultState,
  RankedStakes,
  RankedStanding,
} from '../ranked.js';

/** The most rooms one relay tells the others of. */
export const MAX_OFFICIAL_ROOMS = 100;
/** The most members of a room it names, so that watchers without number cannot outgrow a body. */
export const MAX_OFFICIAL_MEMBERS = 64;
/** The most relays one accounts server lists. */
export const MAX_OFFICIAL_RELAYS = 16;
/** The most hall lines one sync brings; the rest goes with the next. */
export const MAX_SYNC_CHAT_LINES = 50;
/** The most accounts one hall asks the names of. */
export const MAX_HALL_ACCOUNTS = 1000;
/** The most matches a relay plays or still has a result of. */
export const MAX_LIVE_MATCHES = 1000;
/** Of a sync's `cursor` and of a `revision` of players. */
export const MAX_SYNC_CURSOR_LENGTH = 64;
export const MAX_SEASON_NAME_LENGTH = 60;

export interface OfficialMap {
  readonly mapId: string;
  /** The seats that may meet on it. */
  readonly pairs: readonly (readonly [number, number])[];
  readonly peace: PeaceMinutes | null;
}

/** What ranked games are played under now. */
export interface OfficialSettings {
  readonly accepting: boolean;
  /** No match starts from this moment of the server's clock on, in Unix epoch ms; null plans no end. */
  readonly closesAt: number | null;
  readonly pool: readonly OfficialMap[];
  readonly nations: readonly number[];
  readonly vetoes: number;
  readonly vetoMs: number;
  /** The speeds a match may be played at; the first is where a new room starts. */
  readonly speeds: readonly [number, ...number[]];
}

/** A hall line on its way between the relays. */
export interface OfficialChatLine extends Omit<HallChatLine, 'relay'> {
  /** Tells the line from every other its relay has said, over the relay's restarts too. */
  readonly id: string;
  /** The account `from` is the name of, so that the line follows it. Absent for a mere nick, which may be the
   *  same as somebody's name, and once the account is deleted. */
  readonly account?: AccountId;
}

/** Somebody on a relay, for the halls of the others. */
export interface OfficialPlayer extends Omit<OnlinePlayer, 'relay'> {
  /** The account `nick` is the name of, by which somebody on two relays is known as one person. */
  readonly account?: AccountId;
}

/** Somebody a relay saw lately who is not there now. */
export interface OfficialVisit extends RecentPlayer {
  readonly account?: AccountId;
}

/** Who is on a relay and who was lately, `MAX_ONLINE_PLAYERS` and `MAX_RECENT_PLAYERS` at most. */
export interface OfficialPlayers {
  readonly online: readonly OfficialPlayer[];
  /** Newest first, their times on the server's clock, as those of the hall lines. */
  readonly recent: readonly OfficialVisit[];
}

/** Players under a name for this state of them, by which the other end says that it has them: `playersHeard`. */
export interface ToldPlayers extends OfficialPlayers {
  readonly revision: string;
}

/** The players of all the other relays that still speak. */
export interface RemotePlayers extends ToldPlayers {
  readonly online: readonly (OfficialPlayer & { readonly relay: string })[];
}

/** What an account is called today. */
export interface OfficialName {
  readonly account: AccountId;
  /** Null for a deleted one. */
  readonly name: string | null;
}

/** A hall line said on another official relay. */
export interface RemoteChatLine extends OfficialChatLine {
  readonly relay: string;
}

/** The relay's word every second or so: what goes on there, and how much of the others it has heard. */
export interface OfficialSyncRequest {
  /** All its rooms the hall lists; the server forgets those left out. */
  readonly rooms: readonly RoomSummary[];
  /** Its players, or null when the last answer's `playersHeard` named them as they are. */
  readonly players: ToldPlayers | null;
  /** The `revision` of the players the last answer brought; null before the first. */
  readonly playersHeard: string | null;
  /** Lines said in its own hall that no answered sync brought to this run of the server, the oldest first.
   *  The server skips those it has, so an unanswered sync is sent again as it was. A line whose speaker
   *  proved an account only later comes once more. */
  readonly chat: readonly OfficialChatLine[];
  /** The accounts the relay's hall has the names of, now and then; else none. */
  readonly accounts: readonly AccountId[];
  /** The last answer's; null before the first, which asks for every line kept. */
  readonly cursor: string | null;
  /** The started matches it still plays or has the result of to deliver, from their `start` on. One missing
   *  here for minutes ends without a result. */
  readonly live: readonly string[];
}

export interface OfficialSyncAnswer {
  /** Null while there are none, or no season. */
  readonly settings: OfficialSettings | null;
  readonly season: { readonly id: number; readonly name: string } | null;
  /** The raw Ed25519 key that checks a ticket, in base64url. Null on a server whose accounts are switched off:
   *  nobody has a ticket then, and a nick is enough on every relay. */
  readonly ticketKey: string | null;
  /** The other relays that this run of the server has yet to hear, soon after its start: what a relay knew of
   *  their rooms and players stands until they are heard. */
  readonly unheard: readonly string[];
  /** The rooms of the other relays. */
  readonly rooms: readonly RemoteRoom[];
  /** The players of the other relays; null when they are still those of the request's `playersHeard`. */
  readonly players: RemotePlayers | null;
  /** The `revision` of the asking relay's players the server has, whichever of its syncs brought them last: one
   *  given up on the way may still come after a newer one. Null for none. */
  readonly playersHeard: string | null;
  /** Lines of the other relays the server heard since `cursor`, the oldest first, each under the name its
   *  account has today. */
  readonly chat: readonly RemoteChatLine[];
  /** Of the accounts asked about; one the server never had is left out. */
  readonly names: readonly OfficialName[];
  /** A random id of this run of the server, which keeps the lines in memory alone: to a new one a relay
   *  brings every line of its own that it still has. */
  readonly run: string;
  readonly cursor: string;
}

export interface OfficialStakesRequest {
  /** The accounts of a room: two, or the one that waits in it. */
  readonly accounts: readonly AccountId[];
}

/** How an account stands in the season that runs now. */
export type OfficialStanding = Omit<RankedStanding, 'account' | 'name'>;

export interface OfficialStakesAnswer {
  /** What a match of the two moves; null for one account. */
  readonly stakes: RankedStakes | null;
  /** Of every account asked about. */
  readonly standings: Readonly<Record<AccountId, OfficialStanding>>;
}

export interface OfficialMatchPlayer {
  readonly account: AccountId;
  readonly seat: number;
  readonly nation: number;
}

/** A match from the moment its players learn of it. Both times are the relay's own clock in Unix epoch ms,
 *  and `sentAt` is written at every sending, so neither a wrong clock nor a long wait moves the match. */
export interface OfficialMatchStart {
  readonly map: string;
  readonly speed: number;
  readonly players: readonly [OfficialMatchPlayer, OfficialMatchPlayer];
  readonly at: number;
  readonly sentAt: number;
}

export interface OfficialOutcome {
  /** Null for a match without a result. */
  readonly winner: AccountId | null;
  readonly reason: RankedReason;
  /** The last tick it ran, 0 when its clock never did or the relay cannot tell. */
  readonly tick: number;
  /** The state hash the clients agreed on at `tick`, if any reported one. */
  readonly hash: string | null;
  /** The points wait until the match has been run again. */
  readonly review: boolean;
  /** Whether the recording holds the whole match. */
  readonly recorded: boolean;
}

/** Times as in `OfficialMatchStart`. */
export interface OfficialMatchResult {
  readonly outcome: OfficialOutcome;
  readonly endedAt: number;
  readonly sentAt: number;
}

/** `RankedChange` without the nick, which only the relay knows. */
export type OfficialChange = Omit<RankedChange, 'nick'>;

export interface OfficialResultAnswer {
  readonly state: Exclude<RankedResultState, 'pending'>;
  /** Both players' when `rated`, else none. */
  readonly changes: readonly OfficialChange[];
}
