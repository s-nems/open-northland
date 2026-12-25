import type { GameSession, PeaceMinutes } from '@open-northland/lockstep';
import type {
  AccountId,
  LobbyCompatibility,
  RankedChange,
  RankedReason,
  RankedResultState,
  RankedStanding,
  RelayReason,
  TicketAccount,
} from '@open-northland/net-protocol';

/** One map of the ranked pool. */
export interface RankedMap {
  readonly mapId: string;
  /** The seats that may meet on it, a pair for each way two players start opposite each other; at least
   *  one. */
  readonly pairs: readonly (readonly [number, number])[];
  readonly peace: PeaceMinutes | null;
}

/** What the ranked games are played under now. */
export interface RankedSettings {
  /** False takes no new match, and neither does the time past `closesAt`, in Unix epoch ms. */
  readonly accepting: boolean;
  readonly closesAt: number | null;
  /** Never empty. */
  readonly pool: readonly RankedMap[];
  /** The nations a player may choose from. */
  readonly nations: readonly number[];
  /** The maps each player may strike; a room allows fewer in a pool too small for two such lists. */
  readonly vetoes: number;
  readonly vetoMs: number;
  /** The speeds a room's creator may choose from; a new room starts on the first. */
  readonly speeds: readonly [number, ...number[]];
}

export interface RankedMatchPlayer {
  readonly account: AccountId;
  readonly name: string;
  readonly nick: string;
  readonly seat: number;
  readonly nation: number;
}

/** A ranked game as it started: all that is told of it elsewhere. */
export interface RankedMatch {
  readonly matchId: string;
  readonly mapId: string;
  readonly players: readonly RankedMatchPlayer[];
  /** The descriptor every client got, but for the seat it was sent to. */
  readonly session: Omit<GameSession, 'localSeat'>;
  /** The report both clients made for the map. */
  readonly compatibility: LobbyCompatibility;
}

export interface RankedOutcome {
  /** Null for a match without a result. */
  readonly winner: AccountId | null;
  readonly reason: RankedReason;
  /** The last tick it ran, 0 when its clock never did. */
  readonly tick: number;
  /** The state hash the clients agreed on at `tick`; null when none reported one. */
  readonly hash: string | null;
  /** Whether the points wait until the match has been run again from its recording. */
  readonly review: boolean;
  /** Whether the recording holds the whole match. */
  readonly recorded: boolean;
}

/** What the accounts server made of a match. */
export interface RankedSettlement {
  readonly state: RankedResultState;
  /** Empty unless the match is rated. */
  readonly changes: readonly Omit<RankedChange, 'nick'>[];
}

/** Why a ticket proves no account. */
export type TicketRefusal = Extract<
  RelayReason,
  { readonly code: 'ticketInvalid' | 'ticketExpired' | 'ticketUsed' }
>;

/**
 * The accounts server and ranked play, which the relay's host answers for: no call waits for another server.
 * What comes back later comes through the relay's methods of the matching name, `rankedStakes` for
 * `stakes` and `rankedResult` for `ended`.
 */
export interface RankedHost {
  /** The short name the accounts server knows this relay by, which a ticket has to be made for. */
  readonly relay: string;
  /** Null while ranked play is closed or the accounts server was never reached. The same object until
   *  something in it changes. */
  readonly settings: () => RankedSettings | null;
  /** Whether the accounts server answers. While it does not, no match begins and those running go on. */
  readonly reachable: () => boolean;
  /** Whether players need an account to come here. False while the accounts server has none, and null before it
   *  was first heard. */
  readonly needsAccount: () => boolean | null;
  /** The account a ticket for coming here proves, which spends the ticket, or why it proves none. */
  readonly verifyEntry: (ticket: string) => TicketAccount | TicketRefusal;
  /** The same of a ticket for one ranked room, with the account's standing. */
  readonly verifyTicket: (ticket: string) => RankedStanding | TicketRefusal;
  /** A whole number from 0 up to but not `below`, no player able to foresee it. */
  readonly random: (below: number) => number;
  /** Ask how the accounts of a room stand now and, of two, what a match between them is worth to each. */
  readonly stakes: (accounts: readonly AccountId[]) => void;
  /** The match's players are seated and about to learn it: from here on it exists and can be lost, though
   *  its clock may never run. */
  readonly started: (match: RankedMatch) => void;
  /** One line of the match's recording, its newline included, in order from its header on, which comes
   *  right after `started`. */
  readonly record: (matchId: string, line: string) => void;
  /** Once for every match started, whatever ended it. */
  readonly ended: (match: RankedMatch, outcome: RankedOutcome) => void;
}
