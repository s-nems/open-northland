import type { GameSession } from '@open-northland/lockstep';
import type {
  AccountId,
  LobbyCompatibility,
  OfficialChange,
  OfficialOutcome,
  OfficialSettings,
  RankedResultState,
  RankedStanding,
  RelayReason,
  TicketAccount,
} from '@open-northland/net-protocol';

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

/** The name by which a test of `packages/api` still imports it. */
export type RankedOutcome = OfficialOutcome;

/** What the accounts server made of a match. */
export interface RankedSettlement {
  readonly state: RankedResultState;
  /** Empty unless the match is rated. */
  readonly changes: readonly OfficialChange[];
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
  /** What ranked games are played under now, `closesAt` on the relay's clock. Null while ranked play is closed or
   *  the accounts server was never reached. The same object until something in it changes. */
  readonly settings: () => OfficialSettings | null;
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
  readonly ended: (match: RankedMatch, outcome: OfficialOutcome) => void;
}
