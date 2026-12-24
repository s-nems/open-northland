import type {
  RankedChange,
  RankedPlayerView,
  RankedReason,
  RankedResultState,
  RankedRoomView,
  RankedSeat,
  RoomView,
  ServerMessage,
  WaitedMember,
} from '@open-northland/net-protocol';

/** The map, seats and nations the start of a ranked match revealed. */
export interface RankedReveal {
  readonly matchId: string;
  readonly mapId: string;
  readonly players: readonly RankedSeat[];
}

export interface RankedCountdown {
  readonly cause: 'start' | 'resume';
  /** Past it the clock runs, which no message says. */
  readonly endsAt: number;
}

/** The match waits for a player. */
export interface RankedAbsence {
  /** When the time the player may stay away is spent. */
  readonly endsAt: number;
  /** It is spent: the opponent may claim the win or keep waiting. */
  readonly claimable: boolean;
  /** When the opponent wins without asking; null while nobody can, and once they chose to wait. */
  readonly autoClaimAt: number | null;
  /** It began in the match's first minutes, and ends the match without a result. */
  readonly early: boolean;
}

export interface RankedDecision {
  readonly matchId: string;
  /** The winner's nick; null for a match without a result. */
  readonly winner: string | null;
  readonly reason: RankedReason;
}

export interface RankedResult {
  readonly matchId: string;
  readonly state: RankedResultState;
  /** With a `rated` match alone. */
  readonly changes?: readonly RankedChange[];
}

/**
 * This client's ranked room and match as the relay last described them, ready to draw. A change makes a
 * new object. The times ending in `At` are on the clock the state was made with, `performance.now()` of
 * the thread that reads it.
 */
export interface RankedSession {
  /** Null outside a ranked room. */
  readonly room: RankedRoomView | null;
  readonly self: RankedPlayerView | null;
  /** Null until somebody joins; one who left after the start stays, `inside` false. */
  readonly opponent: RankedPlayerView | null;
  /** When the veto or the setup runs out, or the room of a decided match closes. */
  readonly phaseEndsAt: number | null;
  /** Until then giving up ends the match without a result; null while none is under way. */
  readonly earlyExitUntil: number | null;
  readonly countdown: RankedCountdown | null;
  /** The countdown the clock may not run without, begun or not: until its end the relay takes no order. One
   *  that ended by {@link countdown}'s time still stands here until the next message, or the clock's next tick. */
  readonly countdownOwed: RankedCountdown['cause'] | null;
  /** The opponent's absence, which this client answers, and its own. Neither stands during a pause. */
  readonly absence: RankedAbsence | null;
  readonly ownAbsence: RankedAbsence | null;
  /** This client's world differed and is being replaced: the match waits for a player who never left. */
  readonly resyncing: boolean;
  /** The last match: these three outlive its room, until the next match is revealed. */
  readonly reveal: RankedReveal | null;
  readonly decided: RankedDecision | null;
  readonly result: RankedResult | null;
}

export const NO_RANKED_SESSION: RankedSession = {
  room: null,
  self: null,
  opponent: null,
  phaseEndsAt: null,
  earlyExitUntil: null,
  countdown: null,
  countdownOwed: null,
  absence: null,
  ownAbsence: null,
  resyncing: false,
  reveal: null,
  decided: null,
  result: null,
};

/** What the relay says again to a client that comes back, and takes back in no other way. */
const NO_WAIT = { countdown: null, absence: null, ownAbsence: null } as const;

