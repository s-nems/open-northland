import { rankedBonus } from '@open-northland/data';
import { formatMessage, formatNumber, messages } from '@open-northland/i18n';
import type { ClockState, RankedDecision, RankedResult, RankedSession } from '@open-northland/net-client';
import {
  RANKED_PAUSES,
  type RankedChange,
  type RankedReason,
  type RankedStanding,
} from '@open-northland/net-protocol';
import { TICKS_PER_SECOND } from '@open-northland/sim';

/** What a player sees of the ranked match under way, derived from what the relay last said of it. `now` is
 *  on the session's clock. */

/** The ranked room and match as they stand. The accounts server, which settles a match after a check, knows
 *  no places, so its word on the points has none, and three reasons of its own: `operator`, `differed` for a
 *  loser whose game was not the recorded one, and `voided` for a match the operator took back. */
export interface MatchSession extends Omit<RankedSession, 'result' | 'decided'> {
  readonly decided:
    | (Omit<RankedDecision, 'reason'> & {
        readonly reason: RankedReason | 'operator' | 'differed' | 'voided';
      })
    | null;
  readonly result:
    | (Omit<RankedResult, 'changes'> & {
        readonly changes?: readonly (Omit<RankedChange, 'place'> & { readonly place: number | null })[];
      })
    | null;
}

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;

/** Whole seconds until `at`, 0 once it passed. */
export const secondsUntil = (at: number, now: number): number =>
  Math.max(0, Math.ceil((at - now) / MS_PER_SECOND));

/** `seconds` as minutes and seconds, `0:41`. */
export function shortTime(seconds: number): string {
  const rest = String(seconds % SECONDS_PER_MINUTE).padStart(2, '0');
  return `${Math.floor(seconds / SECONDS_PER_MINUTE)}:${rest}`;
}

/** A text of any script beside another keeps to itself (first strong isolate). */
export const isolated = (text: string): string => `\u2068${text}\u2069`;

/** The one thing that holds the match up. */
export type RankedHold =
  | { readonly kind: 'countdown'; readonly cause: 'start' | 'resume'; readonly seconds: number }
  /** `by` is null where nobody told this client who paused, as after a reload. */
  | { readonly kind: 'paused'; readonly by: { readonly nick: string; readonly used: number } | null }
  /** `slow` in this and the next two: the player is there, on a computer too slow for the game, which
   *  goes on at its pace. `loads`: the player is there, and the game waits until theirs has caught up.
   *  `gaveUp`: the reader did, and only the other one's return is still open. */
  | {
      readonly kind: 'away';
      readonly nick: string;
      readonly seconds: number;
      readonly slow: boolean;
      readonly loads: boolean;
      readonly gaveUp: boolean;
    }
  /** The win is offered; `seconds` until it comes unasked, null once the player chose to wait. */
  | {
      readonly kind: 'claim';
      readonly nick: string;
      readonly seconds: number | null;
      readonly slow: boolean;
    }
  /** The match waits for this client; `over` once the opponent may take the win for it. `alone`: the
   *  opponent gave the match up, and only this client's return is still open. */
  | {
      readonly kind: 'awaited';
      readonly seconds: number;
      readonly slow: boolean;
      readonly over: boolean;
      readonly alone: boolean;
    }
  /** Nothing waits, but this client's world is still far from the match's present moment. */
  | { readonly kind: 'behind' };

/** A world further behind the relay's clock shows the past, as after a return; approximated. */
const BEHIND_TICKS = 15 * TICKS_PER_SECOND;

