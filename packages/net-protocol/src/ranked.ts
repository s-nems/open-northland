import type { DuelCause } from '@open-northland/sim';
import type { RelayReason } from './reasons.js';

/** The ranked part of the wire: a room of exactly two accounts whose map, seats and nations the relay
 *  draws, and the verdict on their match. `docs/NETWORK.md`, "Ranked rooms", is the contract. */

/** An account of the game's server, opaque here; the only name of a player that never changes. */
export type AccountId = string;

/** How a ranked room gets its map: drawn after hidden vetoes, or picked by its creator from the pool. */
export type RankedMapChoice = { readonly kind: 'random' } | { readonly kind: 'map'; readonly mapId: string };

/** `open` until both players are ready, `veto` while they strike maps in secret, `setup` while both
 *  clients load the room's map and send the setup they read from it, `playing` from `start` on and
 *  `decided` once the match has a result. */
export type RankedPhase = 'open' | 'veto' | 'setup' | 'playing' | 'decided';

/** Why a match ended as it did: the map's script, a defeat in the world, or what a player or the relay
 *  did to it. `review` is a result that waits for a re-run of the match. */
export type RankedReason =
  | 'map'
  | 'defeat'
  | 'resigned'
  | 'left'
  | 'absent'
  | 'aborted'
  | 'server'
  | 'review';

/** How a duel ended in one player's world. */
export interface DuelEnd {
  /** The seat that won; null when neither did. */
  readonly winner: number | null;
  readonly by: DuelCause;
}

/** Points a player gains by winning and loses by losing, as whole numbers; 0 stands for less than one. */
export interface RankedStake {
  readonly win: number;
  readonly loss: number;
}

/** The two players' stakes by account. */
export type RankedStakes = Readonly<Record<AccountId, RankedStake>>;

/** What the ladder says about an account this season, as its ticket brought it. */
export interface RankedStanding {
  readonly account: AccountId;
  /** The account's name: the player is called so whatever nick the relay had to give it. */
  readonly name: string;
  readonly rating: number;
  readonly games: number;
  readonly won: number;
  readonly lost: number;
  /** Matches the player left in their first minutes, which count for nobody. */
  readonly earlyExits: number;
}

export interface RankedPlayerView extends RankedStanding {
  /** The nick the room, its chat and its game know the player by. */
  readonly nick: string;
  /** False for one who left the room after the start, and so cannot play the other one again. */
  readonly inside: boolean;
  /** Resigned or left once the match had begun, which may still wait for the other one to come back. */
  readonly gaveUp: boolean;
  /** Ready to start; once the match is decided, asking for a rematch. */
  readonly ready: boolean;
  /** The player's vetoes are in. Which maps they strike is told to nobody, the player included. */
  readonly decided: boolean;
  /** Whether the player holds a choice of nations the room can draw from; the choice itself stays
   *  secret, how many nations it names included. */
  readonly nationsChosen: boolean;
  readonly pausesLeft: number;
  /** What was left when the view was made of the time the match waits for the player while away. */
  readonly awayLeftMs: number;
  /** The nations chosen, on the receiving client's own player alone. */
  readonly nations?: readonly number[];
}

/** `RoomView.ranked`, made for the one member it is sent to. */
export interface RankedRoomView {
  readonly phase: RankedPhase;
  readonly choice: RankedMapChoice;
  /** The room's map, once picked or drawn. Until then the room's `settings.world` names
   *  `UNDRAWN_MAP_ID`. */
  readonly mapId: string | null;
  /** The maps a random room draws from and a creator picks from. */
  readonly mapPool: readonly string[];
  /** The nations a player may choose. */
  readonly nationPool: readonly number[];
  /** The most maps one player may strike. */
  readonly vetoes: number;
  /** What is left of the veto or the setup phase, or until the room of a decided match closes; null in the
   *  other phases. */
  readonly endsInMs: number | null;
  /** What is left of the first minutes of a match under way, in which giving up ends it without a
   *  result: all of them until its clock runs, 0 once they are over. Null in the other phases. */
  readonly earlyExitMs: number | null;
  /** In the order they came; the creator first. */
  readonly players: readonly RankedPlayerView[];
  /** Null until the ladder's server answered for these two players. */
  readonly stakes: RankedStakes | null;
  /** Why the room last fell back to `open`, until somebody acts on it. */
  readonly setback: RelayReason | null;
}

/** `RoomSummary.ranked`: what the room list says about a ranked room, its creator's rating included. */
export interface RankedRoomSummary {
  readonly choice: RankedMapChoice;
  readonly mapId: string | null;
  readonly rating: number;
  readonly account: AccountId;
}

/** Who plays where and as which nation, as the start reveals it. */
export interface RankedSeat {
  readonly nick: string;
  readonly seat: number;
  readonly nation: number;
}

/** What a rated match did to one player; `placeBefore` is null for a first match of the season. */
export interface RankedChange {
  readonly account: AccountId;
  readonly nick: string;
  readonly before: number;
  readonly after: number;
  readonly place: number;
  readonly placeBefore: number | null;
}

/** `pending`: the result is kept and its points follow. `review`: the match is re-run first. `unrated`:
 *  it counts for nobody. */
export type RankedResultState = 'rated' | 'pending' | 'review' | 'unrated';

/** The map a ranked room names before one is picked or drawn. No map can have this id. */
export const UNDRAWN_MAP_ID = '?';