/** `session` once the client `nick` has heard `message`; the same object when it changes nothing. */
export function rankedAfter(
  before: RankedSession,
  message: ServerMessage,
  nick: string,
  now: () => number,
): RankedSession {
  const session = countedDown(before, now);
  switch (message.kind) {
    case 'room':
      return withRoom(session, message.room, nick, now);
    case 'left':
      return outsideRoom(session);
    case 'start':
      // Nothing of a ranked match stands in another game.
      return message.session.duel === true ? session : NO_RANKED_SESSION;
    case 'rankedStart':
      return {
        ...session,
        ...NO_WAIT,
        countdownOwed: 'start',
        reveal: { matchId: message.matchId, mapId: message.mapId, players: message.players },
        decided: null,
        result: null,
      };
    case 'countdown':
      return {
        ...session,
        countdown: { cause: message.cause, endsAt: now() + message.ms },
        countdownOwed: message.cause,
      };
    case 'absence': {
      const { allowanceMs, claimable, autoClaimMs, early } = message;
      const at = now();
      const absence: RankedAbsence = {
        endsAt: at + allowanceMs,
        claimable,
        autoClaimAt: autoClaimMs === null ? null : at + autoClaimMs,
        early,
      };
      return { ...session, [message.nick === nick ? 'ownAbsence' : 'absence']: absence };
    }
    case 'desync':
      return session.resyncing ? session : { ...session, resyncing: true };
    case 'waiting': {
      const { countdown, absence, ownAbsence } = session;
      const resyncing = session.resyncing && !message.for.some((waited) => isAway(waited, nick));
      if (countdown === null && absence === null && ownAbsence === null && resyncing === session.resyncing)
        return session;
      return {
        ...session,
        resyncing,
        countdown: message.for.length === 0 ? countdown : null,
        absence: message.for.some((waited) => waited.nick !== nick) ? absence : null,
        ownAbsence: message.for.some((waited) => waited.nick === nick) ? ownAbsence : null,
      };
    }
    case 'clock':
      if (message.paused) return { ...session, ...NO_WAIT, countdownOwed: 'resume' };
      // A client that comes back hears of the start again, in a match whose clock ran long ago.
      return session.countdownOwed === 'start' && message.tick > 0
        ? { ...session, countdownOwed: null }
        : session;
    case 'rankedDecided': {
      const { matchId, winner, reason } = message;
      // The end of a match this player left while the opponent was away, heard in the middle of the next.
      if (session.room?.phase === 'playing' && session.reveal?.matchId !== matchId) return session;
      const result = session.result?.matchId === matchId ? session.result : null;
      return { ...session, ...NO_WAIT, countdownOwed: null, decided: { matchId, winner, reason }, result };
    }
    case 'rankedResult': {
      const { kind: _kind, ...result } = message;
      return { ...session, result };
    }
    default:
      return session;
  }
}

/** `session` once the clock has run a new tick, `waited` if it only crawls for a player: whatever held it is
 *  over, though no message may have said so. */
export function clockRan(session: RankedSession, waited: boolean): RankedSession {
  const { countdown, countdownOwed, absence, ownAbsence, resyncing } = session;
  const awaited = !waited && (absence !== null || ownAbsence !== null);
  if (countdown === null && countdownOwed === null && !awaited && !resyncing) return session;
  return { ...session, ...(waited ? { countdown: null } : NO_WAIT), countdownOwed: null, resyncing: false };
}

/** The client is out of its room: what became of its last match stays. */
export function outsideRoom({ reveal, decided, result }: RankedSession): RankedSession {
  return { ...NO_RANKED_SESSION, reveal, decided, result };
}

/** `session` once the link dropped: whom the match waits for is told again on the way back. */
export function unlinked(before: RankedSession, now: () => number): RankedSession {
  const session = countedDown(before, now);
  const { countdown, absence, ownAbsence, resyncing } = session;
  return countdown === null && absence === null && ownAbsence === null && !resyncing
    ? session
    : { ...session, ...NO_WAIT, resyncing: false };
}

/** The relay hears nothing of the client `nick`, whatever its world is. */
const isAway = ({ nick: waited, reason }: WaitedMember, nick: string): boolean =>
  waited === nick && (reason === 'gone' || reason === 'silent');

function countedDown(session: RankedSession, now: () => number): RankedSession {
  const { countdown } = session;
  return countdown === null || countdown.endsAt > now()
    ? session
    : { ...session, countdown: null, countdownOwed: null };
}

function withRoom(
  session: RankedSession,
  { ranked: room }: RoomView,
  nick: string,
  now: () => number,
): RankedSession {
  if (room === undefined) return session.room === null ? session : outsideRoom(session);
  const { endsInMs, earlyExitMs } = room;
  return {
    ...session,
    room,
    self: room.players.find((player) => player.nick === nick) ?? null,
    opponent: room.players.find((player) => player.nick !== nick) ?? null,
    phaseEndsAt: endsInMs === null ? null : now() + endsInMs,
    earlyExitUntil: earlyExitMs === null ? null : now() + earlyExitMs,
  };
}
