/**
 * The benchmarks' pure statistics: raw per-system timing samples in, report rows out. Kept free of
 * timing and sim construction so it unit-tests without running a sim (`test/bench/report.test.ts`,
 * in the normal suite).
 */
import {
  BENCH_REPORT_VERSION,
  type BenchEnvironment,
  type BenchReport,
  type BenchTrust,
  type BenchWindow,
  type BenchWorld,
  type PlayerStatsReport,
  type SlowTick,
  type SystemStat,
  type TickStat,
} from './types.js';

/** How many of the slowest ticks a report names, and how many systems each names. Enough to see whether
 *  a stutter has one source or many across a long run. */
const SLOWEST_TICKS = 10;
const SYSTEMS_PER_SLOW_TICK = 3;
/** A tick this many times the median counts as a stutter: at x3 speed one such tick costs a frame. */
export const SLOW_TICK_FACTOR = 2;

/** Timing samples in milliseconds, one per tick: the harness keeps them in typed arrays sized to the run. */
export type Samples = readonly number[] | Float64Array;

function sum(samples: Samples): number {
  let total = 0;
  for (const ms of samples) total += ms;
  return total;
}

/** A sorted copy; a typed array's own sort is numeric. */
function sortedCopy(samples: Samples): Float64Array {
  return Float64Array.from(samples).sort();
}

/**
 * Nearest-rank percentile of a timing sample (`p` in 0..100). Nearest-rank (not interpolated) keeps
 * every reported number an actually-observed tick cost, and needs no special case for tiny windows.
 * Returns 0 for an empty sample.
 */
export function percentile(samples: Samples, p: number): number {
  return sortedPercentile(sortedCopy(samples), p);
}

function sortedPercentile(sorted: Float64Array, p: number): number {
  const rank = Math.ceil((p / 100) * sorted.length);
  const index = Math.min(sorted.length - 1, Math.max(0, rank - 1));
  return sorted[index] ?? 0; // empty sample -> 0
}

/** Whole-tick spread from one sort: a long run holds tens of thousands of samples. */
function tickStat(samples: Samples): TickStat {
  const sorted = sortedCopy(samples);
  const sumMs = sum(samples);
  return {
    meanMs: samples.length === 0 ? 0 : sumMs / samples.length,
    medianMs: sortedPercentile(sorted, 50),
    p95Ms: sortedPercentile(sorted, 95),
    p99Ms: sortedPercentile(sorted, 99),
    maxMs: sorted.at(-1) ?? 0,
  };
}

/** One segment's folded rows. Shares are share-of-segment, so a window's rows sum within that window. */
export interface Segment {
  readonly tickMs: TickStat;
  readonly systems: readonly SystemStat[];
}

/** The fold every window and the whole run share. Rows come out heaviest mean first, ties broken
 *  by name so a report is stable across runs. */
