import { spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { sessionOfCheckpoint } from './checkpoint-stamp.js';
import { loadPerCpu } from './environment.js';
import { intEnv, numberEnv, stringEnv } from './knobs.js';
import {
  formatPairs,
  formatSuite,
  type PairRepeat,
  type PairSuiteRow,
  type PairSummary,
  readReport,
  summarizePairs,
} from './report/index.js';
import { benchOutDir } from './store.js';

/**
 * Two checkouts' built `bench:map` programs run at the same time - `npm run bench:pair`. Sequential runs
 * on a shared machine compare two different machines; running side by side cancels the drift, and
 * alternating which side launches first cancels the launch order. `scripts/bench/pair.mjs` is the argv
 * wrapper; every other bench knob in the environment reaches both sides unchanged.
 *
 * `ON_BENCH_PAIR_CHECKPOINTS`, a comma list, runs the pair once per checkpoint and ends with one row
 * each. Without a session knob each checkpoint runs the session it was taken under, passed to both
 * sides as `ON_BENCH_SESSION` so a side built before checkpoints named their session reads it too.
 */

const PROGRAM = 'packages/app/dist-tsc/bench/map-tick.js';
const DEFAULT_REPEATS = 3;
/** How long the load gate waits before running anyway; a shared machine may never fall quiet. */
const DEFAULT_LOAD_WAIT_S = 600;
const LOAD_POLL_MS = 10_000;
const MS_PER_S = 1000;
/** Knobs the wrapper owns per side, or that would make the two sides write the same files. */
const PER_SIDE_KNOBS = ['ON_BENCH_JSON', 'ON_BENCH_CHECKPOINTS'] as const;

type Side = 'a' | 'b';

function checkout(name: string): string {
  const path = stringEnv(name, '');
  if (path === '') throw new Error(`${name} is not set`);
  if (!existsSync(join(path, PROGRAM))) {
    throw new Error(`${path} has no built ${PROGRAM}; run 'npx tsc --build' in that checkout first`);
  }
  return path;
}

/** The checkpoints to pair at: the suite's list, or the one `ON_BENCH_CHECKPOINT` names (null for a
 *  built world). A missing one would make both sides build and write it at once, so each must exist. */
function checkpoints(): readonly (string | null)[] {
  const suite = stringEnv('ON_BENCH_PAIR_CHECKPOINTS', '');
  const single = stringEnv('ON_BENCH_CHECKPOINT', '');
  if (suite !== '' && single !== '') {
    throw new Error('ON_BENCH_PAIR_CHECKPOINTS lists the checkpoints; unset ON_BENCH_CHECKPOINT');
  }
  const paths = suite === '' ? [single] : suite.split(',').map((path) => path.trim());
  for (const path of paths) {
    if (path !== '' && !existsSync(path)) {
      throw new Error(`checkpoint ${path} does not exist; write it with npm run bench:map first`);
    }
  }
  // Each side runs in its own checkout, so a relative path would name two different files.
  return paths.map((path) => (path === '' ? null : resolve(path)));
}

function checkedEnvironment(): NodeJS.ProcessEnv {
  for (const knob of PER_SIDE_KNOBS) {
    if (stringEnv(knob, '') !== '') throw new Error(`bench:pair sets no ${knob}; unset it`);
  }
  const content = stringEnv('ON_CONTENT_DIR', '');
  if (content === '' || !existsSync(content)) throw new Error(`ON_CONTENT_DIR '${content}' does not exist`);
  return process.env;
}

/** Both sides' environment at one checkpoint. */
function environmentAt(base: NodeJS.ProcessEnv, checkpoint: string | null): NodeJS.ProcessEnv {
  if (checkpoint === null) return base;
  const session = sessionOfCheckpoint(checkpoint);
  return {
    ...base,
    ON_BENCH_CHECKPOINT: checkpoint,
    ...(session === null ? {} : { ON_BENCH_SESSION: session }),
  };
}

/** Waits until the 1-minute load per cpu is below `maxLoad`, or `waitS` has passed; returns the load. */
async function loadGate(maxLoad: number | null, waitS: number): Promise<number | null> {
  const deadline = performance.now() + waitS * MS_PER_S;
  let load = loadPerCpu();
  while (maxLoad !== null && load !== null && load >= maxLoad) {
    if (performance.now() >= deadline) {
      console.log(`pair: load ${load.toFixed(2)}/cpu still over ${maxLoad} after ${waitS} s; running anyway`);
      break;
    }
    await sleep(LOAD_POLL_MS);
    load = loadPerCpu();
  }
  return load;
}

/** One side's running bench: `done` settles when it exits, `stop` ends it early. */
interface Run {
  readonly done: Promise<void>;
  stop(): void;
}

function launch(path: string, env: NodeJS.ProcessEnv, report: string, log: string): Run {
  const fd = openSync(log, 'w');
  const child = spawn(process.execPath, [PROGRAM], {
    cwd: path,
    env: { ...env, ON_BENCH_JSON: report },
    stdio: ['ignore', fd, fd],
  });
  const done = new Promise<void>((resolve, fail) => {
    child.on('error', fail);
    child.on('exit', (code, signal) => {
      closeSync(fd);
      if (code === 0) resolve();
      else fail(new Error(`${path} exited with ${signal ?? code}; see ${log}`));
    });
  });
  const stop = (): void => {
    if (child.exitCode === null && child.signalCode === null) child.kill();
  };
  return { done, stop };
}

/** Both sides of one repeat; when one fails the other is stopped before the failure is reported, so no
 *  orphan keeps loading the machine. */
async function runSides(runs: readonly Run[]): Promise<void> {
  try {
    await Promise.all(runs.map((run) => run.done));
  } catch (err) {
    for (const run of runs) run.stop();
    await Promise.allSettled(runs.map((run) => run.done));
    throw err;
  }
}

/** A fresh directory: reports of an earlier pair under the same name must not be mixed in. */
function outputDir(): string {
  const name = stringEnv('ON_BENCH_PAIR_NAME', new Date().toISOString().replace(/[:.]/g, '-'));
  const dir = join(benchOutDir(), 'pair', name);
  if (existsSync(dir) && readdirSync(dir).length > 0) {
    throw new Error(`${dir} already holds a pair; choose another ON_BENCH_PAIR_NAME`);
  }
  return dir;
}

interface PairPlan {
  readonly paths: Record<Side, string>;
  readonly repeats: number;
  readonly maxLoad: number | null;
  readonly waitS: number;
}

/** Every repeat of one pair, its reports and logs under `dir`. */
async function runPair(plan: PairPlan, env: NodeJS.ProcessEnv, dir: string): Promise<PairSummary> {
  mkdirSync(dir, { recursive: true });
  const results: PairRepeat[] = [];
  for (let repeat = 1; repeat <= plan.repeats; repeat++) {
    const load = await loadGate(plan.maxLoad, plan.waitS);
    const order: readonly Side[] = repeat % 2 === 1 ? ['a', 'b'] : ['b', 'a'];
    console.log(
      `pair: repeat ${repeat}/${plan.repeats}, ${order.join(' then ').toUpperCase()}, load ${load?.toFixed(2) ?? 'n/a'}/cpu`,
    );
    const file = (side: Side, ext: string): string => join(dir, `r${repeat}-${side}${ext}`);
    await runSides(
      order.map((side) => launch(plan.paths[side], env, file(side, '.json'), file(side, '.log'))),
    );
    const read = (side: Side) =>
      readReport(JSON.parse(readFileSync(file(side, '.json'), 'utf8')), file(side, '.json'));
    results.push({ a: read('a'), b: read('b') });
  }
  return summarizePairs(results);
}

async function main(): Promise<void> {
  const paths: Record<Side, string> = { a: checkout('ON_BENCH_PAIR_A'), b: checkout('ON_BENCH_PAIR_B') };
  const env = checkedEnvironment();
  const points = checkpoints();
  // 0 turns the gate off, as unset does: no load is below it.
  const loadKnob = numberEnv('ON_BENCH_PAIR_LOAD');
  const plan: PairPlan = {
    paths,
    repeats: intEnv('ON_BENCH_PAIR_REPEATS', DEFAULT_REPEATS, 1),
    maxLoad: loadKnob === null || loadKnob === 0 ? null : loadKnob,
    waitS: intEnv('ON_BENCH_PAIR_LOAD_WAIT', DEFAULT_LOAD_WAIT_S, 0),
  };
  const dir = outputDir();
  console.log(`pair: A ${paths.a}\npair: B ${paths.b}\npair: reports under ${dir}`);

  const suite: PairSuiteRow[] = [];
  for (const [index, checkpoint] of points.entries()) {
    const name = checkpoint === null ? 'built' : basename(checkpoint);
    if (points.length > 1) console.log(`\npair: checkpoint ${index + 1}/${points.length}, ${name}`);
    const subdir = points.length > 1 ? join(dir, `${index + 1}-${name}`) : dir;
    const summary = await runPair(plan, environmentAt(env, checkpoint), subdir);
    console.log(`\n${formatPairs(summary)}\n`);
    suite.push({ checkpoint: name, summary });
  }
  if (suite.length > 1) console.log(`${formatSuite(suite)}\n`);
}

await main().catch((err: unknown) => {
  console.error(`bench:pair: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
