// First, so the sim it is evaluated before reads the switch.
import './sim-asserts.js';
import { intEnv, stringEnv } from './knobs.js';
import { knobRecord, mapBenchKnobs, mapBenchWorld, worldSourceLines } from './map-world.js';
import { marchKnobRecord, marchKnobs, marchProbe } from './march-order.js';
import { measureWindows } from './measure.js';
import { mirrorProbeFromEnv } from './mirror-probe.js';
import { collectPlayerStats, dumpPlayerHistories } from './players/collect.js';
import { checkStatsReachable, playerStatsKnobRecord, playerStatsKnobs } from './players/knobs.js';
import type { BenchWindow } from './report/index.js';
import { publishReport, reportFrom } from './run.js';

/**
 * The sim's per-system benchmark on a REAL decoded map - `npm run bench:map`. It profiles the session
 * `?map=magiczny_las&player=observer&computer=0,1,2,3,4,5&fog=classic` headless (the knobs change map, seats
 * and rules), over enough ticks for the AI to build a settlement, and reports how each system's cost
 * grows as it does. `npm run bench:sim`
 * measures a synthetic world with isolated axes; this one measures the world the game is actually
 * played on, with its scenery, resource nodes and six competing AI seats.
 *
 * Needs generated content. `scripts/bench/map.mjs` hard-fails without it rather than skipping, so a
 * run that measured nothing cannot be mistaken for a clean one.
 *
 * Knobs (env, all optional): `ON_BENCH_SESSION` (a browser URL or its query, the whole session) or
 * the per-field `ON_BENCH_MAP`, `ON_BENCH_SEATS` (a count or a comma list), `ON_BENCH_TRIBES`,
 * `ON_BENCH_SEED`, `ON_BENCH_PROGRESSION` and `ON_BENCH_NEEDS` (`on`/`off`), `ON_BENCH_TICKS`, `ON_BENCH_WARMUP`,
 * `ON_BENCH_WINDOWS`, `ON_BENCH_SYNC_DIGEST` (fold the per-tick sync digest, the lockstep session's
 * cost), `ON_BENCH_MIRROR` (sample the snapshot delta path, see `mirror-probe.ts`; `take` times the worker's side
 * alone) with
 * `ON_BENCH_MIRROR_BATCH` (ticks per delta, default 1), `ON_BENCH_MIRROR_DIGEST` (carry the truth digest),
 * `ON_BENCH_MIRROR_SPLIT` (time each frame index reader), `ON_BENCH_MIRROR_PARITY` (random batches,
 * indexes checked per delta) and `ON_BENCH_MIRROR_BREAKDOWN` (what the deltas are made of),
 * `ON_BENCH_HEAP=retained` (a full gc at each window end, reporting the heap and array buffers that survive it),
 * `ON_BENCH_CHECKPOINT`, `ON_BENCH_SKIP` and `ON_BENCH_CHECKPOINTS` (see `map-world.ts`), the
 * `ON_BENCH_MARCH_*` group attack-move (see `march-order.ts`),
 * `ON_BENCH_JSON=<path>` (write the machine-readable report), and the computer seats' statistics read
 * after the run: `ON_BENCH_STATS=off`, `ON_BENCH_STATS_MINUTES` and `ON_BENCH_STATS_DUMP` (see
 * `players/knobs.ts`).
 */

/** Far enough in for the AI to leave its opening build order and start straining the systems that
 *  scale with settlement size. `ON_BENCH_TICKS=50000` covers a full build-out. */
const DEFAULT_MEASURED_TICKS = 20_000;
/** Enough segments to read a curve without turning the table into a log. */
const DEFAULT_WINDOWS = 10;
const RETAINED_HEAP = 'retained';

function retainedHeapKnob(): boolean {
  const value = stringEnv('ON_BENCH_HEAP', '');
  if (value !== '' && value !== RETAINED_HEAP) {
    throw new Error(`ON_BENCH_HEAP must be '${RETAINED_HEAP}' or unset, got '${value}'`);
  }
  return value === RETAINED_HEAP;
}

