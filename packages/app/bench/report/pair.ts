/**
 * Side-by-side repeats in, per-metric B/A ratios out (`npm run bench:pair`). Both sides of a repeat ran
 * at the same time, so machine drift cancels within a repeat; the median over repeats alternating the
 * launch order cancels which side got the faster cores.
 */
import { compareReports } from './compare.js';
import { type Column, table } from './table.js';
import type { BenchReport, BenchWindow } from './types.js';

/** One repeat: checkout A's and checkout B's report of the same run. */
export interface PairRepeat {
  readonly a: BenchReport;
  readonly b: BenchReport;
}

/** The heap and the array buffers the world keeps after the last window's full collection. */
function retainedTotalMb(window: BenchWindow | undefined): number | null {
  const heap = window?.retainedHeapMb ?? null;
  const buffers = window?.retainedBuffersMb ?? null;
  return heap === null || buffers === null ? null : heap + buffers;
}

const PAIR_METRICS: readonly (readonly [string, (report: BenchReport) => number | null])[] = [
  ['tick mean', (r) => r.tickMs.meanMs],
  ['tick p99', (r) => r.tickMs.p99Ms],
  ['cpu ms/tick', (r) => r.cpuMsPerTick],
  ['alloc KB/tick', (r) => r.allocKbPerTick],
  ['retained heap MB', (r) => r.windows.at(-1)?.retainedHeapMb ?? null],
  ['retained total MB', (r) => retainedTotalMb(r.windows.at(-1))],
];

export interface PairMetric {
  readonly name: string;
  readonly a: readonly (number | null)[];
  readonly b: readonly (number | null)[];
  /** B/A per repeat; null where either side did not measure the metric or A measured zero. */
  readonly ratios: readonly (number | null)[];
  /** Over the repeats with a ratio; null when none has one. */
  readonly median: number | null;
  readonly min: number | null;
  readonly max: number | null;
}

/** One system's whole-run mean, the median over repeats per side. */
export interface PairSystem {
  readonly name: string;
  readonly aMs: number;
  readonly bMs: number;
  /** Median of the per-repeat B/A; null when A measured zero in every repeat. */
  readonly ratio: number | null;
}

export interface PairSummary {
  readonly metrics: readonly PairMetric[];
  /** Every system either side measured, the largest change in milliseconds first. */
  readonly systems: readonly PairSystem[];
  /** Per repeat, whether A and B ended in the same state. */
  readonly hashesMatch: readonly boolean[];
  /** Per repeat, whether either side's report flagged itself untrustworthy. */
  readonly untrusted: readonly boolean[];
  readonly notes: readonly string[];
}

function median(sorted: readonly number[]): number | null {
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid];
  if (upper === undefined) return null;
  const lower = sorted[mid - 1];
  return sorted.length % 2 === 1 || lower === undefined ? upper : (lower + upper) / 2;
}

function ratio(a: number | null, b: number | null): number | null {
  return a === null || b === null || a === 0 ? null : b / a;
}

function medianOf(values: readonly number[]): number | null {
  return median([...values].sort((x, y) => x - y));
}

function pairSystems(repeats: readonly PairRepeat[]): readonly PairSystem[] {
  const names = new Set(repeats.flatMap((r) => [...r.a.systems, ...r.b.systems].map((s) => s.name)));
  const meanOf = (report: BenchReport, name: string): number =>
    report.systems.find((s) => s.name === name)?.meanMs ?? 0;
  return [...names]
    .map((name) => {
      const a = repeats.map((r) => meanOf(r.a, name));
      const b = repeats.map((r) => meanOf(r.b, name));
      const ratios = a.flatMap((av, i) => {
        const r = ratio(av, b[i] ?? null);
        return r === null ? [] : [r];
      });
      return { name, aMs: medianOf(a) ?? 0, bMs: medianOf(b) ?? 0, ratio: medianOf(ratios) };
    })
    .sort((x, y) => Math.abs(y.bMs - y.aMs) - Math.abs(x.bMs - x.aMs) || (x.name < y.name ? -1 : 1));
}

/** Throws when any two reports are not comparable, with the comparison tool's own reason. */
export function summarizePairs(repeats: readonly PairRepeat[]): PairSummary {
  const first = repeats.at(0);
  if (first === undefined) throw new Error('no repeats to summarize');
  for (const [index, { a, b }] of repeats.entries()) {
    compareReports(a, b);
    // Every repeat must have run the same world as the first, or the median mixes two scenarios.
    if (index > 0) compareReports(first.a, a);
  }

  const metrics = PAIR_METRICS.map(([name, value]): PairMetric => {
    const a = repeats.map((r) => value(r.a));
    const b = repeats.map((r) => value(r.b));
    const ratios = a.map((av, i) => ratio(av, b[i] ?? null));
    const known = ratios.filter((r): r is number => r !== null).sort((x, y) => x - y);
    return { name, a, b, ratios, median: median(known), min: known.at(0) ?? null, max: known.at(-1) ?? null };
  });

  const notes: string[] = [];
  const systems = pairSystems(repeats);
  for (const side of ['a', 'b'] as const) {
    if (new Set(repeats.map((r) => r[side].stateHash)).size > 1) {
      notes.push(
        `side ${side.toUpperCase()} ended in different states across repeats: the run is not deterministic`,
      );
    }
  }
  return {
    metrics,
    systems,
    hashesMatch: repeats.map((r) => r.a.stateHash === r.b.stateHash),
    untrusted: repeats.map((r) => !r.a.trust.trustworthy || !r.b.trust.trustworthy),
    notes,
  };
}

