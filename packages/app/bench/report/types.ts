/** The benchmarks' machine-readable result shapes (the `ON_BENCH_JSON` payload). Plain data only. */

/** The report layout the reader accepts; a layout change bumps it, and a report of any other version is
 *  refused rather than read. */
export const BENCH_REPORT_VERSION = 13;

/** One system's cost across a measured segment. `sharePct` is its share of the summed per-system
 *  time - the scale-invariant number a regression check can compare across machines. */
export interface SystemStat {
  readonly name: string;
  /** Summed cost over the segment's ticks divided by their count: what a system that works one tick
   *  in many (an AI seat every 24 ticks) really costs, which its median puts at zero. */
  readonly meanMs: number;
  readonly medianMs: number;
  readonly p95Ms: number;
  /** The system's single worst tick in the segment: what a lockstep session waits for. */
  readonly maxMs: number;
  readonly sharePct: number;
}

/** Wall cost of a whole instrumented `step()`. The per-system rows do not sum to it: the residual is
 *  scheduling plus the harness's own two `performance.now` calls per system. */
export interface TickStat {
  /** Mean tick time, the measured total divided by the ticks: the throughput a fast-forwarded game runs at. */
  readonly meanMs: number;
  readonly medianMs: number;
  readonly p95Ms: number;
  readonly p99Ms: number;
  readonly maxMs: number;
}

/** One of the run's slowest ticks: where a stutter came from, not how the average was spent. */
export interface SlowTick {
  /** The sim tick, as `sim.tick` read after the step. */
  readonly tick: number;
  readonly totalMs: number;
  /** The systems that cost most in that tick, heaviest first. */
  readonly systems: readonly { readonly name: string; readonly ms: number }[];
}

interface WorldCounts {
  readonly mapCells: { readonly width: number; readonly height: number };
  /** Live settlers at the start / end of the measured window. A gap means the medians span two
   *  populations - a resolving battle, or a settlement that grew across the run. */
  readonly settlersAtStart: number;
  readonly settlersAtEnd: number;
  readonly buildings: number;
}

/** The two benchmarks measure different worlds. The tag lets the comparison tool refuse to compare
 *  a synthetic run against a real map, which would silently report nonsense deltas. */
export type BenchWorld =
  | (WorldCounts & {
      readonly kind: 'synthetic';
      readonly settlements: number;
      readonly fightersPerSide: number;
      readonly hunters: number;
    })
  | (WorldCounts & {
      readonly kind: 'realMap';
      readonly mapId: string;
      /** Every seat the session runs under AI, ascending: the requested seats plus the map's own
       *  computer seats, which the browser session runs whatever `?computer=` lists. */
      readonly machineSeats: readonly number[];
      /** The session's canonical search (`BenchSession.search`): runs of different difficulties,
       *  tribes or rules never compare. */
      readonly session: string;
    });

/** Garbage collection inside one window, from V8's `gc` performance entries. */
export interface GcStat {
  readonly count: number;
  /** Summed pause time. */
  readonly ms: number;
  /** The longest single pause. */
  readonly maxMs: number;
}

/** One measured segment of the run (see `measure.ts` for why cost is reported along this axis). */
export interface BenchWindow {
  readonly index: number;
  /** Inclusive sim-tick bounds of the segment. */
  readonly fromTick: number;
  readonly toTick: number;
  readonly tickMs: TickStat;
  readonly systems: readonly SystemStat[];
  readonly population: {
    readonly settlers: number;
    /** The settlers in a soldier or hero job: the combat-scale axis the economy counts hide. */
    readonly fighters: number;
    readonly buildings: number;
    readonly resourceNodes: number;
  };
  /** Resident set size at the segment boundary, process-wide: it includes the harness's per-tick sample
   *  buffers, 8 bytes per system per measured tick, allocated before the first window. */
  readonly rssMb: number;
  /** V8 heap in use at the segment boundary, after the segment's own garbage was or was not collected. */
  readonly heapUsedMb: number;
  /** V8 heap in use after a forced full collection at the segment's end (`ON_BENCH_HEAP=retained`): what
   *  the world keeps alive, without garbage or the sample buffers, which live outside the heap. */
  readonly retainedHeapMb: number | null;
  /** Array-buffer backing stores (typed arrays, Buffers) outside the V8 heap after the same collection,
   *  less the harness's per-tick sample buffers: the world's typed-array state. */
  readonly retainedBuffersMb: number | null;
  readonly gc: GcStat;
  /** Main-thread CPU time (user + system) per tick, read at the segment's bounds. Unlike the wall
   *  tick it does not count time the thread waited for a core, so it moves less with machine load.
   *  It includes the harness's per-tick hooks and instrument, and excludes GC work on helper threads. */
  readonly cpuMsPerTick: number;
  /** V8 bytes allocated per tick (KiB), from the isolate's cumulative counter at the segment's bounds:
   *  nearly load-independent, the number allocation work moves. Includes the harness's own samples.
   *  Null on a runtime without the counter. */
  readonly allocKbPerTick: number | null;
}

/** Machine and run context; `trust.ts` turns it into a verdict. */
export interface BenchEnvironment {
  readonly node: string;
  readonly platform: string;
  readonly cpuModel: string;
  readonly cpuCount: number;
  /** 1-minute load average over cpu count, or null where the OS reports none (Windows gives zeros). */
  readonly loadPerCpu: number | null;
  readonly totalMemMb: number;
  readonly peakRssMb: number;
  readonly startedAt: string;
  readonly wallSeconds: number;
  /** Commit and working-tree state, so two reports from the same dirty tree are recognisable as such. */
  readonly rev: string | null;
  readonly dirty: boolean | null;
  /** The knobs actually in effect for this run. */
  readonly knobs: Readonly<Record<string, string>>;
  /** The machine-speed yardstick, run once before the first window and once after the last. */
  readonly calibrationMs: { readonly beforeMs: number; readonly afterMs: number };
}

