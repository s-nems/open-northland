import { readFileSync } from 'node:fs';
import type { Profiler } from 'node:inspector';
import { Session } from 'node:inspector/promises';
import { fileURLToPath } from 'node:url';
import { byCodepoint } from './profile.js';
import { formatLocation, resolveLocation } from './profile-location.js';

/**
 * Exact call counts per function from V8's precise coverage. Unlike a sampled profile they are
 * deterministic and independent of machine load, so they show work done more often than needed and
 * prove a reduction in it. Counting deoptimizes everything as it starts and keeps calls out of
 * inlining, so each call made in the source counts once, inlined or not, and the counted ticks run
 * many times slower than normal ones: their timings mean nothing.
 */

const FILE_SCHEME = 'file://';
const ANONYMOUS = '(anonymous)';

export interface CallCount {
  readonly name: string;
  readonly location: string;
  readonly calls: number;
}

export interface CallCounter {
  /** Counts since the last take, and resets them. */
  take(): Promise<readonly Profiler.ScriptCoverage[]>;
  stop(): Promise<void>;
}

/** Start counting every call in the process. Start it before warm-up: the deoptimization it causes
 *  should settle before the counted ticks, though counts stay exact either way. */
export async function startCallCounting(): Promise<CallCounter> {
  const session = new Session();
  session.connect();
  await session.post('Profiler.enable');
  await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: false });
  return {
    take: async () => (await session.post('Profiler.takePreciseCoverage')).result,
    stop: async () => {
      await session.post('Profiler.stopPreciseCoverage');
      session.disconnect();
    },
  };
}

/** 0-based line and column of a character offset, from the line starts of a script read off disk. */
type OffsetResolver = (offset: number) => { readonly line: number; readonly column: number };

function offsetResolver(url: string): OffsetResolver | null {
  if (!url.startsWith(FILE_SCHEME)) return null;
  let text: string;
  try {
    text = readFileSync(fileURLToPath(url), 'utf8');
  } catch {
    return null;
  }
  const starts = [0];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return (offset) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if ((starts[mid] ?? 0) <= offset) low = mid;
      else high = mid - 1;
    }
    return { line: low, column: offset - (starts[low] ?? 0) };
  };
}

/** Functions called at least once, most calls first, source-mapped like the profile tables. A
 *  script's own top-level body is left out. */
export function summarizeCalls(coverage: readonly Profiler.ScriptCoverage[]): readonly CallCount[] {
  const counts: CallCount[] = [];
  for (const script of coverage) {
    let resolver: OffsetResolver | null | undefined;
    for (const fn of script.functions) {
      const range = fn.ranges[0];
      if (range === undefined || range.count === 0 || (fn.functionName === '' && range.startOffset === 0)) {
        continue;
      }
      if (resolver === undefined) resolver = offsetResolver(script.url);
      const at = resolver?.(range.startOffset);
      const location =
        at === undefined
          ? `${script.url === '' ? '(native)' : script.url}@${range.startOffset}`
          : formatLocation(resolveLocation(script.url, at.line, at.column));
      counts.push({
        name: fn.functionName === '' ? ANONYMOUS : fn.functionName,
        location,
        calls: range.count,
      });
    }
  }
  return counts.sort(
    (a, b) => b.calls - a.calls || byCodepoint(a.location, b.location) || byCodepoint(a.name, b.name),
  );
}

/** The `.calls.json` a counted run writes, which `ON_BENCH_CALLS_BEFORE` reads back. */
export interface StoredCalls {
  readonly ticks: number;
  readonly stateHash: string;
  readonly functions: readonly CallCount[];
}

function isCallCount(value: unknown): value is CallCount {
  if (typeof value !== 'object' || value === null) return false;
  const { name, location, calls } = value as Record<string, unknown>;
  return typeof name === 'string' && typeof location === 'string' && typeof calls === 'number';
}

export function readStoredCalls(path: string): StoredCalls {
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
  const fields = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  const { ticks, stateHash, functions } = fields;
  if (
    typeof ticks !== 'number' ||
    typeof stateHash !== 'string' ||
    !Array.isArray(functions) ||
    !functions.every(isCallCount)
  ) {
    throw new Error(`${path} is not a call count file this tool writes`);
  }
  return { ticks, stateHash, functions };
}

export interface CallDelta {
  readonly name: string;
  /** The source file: lines move when the code between two runs changes. */
  readonly file: string;
  readonly beforePerTick: number;
  readonly afterPerTick: number;
}

/** Per function, matched by name and source file, the largest change in calls per tick first. */
export function callDeltas(before: StoredCalls, after: StoredCalls): readonly CallDelta[] {
  const rows = new Map<string, { name: string; file: string; before: number; after: number }>();
  const add = (counts: StoredCalls, side: 'before' | 'after'): void => {
    for (const fn of counts.functions) {
      const file = fn.location.replace(/:\d+$/, '');
      const key = `${fn.name}\u0000${file}`;
      const row = rows.get(key) ?? { name: fn.name, file, before: 0, after: 0 };
      row[side] += fn.calls / Math.max(counts.ticks, 1);
      rows.set(key, row);
    }
  };
  add(before, 'before');
  add(after, 'after');
  return [...rows.values()]
    .map((row) => ({ name: row.name, file: row.file, beforePerTick: row.before, afterPerTick: row.after }))
    .filter((row) => row.beforePerTick !== row.afterPerTick)
    .sort(
      (a, b) =>
        Math.abs(b.afterPerTick - b.beforePerTick) - Math.abs(a.afterPerTick - a.beforePerTick) ||
        byCodepoint(a.file, b.file) ||
        byCodepoint(a.name, b.name),
    );
}
