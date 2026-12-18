import {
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
  'playerLedger' | 'playerHistory' | 'playerDeathLog' | 'playerCombat' | 'playerScore'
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

export function rangeStartTick(range: StatisticsRange, nowTick: number): number {
  return range === null ? 0 : Math.max(0, nowTick - range * TICKS_PER_MINUTE);
}

export interface SeatStatistics {
  readonly seat: number;
  readonly fromTick: number;
  /** Cumulative counters, the trades the history does not sample included. */
  readonly ledger: PlayerLedger;
  readonly history: PlayerHistoryView;
  readonly score: readonly ScoreSample[];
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
    host.playerDeathLog(seat, fromTick),
    host.playerCombat(seat),
  ]);
  return { seat, fromTick, ledger, history, score, deaths, combat };
}
