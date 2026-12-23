#!/usr/bin/env node
// The executable form of the "pipeline/schema changes need a real pipeline run" gate
// (docs/TEST-TOOLS.md "Real-content test modes"): run the full asset pipeline against the local data pack
// into a throwaway directory, then run the real-content suite over that FRESH output via
// `ON_CONTENT_DIR` - the checkout's `content/` is never touched. Manual/local only: it needs the
// unpacked data pack (`ON_DATA_ROOT`, default `.cache/data/unpacked`). On failure the output
// directory is kept for inspection.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { repoRoot } from '../content/dir.mjs';

const dataRoot = process.env.ON_DATA_ROOT ?? resolve(repoRoot, '.cache/data/unpacked');

if (!existsSync(dataRoot)) {
  console.error(`test:pipeline - no directory at ${dataRoot} (ON_DATA_ROOT)`);
  console.error('Point ON_DATA_ROOT at the unpacked data pack.');
  process.exit(1);
}

const outDir = mkdtempSync(join(tmpdir(), 'open-northland-pipeline-'));
const run = (cmd, args, extraEnv = {}) =>
  spawnSync(cmd, args, { stdio: 'inherit', cwd: repoRoot, env: { ...process.env, ...extraEnv } });

console.log(`test:pipeline - running the pipeline against "${dataRoot}" into ${outDir}`);
// What the import made of each map's script, beside the output: the content tree is served whole.
const scriptReport = `${outDir}.script-report.json`;
const pipeline = run('npm', [
  'run',
  'pipeline',
  '--',
  '--data-root',
  dataRoot,
  '--out',
  outDir,
  '--script-report',
  scriptReport,
]);
if (pipeline.status !== 0) {
  console.error(`pipeline run failed; partial output kept at ${outDir}`);
  process.exit(pipeline.status ?? 1);
}

// Case-insensitive like the stage's own lookup, so the guard arms on any cased copy.
const childCaseInsensitive = (base, name) =>
  existsSync(base) ? readdirSync(base).find((entry) => entry.toLowerCase() === name) : undefined;
const dm2Under = (root) => {
  const dataX = childCaseInsensitive(root, 'datax');
  const dm2Name = dataX === undefined ? undefined : childCaseInsensitive(join(root, dataX), 'dm2');
  return dm2Name === undefined ? undefined : join(root, dataX, dm2Name);
};
const dm2 = dm2Under(join(dataRoot, 'base'));
if (dm2 !== undefined) {
  const expected = readdirSync(dm2).filter((file) => file.toLowerCase().endsWith('.sgt')).length;
  const manifestPath = join(outDir, 'music', 'manifest.json');
  const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : undefined;
  const actual =
    typeof manifest === 'object' &&
    manifest !== null &&
    typeof manifest.tracks === 'object' &&
    manifest.tracks !== null
      ? Object.keys(manifest.tracks).length
      : 0;
  if (actual !== expected) {
    console.error(`music pipeline emitted ${actual} of ${expected} tracks; output kept at ${outDir}`);
    process.exit(1);
  }
}

// The pack goes along so the checks against the original's map files run too.
const suite = run('node', ['scripts/test-modes/content.mjs'], {
  ON_CONTENT_DIR: outDir,
  ON_DATA_ROOT: dataRoot,
  ON_SCRIPT_REPORT: scriptReport,
});
if (suite.status !== 0) {
  console.error(`real-content suite failed over the fresh output; kept at ${outDir}`);
  process.exit(suite.status ?? 1);
}

rmSync(outDir, { recursive: true, force: true });
rmSync(scriptReport, { force: true });
console.log('test:pipeline green - the fresh pipeline output passed the real-content suite.');
