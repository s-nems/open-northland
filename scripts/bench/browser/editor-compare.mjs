#!/usr/bin/env node
// `npm run bench:editor-compare -- before/report.json after/report.json`: the headline numbers of two
// `bench:editor` reports side by side, from each report's `summary`.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** A change within this share of the before value reads as noise; as `bench:compare` bands its rows. */
const NOISE_BAND_PCT = 8;
/** The band when either side is invalid, failed or profiled. */
const UNTRUSTED_NOISE_BAND_PCT = 20;
/** Values both under this many ms are too small to compare. */
const NOISE_FLOOR_MS = 0.5;
const PERCENT = 100;

/** What makes a report's numbers questionable: a failure, a profile, an invalid measurement. */
function warnings(report) {
  return [
    ...(report.completed === true
      ? []
      : [`failed: ${report.failure?.message?.split('\n')[0] ?? 'unfinished'}`]),
    ...(report.comparable === false ? [`profiled (${(report.profiled ?? []).join(', ')})`] : []),
  ];
}

/** The server a report measured; reports from before the field were all of the dev server. */
const serverOf = (report) => report.server ?? 'dev';

/** The scenario fields that must match for two runs to measure the same thing. */
function scenario(report) {
  return {
    server: serverOf(report),
    map: report.mapId,
    size: JSON.stringify(report.size),
    viewport: JSON.stringify(report.viewport),
    deviceScale: report.deviceScale,
    renderer: report.hardware?.renderer ?? null,
    cpuThrottle: report.cpuThrottle ?? 1,
  };
}

/**
 * Every summary key of either report with both values, the ratio after / before and a verdict: slower
 * or faster past the noise band, `~` within it, `added` or `removed` where one side lacks it.
 */
export function compareSummaries(before, after) {
  const untrusted = warnings(before).length > 0 || warnings(after).length > 0;
  const bandPct = untrusted ? UNTRUSTED_NOISE_BAND_PCT : NOISE_BAND_PCT;
  const keys = [...new Set([...Object.keys(before.summary ?? {}), ...Object.keys(after.summary ?? {})])];
  const rows = keys.map((name) => {
    const a = before.summary?.[name] ?? null;
    const b = after.summary?.[name] ?? null;
    if (a === null) return { name, before: a, after: b, ratio: null, verdict: 'added' };
    if (b === null) return { name, before: a, after: b, ratio: null, verdict: 'removed' };
    if (a < NOISE_FLOOR_MS && b < NOISE_FLOOR_MS)
      return { name, before: a, after: b, ratio: null, verdict: 'below-floor' };
    if (a === 0) return { name, before: a, after: b, ratio: null, verdict: 'slower' };
    const ratio = b / a;
    const deltaPct = (ratio - 1) * PERCENT;
    const verdict = Math.abs(deltaPct) <= bandPct ? '~' : deltaPct > 0 ? 'SLOWER' : 'FASTER';
    return { name, before: a, after: b, ratio, verdict };
  });
  const [s, t] = [scenario(before), scenario(after)];
  const differs = Object.keys(s).filter((key) => s[key] !== t[key]);
  return { rows, bandPct, untrusted, differs };
}

/** The comparison as the terminal prints it. */
export function formatComparison(before, after, comparison) {
  const value = (number) => (number === null ? '-' : number.toFixed(1));
  const width = Math.max(6, ...comparison.rows.map((row) => row.name.length)) + 2;
  const side = (label, report) =>
    `${label.padEnd(7)}${report.startedAt ?? '?'}  ${serverOf(report)}  ${report.mapId} ${JSON.stringify(report.size)}  ${report.hardware?.renderer ?? 'renderer unknown'}${(report.cpuThrottle ?? 1) === 1 ? '' : `  CPU throttled ${report.cpuThrottle}x`}${warnings(
      report,
    )
      .map((w) => `  [${w}]`)
      .join('')}`;
  return [
    ...(comparison.untrusted ? ['!!! UNTRUSTWORTHY COMPARISON: a side failed or was profiled', ''] : []),
    ...(comparison.differs.length > 0
      ? [`!!! not the same scenario: ${comparison.differs.join(', ')}`, '']
      : []),
    side('before', before),
    side('after', after),
    `noise band: +/- ${comparison.bandPct}%; ms unless the name says otherwise, lower is faster`,
    '',
    `${'metric'.padEnd(width)}${'before'.padStart(10)}${'after'.padStart(10)}${'ratio'.padStart(8)}  verdict`,
    '-'.repeat(width + 37),
    ...comparison.rows.map(
      (row) =>
        `${row.name.padEnd(width)}${value(row.before).padStart(10)}${value(row.after).padStart(10)}${(row.ratio === null ? '-' : `${row.ratio.toFixed(2)}x`).padStart(8)}  ${row.verdict}`,
    ),
  ].join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  if (args.length !== 2) {
    console.error('usage: npm run bench:editor-compare -- <before/report.json> <after/report.json>');
    process.exit(1);
  }
  const [before, after] = args.map((path) => JSON.parse(readFileSync(path, 'utf8')));
  for (const [path, report] of [
    [args[0], before],
    [args[1], after],
  ])
    if (report.summary === undefined) throw new Error(`${path} holds no summary: not a bench:editor report`);
  console.log(formatComparison(before, after, compareSummaries(before, after)));
}
