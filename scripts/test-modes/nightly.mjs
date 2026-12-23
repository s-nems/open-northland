#!/usr/bin/env node
// Runs the suites a task leaves out (docs/TESTING.md "Suites") one after another, so they never compete
// for one machine, and goes on past a failure. Writes a log per suite, summary.json and summary.md.
//
//   npm run test:nightly -- [--out <dir>] [--only pipeline,gate] [--skip desktop]
import { execFileSync, spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { repoRoot } from '../content/dir.mjs';

const MINUTE_MS = 60_000;
/** A suite still running after this is stuck: the longest takes well under half of it. */
const SUITE_LIMIT_MS = 120 * MINUTE_MS;
/** How many failed tests of a suite the summary names. */
const SHOWN_FAILURES = 25;
const FAILED = /^\s*(?:FAIL|not ok|✖|×)\s+(.+)$/gm;
const ESC = String.fromCharCode(27);
const COLOUR = new RegExp(`${ESC}\\[[0-9;]*m`, 'g');

const SUITES = [
  // The gate and the desktop suite serve the checkout's own content/.
  { name: 'content-build', command: ['npm', 'run', 'build:content', '--', '--if-stale'] },
  { name: 'check', command: ['npm', 'run', 'check'] },
  { name: 'build', command: ['npm', 'run', 'build', '--workspace', '@open-northland/app'] },
  { name: 'test', command: ['npm', 'test'] },
  { name: 'slow', command: ['npm', 'run', 'test:slow'] },
  // Converts every map afresh, so a converter change nobody versioned shows too.
  { name: 'pipeline', command: ['npm', 'run', 'test:pipeline'], env: { ON_RELAY_PARITY: 'on' } },
  { name: 'gate', command: ['npm', 'run', 'test:gate'] },
  { name: 'desktop', command: ['npm', 'run', 'test:e2e', '--workspace', '@open-northland/desktop'] },
];

const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
const listed = (name) => option(name)?.split(',') ?? [];
const only = listed('--only');
const skip = listed('--skip');
const known = new Set(SUITES.map(({ name }) => name));
const unknown = [...only, ...skip].filter((name) => !known.has(name));
if (unknown.length > 0) {
  console.error(`test:nightly: no suite ${unknown.join(', ')}; there are ${[...known].join(', ')}`);
  process.exit(2);
}
const out = resolve(option('--out') ?? join(repoRoot, 'bench-out', 'nightly'));
mkdirSync(out, { recursive: true });

let running;
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    if (running !== undefined) process.kill(-running, signal);
    process.exit(1);
  });

function run({ name, command: [program, ...rest], env = {} }) {
  const started = Date.now();
  const logFile = join(out, `${name}.log`);
  return new Promise((done) => {
    const log = createWriteStream(logFile);
    // A group of its own, so a suite over its limit takes its workers and browsers down with it.
    const child = spawn(program, rest, { cwd: repoRoot, env: { ...process.env, ...env }, detached: true });
    running = child.pid;
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    const limit = setTimeout(() => process.kill(-child.pid, 'SIGKILL'), SUITE_LIMIT_MS);
    child.on('close', (code) => {
      clearTimeout(limit);
      running = undefined;
      log.end(() => {
        const text = readFileSync(logFile, 'utf8').replace(COLOUR, '');
        const failures =
          code === 0 ? [] : [...new Set([...text.matchAll(FAILED)].map(([, title]) => title.trim()))];
        const minutes = Math.round(((Date.now() - started) / MINUTE_MS) * 10) / 10;
        console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${name} (${minutes} min)`);
        done({ name, passed: code === 0, minutes, failures });
      });
    });
  });
}

const commit = execFileSync('git', ['log', '-1', '--format=%h %s'], {
  cwd: repoRoot,
  encoding: 'utf8',
}).trim();
const started = new Date().toISOString();
const planned = SUITES.filter(
  ({ name }) => !skip.includes(name) && (only.length === 0 || only.includes(name)),
);

/** Written after every suite, so a run the machine cuts short still tells what it found. */
function writeSummary(results) {
  const failed = results.filter(({ passed }) => !passed);
  const missing = planned.slice(results.length).map(({ name }) => name);
  const summary = { commit, started, complete: missing.length === 0, results };
  writeFileSync(join(out, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
  const report = [
    `# Nightly run: ${failed.length > 0 ? `${failed.length} red` : missing.length > 0 ? 'unfinished' : 'green'}`,
    '',
    `${commit}, started ${started}`,
    ...(missing.length > 0 ? ['', `Not run: ${missing.join(', ')}`] : []),
    '',
    '| Suite | Result | Minutes |',
    '| --- | --- | --- |',
    ...results.map(({ name, passed, minutes }) => `| ${name} | ${passed ? 'ok' : 'FAIL'} | ${minutes} |`),
    ...failed.flatMap(({ name, failures }) => [
      '',
      `## ${name}`,
      '',
      ...failures.slice(0, SHOWN_FAILURES).map((title) => `- ${title}`),
      ...(failures.length > SHOWN_FAILURES ? [`- and ${failures.length - SHOWN_FAILURES} more`] : []),
      ...(failures.length === 0 ? [`See ${name}.log.`] : []),
    ]),
  ];
  writeFileSync(join(out, 'summary.md'), `${report.join('\n')}\n`);
}

const results = [];
writeSummary(results);
for (const suite of planned) {
  results.push(await run(suite));
  writeSummary(results);
}
process.exit(results.every(({ passed }) => passed) ? 0 : 1);
