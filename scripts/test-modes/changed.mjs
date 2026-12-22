#!/usr/bin/env node
// The completion check of a task (docs/TESTING.md "Finishing a change"): lint, types and the tests that
// belong to the files changed since the branch left main, committed or not, side by side.
//
//   npm run test:changed                 against the merge base with main
//   npm run test:changed -- --base HEAD  uncommitted changes only
//   npm run test:changed -- --list       names the checks without running them
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { primaryCheckoutRoot, repoRoot } from '../content/dir.mjs';
import { checksFor } from './changed-tests.mjs';

const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;
/** Lines of a failed check's output worth showing: the end holds the summary. */
const SHOWN_LINES = 120;
const SLOW_LIST = 'vitest.config.ts';

const git = (...args) =>
  execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', maxBuffer: MAX_OUTPUT_BYTES }).trim();
const lines = (text) => text.split('\n').filter(Boolean);
const args = process.argv.slice(2);
const at = args.indexOf('--base');
const base = at >= 0 ? args[at + 1] : git('merge-base', 'main', 'HEAD');

const untracked = lines(git('ls-files', '--others', '--exclude-standard'));
const changed = [...new Set([...lines(git('diff', '--name-only', '--no-renames', base)), ...untracked])];
const files = [...lines(git('ls-files')), ...untracked].filter((path) => existsSync(join(repoRoot, path)));
if (changed.length === 0) {
  console.log(`test:changed: nothing changed since ${base}`);
  process.exit(0);
}
const checks = checksFor(changed, files, (path) => readFileSync(join(repoRoot, path), 'utf8'));

const steps = [];
const step = (name, command, env = {}) => steps.push({ name, command, env });
if (checks.everything) {
  step('lint', ['npm', 'run', 'check']);
  step('types', ['npm', 'run', 'typecheck']);
  step('whole suite', ['npm', 'run', 'test:vitest']);
} else {
  const lintable = changed.filter((path) => existsSync(join(repoRoot, path)));
  if (lintable.length > 0)
    step('lint', [
      'npx',
      'biome',
      'check',
      '--no-errors-on-unmatched',
      '--files-ignore-unknown=true',
      ...lintable,
    ]);
  if (checks.code) step('types', ['npm', 'run', 'typecheck']);
  if (checks.tests.length > 0) {
    // The slow tier joins only for a slow file the change itself touches.
    const slow = readFileSync(join(repoRoot, SLOW_LIST), 'utf8');
    const touchesSlow = changed.some((path) => slow.includes(`'${path}'`));
    const projects = touchesSlow ? ['--project=!content'] : ['--project=app', '--project=core'];
    step(`${checks.tests.length} test files`, ['npx', 'vitest', 'run', ...projects, ...checks.tests]);
  }
  if (checks.contentTests.length > 0) {
    const content = [join(repoRoot, 'content'), join(primaryCheckoutRoot(), 'content')].find(existsSync);
    if (content === undefined) console.log('test:changed: no generated content, real-content tests skipped');
    else
      step(
        `${checks.contentTests.length} real-content files`,
        ['npx', 'vitest', 'run', '--project=content', ...checks.contentTests],
        { ON_CONTENT_DIR: content },
      );
  }
  if (checks.scriptTests.length > 0) step('script tests', ['node', '--test', ...checks.scriptTests]);
  if (checks.docs) step('docs', ['node', 'scripts/check-docs.mjs']);
}

console.log(`test:changed: ${changed.length} changed files since ${base.slice(0, 10)}`);
if (args.includes('--list')) {
  for (const { name, command } of steps) console.log(`\n${name}: ${command.join(' ')}`);
  if (checks.packMaps) console.log('\npack maps: node scripts/content/check-pack-maps.mjs');
  process.exit(0);
}

function run({ name, command: [program, ...rest], env }) {
  const started = Date.now();
  return new Promise((done) => {
    const child = spawn(program, rest, {
      cwd: repoRoot,
      env: { ...process.env, ...env },
      // npm and npx are command shims on Windows, which only a shell starts.
      shell: process.platform === 'win32',
    });
    let output = '';
    child.stdout.on('data', (data) => (output += data));
    child.stderr.on('data', (data) => (output += data));
    child.on('close', (code) => {
      const seconds = ((Date.now() - started) / 1000).toFixed(0);
      console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${name} (${seconds} s)`);
      if (code !== 0) console.log(lines(output).slice(-SHOWN_LINES).join('\n'));
      done(code === 0);
    });
  });
}

const passed = await Promise.all(steps.map(run));
// Reads the build the typecheck just wrote, and needs local content, which a fresh clone lacks.
if (checks.packMaps && passed.every(Boolean)) {
  if (existsSync(join(primaryCheckoutRoot(), 'content', 'ir.json')))
    passed.push(
      await run({ name: 'pack maps', command: ['node', 'scripts/content/check-pack-maps.mjs'], env: {} }),
    );
  else console.log('test:changed: no generated content, the maps of the data pack are not checked');
}
process.exit(passed.every(Boolean) ? 0 : 1);
