import type { GameSession } from '@open-northland/lockstep';
import type {
  AccountId,
  LobbyCompatibility,
  OfficialChange,
  RankedResultState,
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

/** What the accounts server made of a match. */
export interface RankedSettlement {
  readonly state: RankedResultState;
  /** Empty unless the match is rated. */
  readonly changes: readonly OfficialChange[];
}