export function rankedHold(
  { room, countdown, absence, ownAbsence, self, opponent, decided }: MatchSession,
  clock: Pick<ClockState, 'paused' | 'by'> | null,
  now: number,
  /** Whom the clock waits for because of a slow computer, whether it waits for a player's world, and how
   *  far this world is behind it. */
  {
    slowNick = null,
    loads = () => false,
    behindTicks = 0,
  }: { slowNick?: string | null; loads?: (nick: string) => boolean; behindTicks?: number } = {},
): RankedHold | null {
  if (decided !== null || room?.phase !== 'playing') return null;
  if (countdown !== null && countdown.endsAt > now)
    return { kind: 'countdown', cause: countdown.cause, seconds: secondsUntil(countdown.endsAt, now) };
  if (clock?.paused === true) {
    const by = room.players.find((player) => player.nick === clock.by);
    return {
      kind: 'paused',
      by: by === undefined ? null : { nick: by.nick, used: RANKED_PAUSES - by.pausesLeft },
    };
  }
  if (absence !== null && opponent !== null) {
    const { nick } = opponent;
    const { claimable, autoClaimAt, endsAt } = absence;
    const slow = slowNick === nick;
    const gaveUp = self?.gaveUp === true;
    if (!claimable || gaveUp)
      return {
        kind: 'away',
        nick,
        seconds: secondsUntil(endsAt, now),
        slow,
        loads: loads(nick),
        gaveUp,
      };
    const seconds = autoClaimAt === null ? null : secondsUntil(autoClaimAt, now);
    return { kind: 'claim', nick, seconds, slow };
  }
  if (ownAbsence !== null) {
    const { claimable: over, endsAt } = ownAbsence;
    const alone = opponent?.gaveUp === true;
    return {
      kind: 'awaited',
      seconds: secondsUntil(endsAt, now),
      slow: slowNick !== null,
      over,
      alone,
    };
  }
  return behindTicks > BEHIND_TICKS ? { kind: 'behind' } : null;
}

/** The countdown the clock still owes, running or stopped by an absence; null once it ran out. */
export const countdownOwed = (
  { countdown, countdownOwed: owed }: MatchSession,
  now: number,
): MatchSession['countdownOwed'] => (countdown !== null && countdown.endsAt <= now ? null : owed);

/** Whether the relay takes no orders: while its clock stands for a pause, a countdown or a player
 *  (`clockHeld`), and not while it only crawls for a slow computer. */
export const ordersWait = (
  session: MatchSession,
  clock: Pick<ClockState, 'paused'> | null,
  clockHeld: boolean,
  now: number,
): boolean =>
  session.decided === null &&
  session.room?.phase === 'playing' &&
  (clock?.paused === true || clockHeld || countdownOwed(session, now) !== null);

/** What giving the match up now comes to. */
export type RankedExit =
  /** `points` is the change of the player's points, null where nobody told it. */
  | { readonly kind: 'loses'; readonly points: number | null }
  /** The opponent is away, and still in time to come back and win. */
  | { readonly kind: 'away'; readonly nick: string; readonly points: number | null }
  | { readonly kind: 'safe'; readonly nick: string };

export function rankedExit(
  { room, self, opponent, absence: told }: MatchSession,
  slowNick: string | null = null,
): RankedExit {
  // An opponent on a slow computer is there, and wins at once.
  const absence = slowNick !== null && slowNick === opponent?.nick ? null : told;
  if (absence?.claimable === true && opponent !== null) return { kind: 'safe', nick: opponent.nick };
  const stakes = self === null ? undefined : room?.stakes?.[self.account];
  const points = stakes === undefined || self === null ? null : bonusOfNext(self) - stakes.loss;
  return absence !== null && opponent !== null
    ? { kind: 'away', nick: opponent.nick, points }
    : { kind: 'loses', points };
}

/** What the player's next game of the season adds whatever its result. */
export const bonusOfNext = ({ games }: Pick<RankedStanding, 'games'>): number =>
  rankedBonus(games + 1) - rankedBonus(games);

/** The question before leaving, and whether its answer gives the match away. */
export function exitQuestion(exit: RankedExit): { readonly message: string; readonly confirm: string } {
  const copy = messages().rankedGame.exit;
  switch (exit.kind) {
    case 'safe':
      return { message: formatMessage(copy.safe, { nick: isolated(exit.nick) }), confirm: copy.leave };
    case 'away': {
      const nick = isolated(exit.nick);
      const message =
        exit.points === null
          ? formatMessage(copy.awayPlain, { nick })
          : formatMessage(copy.away, { nick, points: pointsChange(exit.points) });
      return { message, confirm: copy.leave };
    }
    case 'loses': {
      const message =
        exit.points === null
          ? copy.losesPlain
          : formatMessage(copy.loses, { points: pointsChange(exit.points) });
      return { message, confirm: copy.lose };
    }
  }
}

/** A change of points with its sign. */
export const pointsChange = (points: number): string => formatNumber(points, 0, 0, true, 'exceptZero');

/** A player of the result, own row first. */
export interface RankedResultRow {
  readonly nick: string;
  readonly account: string;
  readonly self: boolean;
  /** What the start revealed of the player; null where this client never heard it. */
  readonly seat: number | null;
  readonly nation: number | null;
  /** Before the match. */
  readonly before: { readonly points: number; readonly place: number | null };
  /** Once the points are counted. */
  readonly after: {
    readonly points: number;
    readonly place: number | null;
    /** What of the change came whatever the result. */
    readonly bonus: number;
  } | null;
}

