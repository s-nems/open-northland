import type { GameSession } from '@open-northland/lockstep';
import type { LobbyCompatibility } from '../compatibility.js';
import { MAX_SPEED, TICKS_PER_SECOND } from '../limits.js';
import type { ChatLine, PlayerFlag, WaitedMember, WireDigest, WireFrame } from '../messages.js';
import type { DuelEnd } from '../ranked.js';

/**
 * A relay's recording of one game, as JSON lines: a header, then what happened in the order it
 * happened, then a footer. A file without a footer was cut short with its relay, and is good up to its
 * last whole line. It holds what the players sent, never what their simulations added on their own.
 */

/** Names the format in a recording's first line. */
export const RECORDING_FORMAT = 'open-northland-recording';
/** Bumped with any change to a line's layout; a reader refuses every other version. */
export const RECORDING_VERSION = 4;

/** The most text a recording may hold, in bytes once inflated. */
export const MAX_RECORDING_BYTES = 64 * 1024 * 1024;
const SECONDS_PER_DAY = 24 * 60 * 60;
/** The last tick a recording may name: a day at the top speed. */
export const MAX_RECORDING_TICK = SECONDS_PER_DAY * TICKS_PER_SECOND * MAX_SPEED;
/** The most text a footer's outcome may take as JSON. */
export const MAX_RECORDED_OUTCOME_LENGTH = 4096;
/** The longest match or account id, both opaque here. */
export const MAX_RECORDED_ID_LENGTH = 64;

/** The descriptor as every client got it, without the field that differs between them. */
export type RecordedSession = Omit<GameSession, 'localSeat'>;

/** Who sat a seat, by the nick the room knew them by; no two members of a room share one. */
export interface SeatedPlayer {
  readonly seat: number;
  readonly nick: string;
  readonly flag?: PlayerFlag;
}

/** The nick in a published recording of a player whose account is deleted, by their place in the header:
 *  the two of a match stay apart, and no account can be called so. */
export const deletedPlayerNick = (index: number): string => `?${index + 1}`;
export const isDeletedPlayerNick = (nick: string): boolean => /^\?\d+$/.test(nick);

export interface RecordedPlayer extends SeatedPlayer {
  /** Null for a player without an account. */
  readonly account: string | null;
}

/** What the game was played on, as every player's client reported it. Only that client build plays the
 *  recording back, and it alone knows the versions of the content and the saves it was built with. */
export type RecordingIdentity = Pick<LobbyCompatibility, 'client' | 'version' | 'content' | 'map'>;

export interface RecordingHeader {
  readonly kind: 'header';
  readonly format: typeof RECORDING_FORMAT;
  readonly version: typeof RECORDING_VERSION;
  /** Null for a game outside the ranking. */
  readonly match: string | null;
  /** The relay's wall clock as the game started, in Unix epoch milliseconds. */
  readonly startedAt: number;
  readonly session: RecordedSession;
  readonly players: readonly RecordedPlayer[];
  readonly identity: RecordingIdentity;
}

/** A frame that carried commands; a tick without one has no line. A reader decodes `commands` anew each time
 *  they are read: together they can take many times the file's size. */
export interface RecordedFrame extends WireFrame {
  readonly kind: 'frame';
}

export interface RecordedChatLine extends ChatLine {
  readonly kind: 'chat';
}

/** The moment of a line, stamped as the relay stamps a chat line: `at` is its wall clock in Unix epoch
 *  milliseconds, `tick` the clock's next tick, null before the clock ran. */
type RecordedMoment = Pick<ChatLine, 'at' | 'tick'>;

/** A pause begun or ended, by the member who did. */
export interface RecordedPause extends RecordedMoment {
  readonly kind: 'pause';
  readonly paused: boolean;
  readonly by: string | null;
}

/** The members the clock waits for from here on; none ends the wait. */
export interface RecordedWait extends RecordedMoment {
  readonly kind: 'wait';
  readonly for: readonly Pick<WaitedMember, 'nick' | 'reason'>[];
}

/** A line for whoever plays the game again to find out which player was wrong; the relay only saw that
 *  they did not agree. Players are named by seat, and `of` is the tick of the game the line is about,
 *  mostly one before the moment it was written. */