export function summarizeSegment(perSystem: ReadonlyMap<string, Samples>, tickSamples: Samples): Segment {
  const rows = [...perSystem].map(([name, samples]) => {
    const sorted = sortedCopy(samples);
    const sumMs = sum(samples);
    return {
      name,
      sumMs,
      meanMs: samples.length === 0 ? 0 : sumMs / samples.length,
      medianMs: sortedPercentile(sorted, 50),
      p95Ms: sortedPercentile(sorted, 95),
      maxMs: sorted.at(-1) ?? 0,
    };
  });
  const total = rows.reduce((sum, r) => sum + r.sumMs, 0);

  const systems: SystemStat[] = rows
    // A zero total (an empty window) would make every share NaN - report 0 instead.
    .map(({ sumMs, ...r }) => ({ ...r, sharePct: total === 0 ? 0 : (sumMs / total) * 100 }))
    // Codepoint order, not localeCompare: ICU collation varies by environment (AGENTS.md).
    .sort((a, b) => b.meanMs - a.meanMs || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  return { tickMs: tickStat(tickSamples), systems };
}

/** The slowest measured ticks with the systems that filled them. Ties keep the earlier tick, so the
 *  list is stable for a given run. `firstTick` is the sim tick of the first sample. */
export function slowestTicks(
  perSystem: ReadonlyMap<string, Samples>,
  tickSamples: Samples,
  firstTick: number,
): readonly SlowTick[] {
  return Array.from(tickSamples, (totalMs, index) => ({ totalMs, index }))
    .sort((a, b) => b.totalMs - a.totalMs || a.index - b.index)
    .slice(0, SLOWEST_TICKS)
    .map(({ totalMs, index }) => ({
      tick: firstTick + index,
      totalMs,
      systems: [...perSystem]
        .map(([name, samples]) => ({ name, ms: samples[index] ?? 0 }))
        .sort((a, b) => b.ms - a.ms || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
        .slice(0, SYSTEMS_PER_SLOW_TICK),
    }));
}

/** Which system topped each slow tick, counted per system, most often first. */
export function stutterSources(
  perSystem: ReadonlyMap<string, Samples>,
  tickSamples: Samples,
): readonly { readonly name: string; readonly slowTicks: number }[] {
  const threshold = percentile(tickSamples, 50) * SLOW_TICK_FACTOR;
  const counts = new Map<string, number>();
  for (const [index, totalMs] of tickSamples.entries()) {
    if (totalMs <= threshold) continue;
    let top: { name: string; ms: number } | null = null;
    for (const [name, samples] of perSystem) {
      const ms = samples[index] ?? 0;
      if (top === null || ms > top.ms) top = { name, ms };
    }
    if (top !== null) counts.set(top.name, (counts.get(top.name) ?? 0) + 1);
  }
  return [...counts]
    .map(([name, slowTicks]) => ({ name, slowTicks }))
    .sort((a, b) => b.slowTicks - a.slowTicks || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** Fold the whole run into the report. `perSystem` holds one sample per system per measured tick;
 *  `tickSamples` one per measured tick. */
export function summarize(
  perSystem: ReadonlyMap<string, Samples>,
  tickSamples: Samples,
  meta: {
    readonly world: BenchWorld;
    readonly ticks: BenchReport['ticks'];
    /** The sim tick of the first measured sample. */
    readonly firstTick: number;
    readonly cpuMsPerTick: number;
    readonly allocKbPerTick: number | null;
    readonly retainedHeapMbAtStart: number | null;
    readonly retainedBuffersMbAtStart: number | null;
    readonly windows: readonly BenchWindow[];
    readonly environment: BenchEnvironment;
    readonly trust: BenchTrust;
    readonly stateHash: string;
    readonly players: PlayerStatsReport | null;
  },
): BenchReport {
  const { tickMs, systems } = summarizeSegment(perSystem, tickSamples);
  return {
    version: BENCH_REPORT_VERSION,
    world: meta.world,
    ticks: meta.ticks,
    tickMs,
    cpuMsPerTick: meta.cpuMsPerTick,
    allocKbPerTick: meta.allocKbPerTick,
    retainedHeapMbAtStart: meta.retainedHeapMbAtStart,
    retainedBuffersMbAtStart: meta.retainedBuffersMbAtStart,
    systems,
    slowestTicks: slowestTicks(perSystem, tickSamples, meta.firstTick),
    stutterSources: stutterSources(perSystem, tickSamples),
    windows: meta.windows,
    environment: meta.environment,
    trust: meta.trust,
    stateHash: meta.stateHash,
    players: meta.players,
  };
}

/** A system's mean cost in the first window against the last - the growth axis. `factor` is null when
 *  the first window measured zero, where a ratio would be meaningless rather than infinite. */
export interface SystemGrowth {
  readonly name: string;
  readonly firstMs: number;
  readonly lastMs: number;
  readonly factor: number | null;
  readonly lastSharePct: number;
}

/** First-vs-last window per system, heaviest last window first. Empty for a single-window run. */
export function systemGrowth(windows: readonly BenchWindow[]): readonly SystemGrowth[] {
  const first = windows.at(0);
  const last = windows.at(-1);
  if (first === undefined || last === undefined || first === last) return [];

  const firstMsByName = new Map(first.systems.map((s) => [s.name, s.meanMs]));
  return last.systems.map((s) => {
    const firstMs = firstMsByName.get(s.name) ?? 0;
    return {
      name: s.name,
      firstMs,
      lastMs: s.meanMs,
      factor: firstMs === 0 ? null : s.meanMs / firstMs,
      lastSharePct: s.sharePct,
    };
  });
}