/** How a decided match reads: `noResult` ended without one, `checking` waits for the recording's check. */
export type RankedVerdict = 'won' | 'lost' | 'noResult' | 'checking';

export interface RankedResultModel {
  readonly matchId: string;
  readonly verdict: RankedVerdict;
  /** Who won and why. */
  readonly sentence: string;
  readonly rows: readonly RankedResultRow[];
  /** What becomes of the points while they are not counted; null once they are. */
  readonly note: string | null;
}

/** The decided match; null while none is, or it is another's than the reveal's. `linkClosed`: the relay, which
 *  tells what became of the points, is gone for good. */
export function rankedResult(
  session: MatchSession,
  nick: string,
  linkClosed = false,
): RankedResultModel | null {
  const { decided, result } = session;
  if (decided === null) return null;
  const copy = messages().rankedGame.result;
  const verdict = verdictOf(session, nick);
  const changes = result?.state === 'rated' ? (result.changes ?? []) : [];
  const players = session.room?.players ?? [];
  const row = (who: string): RankedResultRow | null => {
    const change = changes.find((entry) => entry.nick === who);
    const player = players.find((entry) => entry.nick === who);
    const seated = session.reveal?.players.find((entry) => entry.nick === who);
    const known = {
      nick: who,
      self: who === nick,
      seat: seated?.seat ?? null,
      nation: seated?.nation ?? null,
    };
    if (change !== undefined)
      return {
        ...known,
        account: change.account,
        before: { points: change.before, place: change.placeBefore },
        after: { points: change.after, place: change.place, bonus: change.bonus },
      };
    return player === undefined
      ? null
      : {
          ...known,
          account: player.account,
          before: { points: player.rating, place: null },
          after: null,
        };
  };
  const nicks = session.reveal?.players.map((player) => player.nick) ?? players.map((player) => player.nick);
  const rows = [...nicks]
    .sort((a, b) => Number(b === nick) - Number(a === nick))
    .flatMap((who) => row(who) ?? []);
  const note =
    // The sentence of a match the relay left to the check says as much itself.
    changes.length > 0 || decided.reason === 'review'
      ? null
      : verdict === 'checking'
        ? copy.review
        : verdict === 'noResult' || result?.state === 'unrated'
          ? copy.unrated
          : linkClosed
            ? copy.later
            : result?.state === 'pending'
              ? copy.pending
              : copy.counting;
  return { matchId: decided.matchId, verdict, sentence: endingSentence(session), rows, note };
}

function verdictOf({ decided, result }: MatchSession, nick: string): RankedVerdict {
  if (decided?.reason === 'review' || result?.state === 'review') return 'checking';
  if (decided === null || decided.winner === null) return 'noResult';
  return decided.winner === nick ? 'won' : 'lost';
}

/** How the match ended for a seat of it; null while it is open, without a result or being checked. */
export function rankedOutcome(session: MatchSession, seat: number): 'victory' | 'defeat' | null {
  const player = session.reveal?.players.find((entry) => entry.seat === seat);
  const verdict = player === undefined ? null : verdictOf(session, player.nick);
  return verdict === 'won' ? 'victory' : verdict === 'lost' ? 'defeat' : null;
}

/** Who won and why, in the words of the match's page in the ranking. */
function endingSentence({ decided, reveal, room }: MatchSession): string {
  const { said } = messages().ranking.match;
  if (decided === null) return '';
  const { winner, reason } = decided;
  if (reason === 'review') return said.review;
  if (winner === null) {
    if (reason === 'server') return said.serverStopped;
    if (reason === 'absent') return said.bothAbsent;
    return reason === 'aborted' || reason === 'voided' ? said[reason] : said.nobody;
  }
  const loser = (reveal?.players ?? room?.players ?? []).find((player) => player.nick !== winner)?.nick ?? '';
  const template = reason === 'server' || reason === 'aborted' ? said.won : said[reason];
  return formatMessage(template, { winner: isolated(winner), loser: isolated(loser) });
}

/** The opponent's leaving the room of a decided match, where nobody reads the chat any more; null while they
 *  are there. */
export function opponentGone({ opponent }: Pick<MatchSession, 'opponent'>): string | null {
  return opponent === null || opponent.inside
    ? null
    : formatMessage(messages().rankedGame.result.gone, { nick: isolated(opponent.name) });
}