interface EvidenceMoment extends RecordedMoment {
  readonly of: number;
}

export interface SeatDigest {
  readonly seat: number;
  readonly digest: WireDigest;
}

/** Two worlds that should be one differed on the tick `of`, as each player's client acknowledged it. */
export interface RecordedDivergence extends EvidenceMoment {
  readonly kind: 'divergence';
  /** The side the relay measured by, which says nothing about who was right. */
  readonly reference: SeatDigest;
  /** The side that is to go on in a copy of the reference's world. */
  readonly other: SeatDigest;
}

/** The relay handed a player the copy of a world standing at `of`. */
export interface RecordedCopy extends EvidenceMoment {
  readonly kind: 'copy';
  /** Who uploaded it; the receiver itself when the copy was its own earlier one. */
  readonly from: number;
  readonly to: number;
  /** A second line, `run`, follows `sent` once a world of the receiver stands again. */
  readonly state: 'sent' | 'run';
  /** With `run`, the SHA-256 digest of the world the receiver restored from the copy, by its own word;
   *  missing when it went on in a world it had held before. */
  readonly fingerprint?: string;
}

/** A player's client says the match ended on the tick `of`. */
export interface RecordedReport extends EvidenceMoment, DuelEnd {
  readonly kind: 'report';
  readonly seat: number;
  /** The full state hash of the world there. */
  readonly hash: string;
}

export type RecordedFaultKind =
  /** Its report of the end on `of` was contradicted: a world went on past that tick, or one acknowledged
   *  so. The report's line stands above. */
  | 'reportRefuted'
  /** Its world got to `of`, where the other one reported the end, and it said nothing. */
  | 'reportWithheld'
  /** It was asked for a copy of its world after they differed on `of`, or for one who came back without a world
   *  while the match stood on `of`, and sent none in all its time for it. */
  | 'worldWithheld'
  /** It was sent a copy of `of` and never went on from it. The relay cannot tell a copy that did not fit from
   *  a player who would not go on. */
  | 'worldUnused';

/** What the relay holds against a player. It proves nothing alone: the other one may have lied to it. */
export interface RecordedFault extends EvidenceMoment {
  readonly kind: 'fault';
  readonly seat: number;
  readonly what: RecordedFaultKind;
}

export type RecordedEvidence = RecordedDivergence | RecordedCopy | RecordedReport | RecordedFault;

/** What happened in the game; their ticks never go back. */
export type RecordedEntry =
  | RecordedFrame
  | RecordedChatLine
  | RecordedPause
  | RecordedWait
  | RecordedEvidence;

export interface RecordingFooter {
  readonly kind: 'footer';
  readonly at: number;
  /** The tick the game was decided on. The clock runs on while the clients report it, so frames of
   *  later ticks may stand above; they are no part of the game. */
  readonly tick: number;
  /** The full state hash the clients agreed on at that tick; null when none reported one. */
  readonly hash: string | null;
  /** The relay's verdict, opaque here. */
  readonly outcome: Readonly<Record<string, unknown>> | null;
}

/** An order the game refuses: no client of the room applied it, and its own client never sends one. */
export interface RefusedCommand {
  readonly tick: number;
  /** The seat that sent it, null for the relay's own. */
  readonly seat: number | null;
}

export interface Recording {
  readonly header: RecordingHeader;
  readonly entries: readonly RecordedEntry[];
  /** What the reader left out of the frames, the rest of which keep their places. */
  readonly refused: readonly RefusedCommand[];
  /** Null for a recording cut short. */
  readonly footer: RecordingFooter | null;
}

/** The last tick the recording vouches for: the footer's, else the newest one a line of a recording cut
 *  short shows the clock to have emitted. */
export function recordedEndTick({ entries, footer }: Pick<Recording, 'entries' | 'footer'>): number {
  if (footer !== null) return footer.tick;
  const last = entries.at(-1);
  if (last === undefined || last.tick === null) return 0;
  return last.kind === 'frame' ? last.tick : Math.max(0, last.tick - 1);
}