/** The verdict from `assessTrust`. `warnings` carries one human line per failed check. */
export interface BenchTrust {
  readonly trustworthy: boolean;
  readonly warnings: readonly string[];
}

export interface BenchReport {
  readonly version: typeof BENCH_REPORT_VERSION;
  readonly world: BenchWorld;
  readonly ticks: {
    readonly warmup: number;
    readonly measured: number;
    readonly windows: number;
  };
  readonly tickMs: TickStat;
  /** Whole-run {@link BenchWindow.cpuMsPerTick} and {@link BenchWindow.allocKbPerTick}. */
  readonly cpuMsPerTick: number;
  readonly allocKbPerTick: number | null;
  /** {@link BenchWindow.retainedHeapMb} and {@link BenchWindow.retainedBuffersMb} before the first
   *  window; null unless measured. */
  readonly retainedHeapMbAtStart: number | null;
  readonly retainedBuffersMbAtStart: number | null;
  /** Whole-run per-system rows, heaviest median first. */
  readonly systems: readonly SystemStat[];
  /** The run's slowest ticks, slowest first. */
  readonly slowestTicks: readonly SlowTick[];
  /** Per system, how many slow ticks (over {@link SLOW_TICK_FACTOR} times the median) it topped. Omits
   *  systems that topped none. */
  readonly stutterSources: readonly { readonly name: string; readonly slowTicks: number }[];
  /** Always at least one entry; the growth tables print only when there are several. */
  readonly windows: readonly BenchWindow[];
  readonly environment: BenchEnvironment;
  readonly trust: BenchTrust;
  /** The measured run's end state - two runs of the same world must report the same hash. */
  readonly stateHash: string;
  /** The computer seats' statistics, read off the sim's history after the measured run; null for a
   *  synthetic world or with `ON_BENCH_STATS=off`. */
  readonly players: PlayerStatsReport | null;
}

/** One good's flow of a seat, units since the game began and per minute over the rate window. */
export interface SeatGoodStat {
  readonly good: string;
  readonly produced: number;
  readonly consumed: number;
  readonly producedPerMinute: number;
  readonly consumedPerMinute: number;
  readonly stock: number;
}

/** One seat at a checkpoint, as its latest history sample at or before it holds it. */
export interface SeatCheckpoint {
  readonly seat: number;
  /** The sample's tick. */
  readonly tick: number;
  /** The history's totals by name: population split, idle, housing, buildings, the ledger's counters. */
  readonly totals: Readonly<Record<string, number>>;
  readonly score: {
    readonly military: number;
    readonly economy: number;
    readonly settlement: number;
    readonly total: number;
  };
  /** Fighters by the weapon and armor good they hold, `none` for an empty slot. */
  readonly soldiers: readonly {
    readonly weapon: string;
    readonly armor: string;
    readonly soldiers: number;
    readonly meanFightPoints: number;
  }[];
  readonly buildings: readonly {
    readonly type: string;
    readonly standing: number;
    readonly staffed: number;
    readonly posts: number;
  }[];
  /** Every good with a flow or a stock, most produced per minute first. */
  readonly goods: readonly SeatGoodStat[];
}

/** One seat's war over the whole run: its dead by cause, the persons it killed by kind, and the
 *  buildings it razed and lost by type. */
export interface SeatWar {
  readonly seat: number;
  readonly deaths: Readonly<Record<string, number>>;
  readonly killed: Readonly<Record<string, number>>;
  readonly razed: Readonly<Record<string, number>>;
  readonly lost: Readonly<Record<string, number>>;
}

/** One seat's goods that changed players over the whole run, units by good: what trade agreements paid
 *  its traders and took from them, and what its people took out of and put into a store another player
 *  shares. A shared unit leaving the seat's own store counts as `sharedOut` too. */
export interface SeatExchange {
  readonly seat: number;
  readonly tradedIn: Readonly<Record<string, number>>;
  readonly tradedOut: Readonly<Record<string, number>>;
  readonly sharedIn: Readonly<Record<string, number>>;
  readonly sharedOut: Readonly<Record<string, number>>;
}

/** One producing building type of a seat at the run's end. A building's rate is every unit it produced
 *  since it last became standing, goods summed, per game minute of that time: an upgraded one counts its
 *  current tier alone. One under upgrade or standing too short a time is left out of the rates. */
export interface SeatBuildingOutput {
  readonly type: string;
  readonly standing: number;
  /** Standing buildings with posts and no worker bound, and ones stopped by a full shelf. */
  readonly unstaffed: number;
  readonly outputFull: number;
  readonly rated: number;
  readonly perMinute: { readonly min: number; readonly mean: number; readonly max: number } | null;
}

export interface SeatBuildings {
  readonly seat: number;
  /** Every building type that produced anything, by type id. */
  readonly types: readonly SeatBuildingOutput[];
}

export interface PlayerStatsReport {
  /** The game minutes per-minute rates and the economy score look back over. */
  readonly rateWindowMinutes: number;
  /** The asked game minutes ascending, then the run's end. */
  readonly checkpoints: readonly {
    readonly label: string;
    readonly seats: readonly SeatCheckpoint[];
  }[];
  readonly war: readonly SeatWar[];
  readonly exchange: readonly SeatExchange[];
  /** At the run's end. */
  readonly buildings: readonly SeatBuildings[];
}
