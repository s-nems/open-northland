import type { ClientMessage, WireDigest, WireFrame } from '@open-northland/net-protocol';
import type { Deliver, Member, Refusal } from '../member.js';
import type { RelayLog } from '../relay-log.js';
import type { CachedSnapshot } from '../snapshots/catch-up.js';
import type { RoomClock } from '../timing/room-clock.js';
import type { KickOutcome, PassedKick } from './kick-vote.js';
import type { Waited } from './waiting.js';

/** What a member asks of the shared clock; undefined leaves it as it is. */
export interface ClockWish {
  readonly speed: number | undefined;
  readonly paused: boolean | undefined;
}

/** The tick and the full state hash a match ended on. */
export type MatchResult = Pick<Extract<ClientMessage, { kind: 'finish' }>, 'tick' | 'hash'>;

/** Where a member's world was found to differ from the room's. */
export interface Divergence {
  readonly tick: number;
  readonly digest: WireDigest;
  /** Whom the room was measured by, and what its world said. */
  readonly reference: { readonly nick: string; readonly digest: WireDigest };
}

/** What a referee sees of its game. */
export interface GameTable {
  readonly members: ReadonlyMap<string, Member>;
  readonly clock: Pick<RoomClock, 'tick' | 'nextTick' | 'running' | 'speed' | 'governed'>;
  readonly deliver: Deliver;
  readonly log: RelayLog;
  /** Whether the clock would wait for the member now; the waited set is as old as the last poll. */
  readonly waitedNow: (member: Member, now: number) => boolean;
  /** Whether a fresh copy of another client's world would serve the member, and none has come. */
  readonly wantsCopyFor: (member: Member) => boolean;
}

/** A client's word on the world it holds. */
export type LoadedWorld = Extract<ClientMessage, { kind: 'loaded'; tick: number }>;

export type Officiate = (table: GameTable) => Referee;

/**
 * Who settles what players may do to the game they share: its pauses, how long it waits for one of
 * them, whether one can be put out, and its result. The game itself stays the same under any referee.
 */
export interface Referee {
  /** What the worlds agreed the match ended on; null before that, and for an end no world reached. */
  readonly result: MatchResult | null;
  /** The match is decided and its game stands still from here on. */
  readonly over: boolean;
  /** Whether the clock may start once every player has loaded. */
  readonly mayStart: boolean;
  /** Whether the seat of a player who left is handed on and the game goes on around it. */
  readonly handsSeatsOn: boolean;
  /** Whether a snapshot is taken only from a player the relay asked for one. */
  readonly snapshotsOnRequest: boolean;
  /** Whether a player's orders may fill only an equal part of the recovery history. */
  readonly sharesHistory: boolean;
  /** Whether the clock stands until a player it waited for has a world that is back in the present. */
  readonly waitsForReturns: boolean;
  /** Why no player may give an order now. */
  readonly orderRefusal: Refusal;
  /** The nick of the member whose pause the clock stands in; null outside one. */
  readonly pausedBy: string | null;

  /** Once per poll, before the clock moves: why the room cannot go on, or null. */
  settle(): Refusal;
  /** The players the clock cannot run without at `now`; tells the clients what changed for them.
   *  `told` when they heard a new waited set, `held` while the clock has to stand still, in a pause too. */
  follow(waited: readonly Waited[], now: number): { readonly told: boolean; readonly held: boolean };
  /** The clock has just started. */
  clockStarted(now: number): void;
  /** The clock emitted `frame`. */
  emitted(frame: WireFrame): void;

  /** The member pauses the clock or ends a pause, and asks for a speed, which the game sets when nothing is
   *  refused. */
  setClock(member: Member, wish: ClockWish): Refusal;
  finish(member: Member, report: Extract<ClientMessage, { kind: 'finish' }>): Refusal;
  kick(voter: Member, player: number, yes: boolean, now: number): KickOutcome;
  /** Count the votes again after the members changed; a vote that passes now is the room's to carry out. */
  recountKickVotes(now: number): PassedKick | null;

  /** The member's world loaded: tell it what it missed. `told` as `follow` returned it just now. */
  welcome(member: Member, told: boolean, now: number): void;
  /** The member's fresh world stands at another tick than the first one of the room, and is refused. */
  builtApart(member: Member, tick: number): void;
  /** The world the member reported from is gone, or another one replaces it. */
  worldDropped(member: Member): void;
  /** The member's connection broke, or another one took its place. */
  linkBroke(member: Member): void;
  /** The member's world was found to differ from the room's. */
  diverged(member: Member, at: Divergence): void;
  /** The relay has just handed the member a world another client sent. */
  copyGiven(member: Member, snapshot: Pick<CachedSnapshot, 'from' | 'tick'>): void;
  /** The member's client said that this world of its stands. */
  stands(member: Member, world: LoadedWorld): void;
  /** The member gave up its seat and watches on. */
  stoodUp(member: Member): void;
  /** The member is out of the room for good. */
  departed(member: Member): void;
  /** The room is being dropped with its game. */
  close(): void;
}
