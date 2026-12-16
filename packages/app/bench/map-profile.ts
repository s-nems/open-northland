// First, so the sim it is evaluated before reads the switch.
import './sim-asserts.js';
import {
  type CallCount,
  callDeltas,
  readStoredCalls,
  type StoredCalls,
  startCallCounting,
  summarizeCalls,
} from './call-counts.js';
import { intEnv, stringEnv } from './knobs.js';
import { knobRecord, mapBenchKnobs, mapBenchWorld, worldSourceLines } from './map-world.js';
import { marchKnobRecord, marchKnobs, marchProbe } from './march-order.js';
import { measureWindows } from './measure.js';
import { mirrorProbeFromEnv } from './mirror-probe.js';
import {
  allocationCallTree,
  type CallTree,
  type CpuCapture,
  captureAllocationProfile,
  captureCpuProfile,
  cpuCallTree,
  DEFAULT_ALLOCATION_SAMPLING_INTERVAL_BYTES,
  summarizeCallTree,
} from './profile.js';
import { focusAttribution, narrowToSystem, parseFocus, systemBreakdown } from './profile-attribution.js';
import {
  formatCallDeltas,
  formatCalls,
  formatFocus,
  formatProfile,
  formatReport,
  formatSpikes,
  formatSystemBreakdown,
} from './report/index.js';
import { reportFrom } from './run.js';
import { busiestTickSpans, tickSpikes } from './spike-profile.js';
import { benchOutDir, type ProfileKind, storeProfile } from './store.js';

/**
 * The function-level CPU profile of the same real-map world `npm run bench:map` measures -
 * `npm run bench:profile`. The per-system table says which system got slower; V8's sampler says
 * which function inside it burns the time. Both views cover the same ticks here, so they can be
 * read against each other. `ON_BENCH_PROFILE=alloc` samples allocations instead of CPU: which
 * function makes the garbage the window's GC columns pay for. CPU mode also breaks the
 * `ON_BENCH_SPIKE_TICKS` longest-running ticks down by function (see `spike-profile.ts`). Both print
 * each system's cost with its heaviest functions; `ON_BENCH_PROFILE_SYSTEM` narrows the tables to one
 * system's subtree and `ON_BENCH_PROFILE_FOCUS` splits one function's cost by its callers (see
 * `profile-attribution.ts`). `ON_BENCH_PROFILE=calls` counts every call instead (see `call-counts.ts`).
 *
 * The `ON_BENCH_MARCH_*` knobs (see `march-order.ts`) profile a group attack-move; start the profile
 * at the order with `ON_BENCH_WARMUP` so the march fills the sampled ticks.
 *
 * Pair it with `ON_BENCH_CHECKPOINT`/`ON_BENCH_SKIP` (see `map-world.ts`) to profile late-game ticks
 * without rebuilding the settlement for every attempt; `ON_BENCH_CHECKPOINT` may name a mark file a
 * `bench:map` run wrote. It takes no `ON_BENCH_CHECKPOINTS`: a checkpoint written inside the profiled
 * ticks would be profiled with them.
 *
 * Two caveats the numbers carry: sampling and the per-system instrument's own clock reads are inside
 * the profile, so absolute times run above an uninstrumented tick; and the report is printed, not
 * stored, so a profiled run can never become a `bench:compare` baseline.
 */

/** Long enough to sample a hotspot, short enough to keep the `.cpuprofile` openable in DevTools. */
const DEFAULT_PROFILED_TICKS = 2_000;
/** The profile covers one segment: the per-system table beside it describes those same ticks. */
const PROFILE_WINDOWS = 1;
const DEFAULT_SPIKE_TICKS = 5;
const DEFAULT_CALLS_TOP = 60;

function profileKind(): ProfileKind {
  const kind = stringEnv('ON_BENCH_PROFILE', 'cpu');
  if (kind !== 'cpu' && kind !== 'alloc' && kind !== 'calls') {
    throw new Error(`ON_BENCH_PROFILE must be cpu, alloc or calls, got '${kind}'`);
  }
  return kind;
}

/** What a profiled run hands back: the raw profile is what gets stored. */
interface Profiled<T> {
  readonly raw: unknown;
  readonly result: T;
  /** Null for call counts, which have no call tree. */
  readonly tree: CallTree | null;
  /** Only for call counts. */
  readonly counts: readonly CallCount[] | null;
  /** Null unless a CPU profile, the only one with sample times to cut at a tick. */
  readonly cpu: CpuCapture | null;
}

/** Profile one run with the sampler `kind` names. Call counting starts before `warmUp` and counts
 *  only `run`; the samplers start after it. */
async function profiled<T>(
  kind: ProfileKind,
  warmUp: () => void,
  run: () => Promise<T>,
): Promise<Profiled<T>> {
  switch (kind) {
    case 'cpu': {
      warmUp();
      const { result, ...cpu } = await captureCpuProfile(run);
      return { raw: cpu.profile, result, tree: cpuCallTree(cpu.profile), counts: null, cpu };
    }
    case 'alloc': {
      warmUp();
      const interval = intEnv('ON_BENCH_ALLOC_INTERVAL', DEFAULT_ALLOCATION_SAMPLING_INTERVAL_BYTES, 1);
      const { profile, result } = await captureAllocationProfile(run, interval);
      return { raw: profile, result, tree: allocationCallTree(profile), counts: null, cpu: null };
    }
    case 'calls': {
      const counter = await startCallCounting();
      try {
        warmUp();
        await counter.take();
        const result = await run();
        const counts = summarizeCalls(await counter.take());
        return { raw: null, result, tree: null, counts, cpu: null };
      } finally {
        await counter.stop();
      }
    }
  }
}

