/** The CPU or allocation profile's stdout tables. The `.cpuprofile` / `.heapprofile` beside them is
 *  the machine-readable twin, loadable in Chrome DevTools (and a CPU profile in Speedscope) for the
 *  call tree this flattens. */
import type { CallCount, CallDelta, StoredCalls } from '../call-counts.js';
import type { FunctionCost, ProfileSummary } from '../profile.js';
import {
  type CallerCost,
  type FocusAttribution,
  PASS_THROUGH_SHARE,
  type SystemCost,
} from '../profile-attribution.js';
import type { TickSpike } from '../spike-profile.js';
import { type Column, table } from './table.js';

const TOP_FUNCTIONS = 40;
const TOP_FILES = 25;

const TOP_SYSTEMS = 20;
const TOP_SYSTEM_FUNCTIONS = 5;
const TOP_CALLERS = 15;

const SPIKE_TOP_SELF = 10;
const SPIKE_TOP_TOTAL = 15;

const BYTES_PER_KB = 1024;

function functionColumns(unit: ProfileSummary['unit']): readonly Column[] {
  return [
    { header: 'function', width: -34 },
    { header: `self ${unit}`, width: 10 },
    { header: 'self %', width: 9 },
    { header: `total ${unit}`, width: 11 },
    { header: 'total %', width: 9 },
    { header: '  file:line', width: -60 },
  ];
}

function fileColumns(unit: ProfileSummary['unit']): readonly Column[] {
  return [
    { header: 'file', width: -70 },
    { header: `self ${unit}`, width: 10 },
    { header: 'self %', width: 9 },
  ];
}

function amount(value: number): string {
  return value.toFixed(1);
}

function pct(value: number): string {
  return `${value.toFixed(1)}%`;
}

function functionRows(
  functions: readonly FunctionCost[],
  top = TOP_FUNCTIONS,
): readonly (readonly string[])[] {
  return functions
    .slice(0, top)
    .map((f) => [
      f.name,
      amount(f.self),
      pct(f.selfPct),
      amount(f.total),
      pct(f.totalPct),
      `  ${f.location}`,
    ]);
}

function headline(summary: ProfileSummary, ticks: number): readonly string[] {
  const where = `across ${summary.functions.length} function(s)`;
  switch (summary.unit) {
    case 'ms':
      return [
        `cpu profile: ${amount(summary.sampled)} ms sampled ${where}`,
        // Unavoidable here, and large enough to distort a share read off this table.
        'harness frames included: node:inspector is the profiler stopping itself',
      ];
    case 'KB':
      return [
        `allocation profile: ${amount(summary.sampled / BYTES_PER_KB)} MB allocated ${where}, ` +
          `${amount(summary.sampled / Math.max(ticks, 1))} KB per tick, collected objects included`,
        "harness allocations included: the per-system instrument's samples and the profiler's own",
      ];
  }
}

/** `ticks` is how many ticks the profile covers, for the allocation profile's per-tick rate. */
export function formatProfile(summary: ProfileSummary, ticks: number): string {
  const cost = summary.unit === 'ms' ? 'time' : 'allocation';
  return [
    ...headline(summary, ticks),
    '',
    `top ${TOP_FUNCTIONS} by self ${cost}`,
    ...table(functionColumns(summary.unit), functionRows(summary.functions)),
    '',
    // The harness and the sim's step loop head this list by construction; read below them.
    `top ${TOP_FUNCTIONS} by total ${cost} (self plus callees)`,
    ...table(functionColumns(summary.unit), functionRows(summary.functionsByTotal)),
    '',
    `top ${TOP_FILES} files by self ${cost}`,
    ...table(
      fileColumns(summary.unit),
      summary.files.slice(0, TOP_FILES).map((f) => [f.file, amount(f.self), pct(f.selfPct)]),
    ),
  ].join('\n');
}

function spikeSection(spike: TickSpike): readonly string[] {
  const { summary } = spike;
  const columns = functionColumns(summary.unit);
  return [
    '',
    `tick ${spike.tick}  measured ${amount(spike.measuredMs)} ms, sampled ${amount(summary.sampled)} ms ` +
      `in ${spike.samples} sample(s), running ${amount(spike.runningMs)} ms, ` +
      `longest gap ${amount(spike.longestGapMs)} ms`,
    `  by self time`,
    ...table(
      columns,
      functionRows(
        summary.functions.filter((f) => f.self > 0),
        SPIKE_TOP_SELF,
      ),
    ),
    `  by total time (self plus callees)`,
    ...table(columns, functionRows(summary.functionsByTotal, SPIKE_TOP_TOTAL)),
    `  heaviest call path, total ms under each frame`,
    ...spike.path.map((f) => `    ${amount(f.totalMs).padStart(8)}  ${f.name}  ${f.location}`),
  ];
}

