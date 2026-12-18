import { TICKS_PER_MINUTE } from '@open-northland/sim';
import { intListEnv, stringEnv } from '../knobs.js';

/** What the map benchmark reads of the computer seats' statistics after its measured run. */
export interface PlayerStatsKnobs {
  /** `ON_BENCH_STATS`: on unless `off`. */
  readonly enabled: boolean;
  /** `ON_BENCH_STATS_MINUTES`: game minutes to print a checkpoint at, ascending; the end always prints. */
  readonly minutes: readonly number[];
  /** `ON_BENCH_STATS_DUMP`: a directory each seat's whole history is written to as JSON, or null. */
  readonly dumpDir: string | null;
}

const ON = 'on';
const OFF = 'off';

export function playerStatsKnobs(): PlayerStatsKnobs {
  const value = stringEnv('ON_BENCH_STATS', ON);
  if (value !== ON && value !== OFF) {
    throw new Error(`ON_BENCH_STATS must be '${ON}' or '${OFF}', got '${value}'`);
  }
  const dump = stringEnv('ON_BENCH_STATS_DUMP', '');
  return {
    enabled: value === ON,
    minutes: intListEnv('ON_BENCH_STATS_MINUTES', 1),
    dumpDir: dump === '' ? null : dump,
  };
}

/** Refuses a checkpoint past the run's last tick before any tick is spent. */
export function checkStatsReachable(knobs: PlayerStatsKnobs, lastTick: number): void {
  const late = knobs.minutes.filter((minute) => minute * TICKS_PER_MINUTE > lastTick);
  if (knobs.enabled && late.length > 0) {
    throw new Error(
      `ON_BENCH_STATS_MINUTES ${late.join(', ')} fall past this run's last tick ${lastTick} ` +
        `(${Math.floor(lastTick / TICKS_PER_MINUTE)} game minutes)`,
    );
  }
}

export function playerStatsKnobRecord(knobs: PlayerStatsKnobs): Readonly<Record<string, string>> {
  return {
    ON_BENCH_STATS: knobs.enabled ? ON : OFF,
    ON_BENCH_STATS_MINUTES: knobs.minutes.join(','),
    ON_BENCH_STATS_DUMP: knobs.dumpDir ?? '',
  };
}