/** The tables of a sampled profile, narrowed to `ON_BENCH_PROFILE_SYSTEM` when set. The focus splits by
 *  system itself, so it always reads the whole profile. */
function sampledTables(tree: CallTree, ticks: number): readonly string[] {
  const system = stringEnv('ON_BENCH_PROFILE_SYSTEM', '');
  const focus = stringEnv('ON_BENCH_PROFILE_FOCUS', '');
  const scoped = system === '' ? tree : narrowToSystem(tree, system);
  const summary = summarizeCallTree(scoped);
  return [
    ...(system === ''
      ? []
      : [`narrowed to system '${system}': the self, total and file tables hold its subtree only`]),
    formatProfile(summary, ticks),
    ...(system === '' ? [formatSystemBreakdown(systemBreakdown(tree), tree.unit)] : []),
    ...(focus === '' ? [] : [formatFocus(focusAttribution(tree, parseFocus(focus)), tree.unit)]),
  ];
}

async function main(): Promise<void> {
  const knobs = mapBenchKnobs(DEFAULT_PROFILED_TICKS);
  const kind = profileKind();
  const spikeTicks = intEnv('ON_BENCH_SPIKE_TICKS', DEFAULT_SPIKE_TICKS, 0);
  if (knobs.checkpointMarks.length > 0) {
    throw new Error(
      'bench:profile takes no ON_BENCH_CHECKPOINTS; write the marks with bench:map and name one ' +
        'with ON_BENCH_CHECKPOINT',
    );
  }

  const startedAtMs = Date.now();
  const startMs = performance.now();
  const world = await mapBenchWorld(knobs, knobs.warmupTicks + knobs.measuredTicks);
  for (const line of worldSourceLines(world, knobs)) console.log(line);
  const marching = marchKnobs();
  const march = marching === null ? null : marchProbe(world.sim, marching, world.startTick);
  // Snapshots taken, as the app's worker takes them, keep the state only they keep (walk legs).
  const mirror = mirrorProbeFromEnv(world.sim);
  const afterTick = (): void => {
    march?.afterStep();
    mirror?.tick();
  };

  // Warm up outside the profile: cold-start tiering would otherwise dominate the sample counts.
  const warmUp = (): void => {
    for (let i = 0; i < knobs.warmupTicks; i++) {
      world.sim.step();
      afterTick();
    }
  };

  const {
    raw,
    tree,
    counts,
    cpu,
    result: measured,
  } = await profiled(kind, warmUp, () =>
    measureWindows(world.sim, {
      warmupTicks: 0,
      measuredTicks: knobs.measuredTicks,
      windows: PROFILE_WINDOWS,
      afterTick,
    }),
  );

  const report = reportFrom({
    measurement: measured,
    world: {
      kind: 'realMap',
      mapId: knobs.session.mapId,
      machineSeats: world.machineSeats,
      session: knobs.session.search,
      mapCells: world.mapCells,
      settlersAtStart: measured.settlersAtStart,
      settlersAtEnd: measured.settlersAtEnd,
      buildings: measured.buildings,
    },
    knobs: { ...knobRecord(knobs), ...marchKnobRecord(marching), ON_BENCH_PROFILE: kind },
    ticks: { warmup: knobs.warmupTicks, measured: knobs.measuredTicks },
    stateHash: world.sim.hashState(),
    startedAtMs,
    wallSeconds: (performance.now() - startMs) / 1000,
  });

  const stored: StoredCalls | null =
    counts === null ? null : { ticks: knobs.measuredTicks, stateHash: report.stateHash, functions: counts };
  const written = storeProfile(benchOutDir(), report, kind, stored ?? raw);
  if (stored !== null) {
    // Counting keeps the code unoptimized, so its timings describe nothing worth printing.
    const top = intEnv('ON_BENCH_CALLS_TOP', DEFAULT_CALLS_TOP, 1);
    console.log(`\n${formatCalls(stored.functions, stored.ticks, top)}\n`);
    const beforePath = stringEnv('ON_BENCH_CALLS_BEFORE', '');
    if (beforePath !== '') {
      const before = readStoredCalls(beforePath);
      console.log(`${formatCallDeltas(before, stored, callDeltas(before, stored), top)}\n`);
    }
  } else if (tree !== null) {
    for (const section of sampledTables(tree, knobs.measuredTicks)) console.log(`\n${section}`);
    console.log(`\n${formatReport(report)}\n`);
  }
  if (cpu !== null && spikeTicks > 0) {
    console.log(`${formatSpikes(tickSpikes(cpu, busiestTickSpans(cpu, measured, spikeTicks)))}\n`);
  }
  console.log(`${kind} profile written to ${written}`);
  console.log(`state hash: ${report.stateHash}\n`);
  if (march !== null) for (const line of march.report(measured)) console.log(line);

  if (tree !== null && ![...tree.self.values()].some((cost) => cost > 0))
    throw new Error('the profiler sampled nothing over the measured ticks');
  if (report.systems.length === 0) throw new Error('the measured ticks ran no systems');
}

await main();