/** What filled each of the slowest ticks. A `(garbage collector)` row is a GC pause that landed in the
 *  tick; a long gap between samples is time the thread did not run, charged to whatever it was in. */
export function formatSpikes(spikes: readonly TickSpike[]): string {
  return [
    `the ${spikes.length} tick(s) the thread ran longest in, by function, from the profile's samples inside each`,
    ...spikes.flatMap(spikeSection),
  ].join('\n');
}

/** Each system's subtree with the functions inside it that cost most themselves. */
export function formatSystemBreakdown(systems: readonly SystemCost[], unit: ProfileSummary['unit']): string {
  const lines = [
    `top ${TOP_SYSTEMS} systems by total ${unit} (the frame under runHooked and its callees), ` +
      `top ${TOP_SYSTEM_FUNCTIONS} self functions inside each`,
  ];
  for (const system of systems.slice(0, TOP_SYSTEMS)) {
    lines.push(
      `${system.name.padEnd(36)} ${amount(system.total).padStart(9)} ${unit} ${pct(system.totalPct).padStart(6)}  ${system.location}`,
    );
    for (const f of system.functions.slice(0, TOP_SYSTEM_FUNCTIONS)) {
      lines.push(
        `    ${f.name.padEnd(32)} ${amount(f.self).padStart(9)} ${unit} ${pct(f.selfPct).padStart(6)}  ${f.location}`,
      );
    }
  }
  return lines.join('\n');
}

function callerRows(rows: readonly CallerCost[], unit: ProfileSummary['unit']): readonly string[] {
  return rows
    .slice(0, TOP_CALLERS)
    .map(
      (r) =>
        `    ${r.name.padEnd(36)} ${amount(r.cost).padStart(9)} ${unit} ${pct(r.pct).padStart(6)}  ${r.location}`,
    );
}

export function formatFocus(focus: FocusAttribution, unit: ProfileSummary['unit']): string {
  const { spec } = focus;
  const named = spec.file === null ? spec.name : `${spec.name} in *${spec.file}*`;
  if (focus.matched.length === 0) return `focus ${named}: no frame matched`;
  return [
    `focus ${named}: total ${amount(focus.total)} ${unit} (${pct(focus.totalPct)} of the profile), self ${amount(focus.self)} ${unit}`,
    ...focus.matched.map((m) => `  matched ${m}`),
    '  by direct caller',
    ...callerRows(focus.byCaller, unit),
    `  by asking caller (through callers that spend >= ${PASS_THROUGH_SHARE * 100}% of their total in it, up to the system)`,
    ...callerRows(focus.byAsker, unit),
    '  by system',
    ...callerRows(focus.bySystem, unit),
  ].join('\n');
}

/** `ticks` is how many ticks the counts cover. */
export function formatCalls(counts: readonly CallCount[], ticks: number, top: number): string {
  let total = 0;
  for (const c of counts) total += c.calls;
  const perTick = (calls: number): string => (calls / Math.max(ticks, 1)).toFixed(1);
  return [
    `call counts: ${perTick(total)} calls per tick over ${ticks} tick(s), ${counts.length} function(s) called; ` +
      'exact and load-independent, harness included',
    ...table(
      [
        { header: 'function', width: -34 },
        { header: 'calls/tick', width: 12 },
        { header: 'calls', width: 12 },
        { header: '  file:line', width: -60 },
      ],
      counts.slice(0, top).map((c) => [c.name, perTick(c.calls), `${c.calls}`, `  ${c.location}`]),
    ),
  ].join('\n');
}

/** The functions whose calls per tick changed most against an earlier count. */
export function formatCallDeltas(
  before: StoredCalls,
  after: StoredCalls,
  deltas: readonly CallDelta[],
  top: number,
): string {
  const total = (counts: StoredCalls): number =>
    counts.functions.reduce((sum, fn) => sum + fn.calls, 0) / Math.max(counts.ticks, 1);
  const signed = (value: number): string => `${value >= 0 ? '+' : ''}${value.toFixed(1)}`;
  return [
    `call count change against the earlier count: ${total(before).toFixed(1)} -> ${total(after).toFixed(1)} ` +
      `calls per tick; state hash ${before.stateHash === after.stateHash ? 'same' : 'DIFFERENT'}` +
      (before.ticks === after.ticks ? '' : `; ${before.ticks} vs ${after.ticks} ticks, compared per tick`),
    ...table(
      [
        { header: 'function', width: -34 },
        { header: 'before/tick', width: 13 },
        { header: 'after/tick', width: 13 },
        { header: 'change', width: 12 },
        { header: '  file', width: -60 },
      ],
      deltas
        .slice(0, top)
        .map((d) => [
          d.name,
          d.beforePerTick.toFixed(1),
          d.afterPerTick.toFixed(1),
          signed(d.afterPerTick - d.beforePerTick),
          `  ${d.file}`,
        ]),
    ),
  ].join('\n');
}
