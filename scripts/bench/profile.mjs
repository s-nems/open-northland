#!/usr/bin/env node
// Guard + runner for the real-map CPU profile (docs/TEST-TOOLS.md "Benchmarks and long runs"). Like
// bench:map it hard-fails without generated content: a profile of a world that never loaded is not a
// result.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { contentDir } from '../content/dir.mjs';
import { rebuildWorkspace, runBenchProgram } from './run.mjs';

const dir = contentDir();
const REQUIRED = ['ir.json', 'maps'];
const missing = REQUIRED.filter((rel) => !existsSync(resolve(dir, rel)));
if (missing.length > 0) {
  console.error(`bench:profile needs generated content - missing under ${dir}: ${missing.join(', ')}`);
  console.error('Generate it with: npm run build:content');
  process.exit(1);
}

rebuildWorkspace();
runBenchProgram('map-profile');