function progressLine(window: BenchWindow, total: number): string {
  return (
    `window ${window.index + 1}/${total}  ticks ${window.fromTick}..${window.toTick}  ` +
    `mean ${window.tickMs.meanMs.toFixed(3)} ms  median ${window.tickMs.medianMs.toFixed(3)} ms  p99 ${window.tickMs.p99Ms.toFixed(3)} ms  ` +
    `max ${window.tickMs.maxMs.toFixed(3)} ms  cpu ${window.cpuMsPerTick.toFixed(3)} ms  ` +
    `alloc ${window.allocKbPerTick?.toFixed(1) ?? 'n/a'} KB  gc ${window.gc.ms.toFixed(0)} ms  ` +
    `settlers ${window.population.settlers}  fighters ${window.population.fighters}  ` +
    `buildings ${window.population.buildings}  rss ${window.rssMb} MB` +
    (window.retainedHeapMb === null || window.retainedBuffersMb === null
      ? ''
      : `  retained heap ${window.retainedHeapMb.toFixed(1)} MB + buffers ${window.retainedBuffersMb.toFixed(1)} MB`)
  );
}

async function main(): Promise<void> {
  const knobs = mapBenchKnobs(DEFAULT_MEASURED_TICKS);
  const windows = intEnv('ON_BENCH_WINDOWS', DEFAULT_WINDOWS, 1);
  const retainedHeap = retainedHeapKnob();
  const stats = playerStatsKnobs();

  const startedAtMs = Date.now();
  const startMs = performance.now();
  const world = await mapBenchWorld(knobs, knobs.warmupTicks + knobs.measuredTicks);
  for (const line of worldSourceLines(world, knobs)) console.log(line);
  checkStatsReachable(stats, world.startTick + knobs.warmupTicks + knobs.measuredTicks);
  const marching = marchKnobs();
  const march = marching === null ? null : marchProbe(world.sim, marching, world.startTick);
  const mirror = mirrorProbeFromEnv(world.sim);

  const measurement = await measureWindows(world.sim, {
    warmupTicks: knobs.warmupTicks,
    measuredTicks: knobs.measuredTicks,
    windows,
    retainedHeap,
    // A multi-hour run must report progress rather than go silent for an hour.
    onWindow: (window) => {
      console.log(progressLine(window, windows));
      if (mirror !== null) for (const line of mirror.windowLines()) console.log(line);
    },
    afterTick: () => {
      world.afterStep();
      march?.afterStep();
      mirror?.tick();
    },
  });

  // Read off the sampled history once the measured ticks are done, so no measured tick pays for it.
  const players = stats.enabled ? collectPlayerStats(world.sim, world.machineSeats, stats.minutes) : null;
  const report = reportFrom({
    measurement,
    world: {
      kind: 'realMap',
      mapId: knobs.session.mapId,
      machineSeats: world.machineSeats,
      session: knobs.session.search,
      mapCells: world.mapCells,
      settlersAtStart: measurement.settlersAtStart,
      settlersAtEnd: measurement.settlersAtEnd,
      buildings: measurement.buildings,
    },
    knobs: {
      ...knobRecord(knobs),
      ...marchKnobRecord(marching),
      ON_BENCH_WINDOWS: `${windows}`,
      ON_BENCH_HEAP: retainedHeap ? RETAINED_HEAP : '',
      ...playerStatsKnobRecord(stats),
    },
    ticks: { warmup: knobs.warmupTicks, measured: knobs.measuredTicks },
    stateHash: world.sim.hashState(),
    startedAtMs,
    wallSeconds: (performance.now() - startMs) / 1000,
    players,
  });

  publishReport(report);
  if (stats.dumpDir !== null) {
    for (const path of dumpPlayerHistories(world.sim, world.machineSeats, stats.dumpDir)) {
      console.log(`seat history written to ${path}`);
    }
  }
  if (march !== null) for (const line of march.report(measurement)) console.log(line);

  // The run must have profiled a populated map with work to do. Whether the settlement GREW is
  // reported in the window table rather than checked: that depends on the tick count, so a check
  // would fail an honest short diagnostic run instead of catching a broken world.
  if (report.systems.length === 0) throw new Error('the measured ticks ran no systems');
  if (report.world.settlersAtStart === 0) throw new Error(`${knobs.session.mapId} started with no settlers`);
  if ((report.windows.at(-1)?.population.resourceNodes ?? 0) === 0) {
    throw new Error(`${knobs.session.mapId} ended with no resource nodes`);
  }
}

await main();
