import { type ChildProcess, fork } from 'node:child_process';
import { join } from 'node:path';
import { OOM_SCORE_FILE, type RerunJob, type RerunReport } from './report.js';

/** The share of the memory limit V8 may fill with objects: the rest is its young generation, the world's
 *  typed arrays and the program. */
const HEAP_SHARE = 0.6;
/** How long a killed process may take to report its end before the run settles without it. */
const KILL_GRACE_MS = 5000;
/** All it is told of the server's environment, which holds secrets: what Windows opens sockets with, and an
 *  operator's own certificates. */
const PASSED_ON = ['SystemRoot', 'NODE_EXTRA_CA_CERTS'];

export interface RerunLimits {
  readonly memoryMb: number;
  /** Wall-clock time, the start of the process and the content's download included. */
  readonly timeoutMs: number;
}

/** The longest war a relay takes, 11700 orders to 500 soldiers each, needed 683 MB with a line of Chinese chat, which
 *  doubles the recording's text in memory. A match of 100 minutes took 5 minutes on a busy laptop. */
export const RERUN_LIMITS: RerunLimits = { memoryMb: 1024, timeoutMs: 30 * 60_000 };

/** Runs one match again and says what came of it. It never throws. */
export interface RerunRunner {
  run(job: Omit<RerunJob, 'memoryMb'>): Promise<RerunReport>;
  /** Ends the run going on. */
  stop(): void;
}

/**
 * Runs each match in a process of its own that ends with it. Whatever a recording makes the game do, the
 * server loses at most that process, whose memory and time are limited.
 */
export class RerunProcess implements RerunRunner {
  private end: ((report: RerunReport) => void) | null = null;
  private stopped = false;

  constructor(
    /** The program of `child/main.ts`, bundled. */
    private readonly script: string,
    private readonly limits: RerunLimits,
  ) {}

  run(job: Omit<RerunJob, 'memoryMb'>): Promise<RerunReport> {
    if (this.stopped) return Promise.resolve({ kind: 'stopped' });
    const { memoryMb, timeoutMs } = this.limits;
    const child = fork(this.script, [], {
      execArgv: [`--max-old-space-size=${Math.floor(memoryMb * HEAP_SHARE)}`, ...confining(job)],
      env: Object.fromEntries(PASSED_ON.map((name) => [name, process.env[name]])),
      // V8's report of a full heap would land in the server's JSON log.
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    return new Promise((resolve) => {
      let grace: NodeJS.Timeout | null = null;
      let outcome: RerunReport | null = null;
      const settle = (report: RerunReport): void => {
        clearTimeout(timer);
        if (grace !== null) clearTimeout(grace);
        this.end = null;
        resolve(report);
      };
      /** The next run waits for this process and its memory to go. */
      const end = (report: RerunReport): void => {
        outcome ??= report;
        if (!isRunning(child)) {
          settle(outcome);
          return;
        }
        child.kill('SIGKILL');
        grace ??= setTimeout(() => settle(outcome ?? report), KILL_GRACE_MS);
      };
      const timer = setTimeout(
        () => end({ kind: 'unfinished', note: `not over after ${Math.round(timeoutMs / 1000)} seconds` }),
        timeoutMs,
      );
      this.end = end;
      child.on('message', (report: RerunReport) => end(report));
      child.on('error', (error) => end({ kind: 'unfinished', note: `it did not start: ${error.message}` }));
      child.on('exit', (code, signal) =>
        settle(outcome ?? { kind: 'unfinished', note: diedBy(code, signal) }),
      );
      child.send({ ...job, memoryMb } satisfies RerunJob, () => {
        // A process that is gone already is heard of by its exit.
      });
    });
  }

  stop(): void {
    this.stopped = true;
    this.end?.({ kind: 'stopped' });
  }
}

/** The flags that keep a run from everything on the disk but its program, its recording and the content cache,
 *  and from starting processes: the user it shares with the server may read the database and the secrets. */
function confining({ recording, cacheDir }: Pick<RerunJob, 'recording' | 'cacheDir'>): readonly string[] {
  // With the wildcard also while there is no such directory yet.
  const cache = join(cacheDir, '*');
  return [
    '--permission',
    ...[recording, cache].map((path) => `--allow-fs-read=${path}`),
    ...[OOM_SCORE_FILE, cache].map((path) => `--allow-fs-write=${path}`),
    // Node 22 does not know this one and leaves the network open; later versions close it.
    ...(process.allowedNodeEnvironmentFlags.has('--allow-net') ? ['--allow-net'] : []),
  ];
}

/** V8 aborts a process whose heap is full. */
function diedBy(code: number | null, signal: NodeJS.Signals | null): string {
  if (signal === 'SIGABRT' || signal === 'SIGTRAP') return 'it ran out of memory';
  return signal === null ? `its process ended with code ${code}` : `its process was killed by ${signal}`;
}

function isRunning(child: ChildProcess): boolean {
  return child.pid !== undefined && child.exitCode === null && child.signalCode === null;
}
