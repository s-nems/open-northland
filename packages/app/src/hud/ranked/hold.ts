import type { ClockState } from '@open-northland/net-client';
import { RANKED_PAUSES } from '@open-northland/net-protocol';
import { TICKS_PER_SECOND } from '@open-northland/sim';
import type { MatchSession } from './session.js';

/** What holds a ranked match up, derived from what the relay last said of it. `now` is on the session's
 *  clock. */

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

/** The one thing that holds the match up. */
export type RankedHold =
  | { readonly kind: 'countdown'; readonly cause: 'start' | 'resume'; readonly seconds: number }
  /** `by` is null where nobody told this client who paused, as after a reload. */
  | { readonly kind: 'paused'; readonly by: { readonly nick: string; readonly used: number } | null }
  /** `slow`: the opponent's computer cannot keep up. `loads`: their game is catching up. `gaveUp`: this player
   *  gave up, and the opponent's return still decides. */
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