function pct(value: number | null): string {
  if (value === null) return 'n/a';
  const delta = (value - 1) * 100;
  return `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%`;
}

function num(value: number | null): string {
  return value === null ? 'n/a' : value.toFixed(3);
}

const PAIR_COLUMNS: readonly Column[] = [
  { header: 'metric', width: -18 },
  { header: 'repeat', width: 7 },
  { header: 'A', width: 12 },
  { header: 'B', width: 12 },
  { header: 'B/A', width: 9 },
];

const TOP_MOVED_SYSTEMS = 8;

function movedSystems(summary: PairSummary): readonly string[] {
  return [
    `systems that moved most (mean ms per tick, median over repeats)`,
    ...summary.systems
      .slice(0, TOP_MOVED_SYSTEMS)
      .map(
        (s) =>
          `  ${s.name.padEnd(28)} A ${s.aMs.toFixed(3).padStart(8)}  B ${s.bMs.toFixed(3).padStart(8)}  ` +
          `B-A ${(s.bMs - s.aMs >= 0 ? '+' : '') + (s.bMs - s.aMs).toFixed(3)}  B/A ${pct(s.ratio)}`,
      ),
  ];
}

export function formatPairs(summary: PairSummary): string {
  // Metrics neither side measured (the retained heap without ON_BENCH_HEAP) are left out.
  const metrics = summary.metrics.filter((m) => m.ratios.some((r) => r !== null));
  const rows: string[][] = [];
  for (const metric of metrics) {
    metric.ratios.forEach((r, i) => {
      rows.push([metric.name, `${i + 1}`, num(metric.a[i] ?? null), num(metric.b[i] ?? null), pct(r)]);
    });
  }
  const hashes = summary.hashesMatch.map((same, i) => `${i + 1} ${same ? 'same' : 'DIFFERENT'}`).join(', ');
  const untrusted = summary.untrusted.flatMap((u, i) => (u ? [`${i + 1}`] : []));
  return [
    ...table(PAIR_COLUMNS, rows),
    '',
    ...metrics.map(
      (m) =>
        `${m.name.padEnd(17)} median B/A ${pct(m.median).padStart(7)}   spread ${pct(m.min)}..${pct(m.max)}`,
    ),
    ...movedSystems(summary),
    `state hash A vs B: ${hashes}`,
    ...(untrusted.length === 0 ? [] : [`untrustworthy report in repeat(s) ${untrusted.join(', ')}`]),
    ...summary.notes,
  ].join('\n');
}

/** One checkpoint of a suite: where it ran and its pair summary. */
export interface PairSuiteRow {
  readonly checkpoint: string;
  readonly summary: PairSummary;
}

const SUITE_METRICS = ['tick mean', 'tick p99', 'cpu ms/tick', 'alloc KB/tick'] as const;

function geometricMean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  let logSum = 0;
  for (const value of values) logSum += Math.log(value);
  return Math.exp(logSum / values.length);
}

/** One row per checkpoint of its median B/A, and their geometric mean. */
export function formatSuite(rows: readonly PairSuiteRow[]): string {
  const medianOfMetric = (summary: PairSummary, name: string): number | null =>
    summary.metrics.find((m) => m.name === name)?.median ?? null;
  const columns: readonly Column[] = [
    { header: 'checkpoint', width: -28 },
    ...SUITE_METRICS.map((name) => ({ header: name, width: 15 })),
    { header: 'state hash', width: 12 },
  ];
  const body = rows.map((row) => [
    row.checkpoint,
    ...SUITE_METRICS.map((name) => pct(medianOfMetric(row.summary, name))),
    row.summary.hashesMatch.every(Boolean) ? 'same' : 'DIFFERENT',
  ]);
  const mean = [
    'geometric mean',
    ...SUITE_METRICS.map((name) =>
      pct(
        geometricMean(
          rows.flatMap((row) => {
            const value = medianOfMetric(row.summary, name);
            return value === null || value <= 0 ? [] : [value];
          }),
        ),
      ),
    ),
    rows.every((row) => row.summary.hashesMatch.every(Boolean)) ? 'all same' : 'DIFFERENT',
  ];
  return [`suite: median B/A per checkpoint`, ...table(columns, [...body, mean])].join('\n');
}
