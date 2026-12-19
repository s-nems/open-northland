import {
  components,
  type DeathLogEntry,
  type PlayerCombatSummary,
  type PlayerHistoryView,
  type PlayerLedger,
  type ScoreSample,
  TICKS_PER_MINUTE,
} from '@open-northland/sim';
import type { SessionHost } from '@open-northland/world/session/host';

/** The host calls the statistics reads use. */
export type StatisticsHost = Pick<
  SessionHost,
  | 'playerLedger'
  | 'playerHistory'
  | 'playerDeathLog'
  | 'playerCombat'
  | 'playerScore'
  | 'playerBuildings'
  | 'content'
>;

export interface StatisticsViewer {
  /** The seat whose interface is shown: the player's own, or the one an observer switched to. */
  readonly seat: number | null;
  readonly matchOver: boolean;
}

/** During a match a viewer reads only the seat whose interface it shows; once the match is over, any
 *  seat. An observer reads a player's statistics by switching to that player's interface. */
export function maySeeStatistics(viewer: StatisticsViewer, seat: number): boolean {
  return viewer.matchOver || viewer.seat === seat;
}

/** The time ranges the window offers, in game minutes; `null` is the whole game. */
export const STATISTICS_RANGES_MINUTES = [10, 30, 60, 120, null] as const;
export type StatisticsRange = (typeof STATISTICS_RANGES_MINUTES)[number];

/** The range a window opens on before the player picks one. */
export const DEFAULT_STATISTICS_RANGE: StatisticsRange = 60;

export function rangeStartTick(range: StatisticsRange, nowTick: number): number {
  return range === null ? 0 : Math.max(0, nowTick - range * TICKS_PER_MINUTE);
}

/** A range longer than the game so far shows nothing the whole game does not, so it is not offered. */
export function rangeOffered(range: StatisticsRange, nowTick: number): boolean {
  return range === null || range * TICKS_PER_MINUTE <= nowTick;
}

/** The range shown for the player's `chosen` one: the whole game until the game outgrows it. */
export function shownRange(chosen: StatisticsRange, nowTick: number): StatisticsRange {
  return rangeOffered(chosen, nowTick) ? chosen : null;
}

/** How many history samples the game has taken by `tick`: the sample of a minute's tick is taken while
 *  the sim steps from that tick, so it shows from the tick after. */
export function samplesTaken(tick: number): number {
  return Math.floor(Math.max(0, tick - 1) / components.HISTORY_SAMPLE_TICKS);
}

export interface SeatStatistics {
  readonly seat: number;
  readonly fromTick: number;
  /** Cumulative counters, the trades the history does not sample included. */
  readonly ledger: PlayerLedger;
  readonly history: PlayerHistoryView;
  readonly score: readonly ScoreSample[];
  /** Every death the log keeps, whatever the range: a post a death vacated stays vacant past it. */
  readonly deaths: readonly DeathLogEntry[];
  readonly combat: PlayerCombatSummary;
}

/** Everything the statistics window draws for `seat` over `range`, or null when `viewer` may not see
 *  that seat's statistics. */
export async function readSeatStatistics(
  host: StatisticsHost,
  viewer: StatisticsViewer,
  seat: number,
  range: StatisticsRange,
  nowTick: number,
): Promise<SeatStatistics | null> {
  if (!maySeeStatistics(viewer, seat)) return null;
  const fromTick = rangeStartTick(range, nowTick);
  const [ledger, history, score, deaths, combat] = await Promise.all([
    host.playerLedger(seat),
    host.playerHistory(seat, fromTick),
    host.playerScore(seat, fromTick),
    host.playerDeathLog(seat, 0),
    host.playerCombat(seat),
  ]);
  return { seat, fromTick, ledger, history, score, deaths, combat };
}
