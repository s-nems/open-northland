import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { RERUN_LIMITS, RerunProcess, type RerunRunner } from './runner.js';

/** The bundle `scripts/bundle-rerun.mjs` makes of `child/main.ts`, beside the compiled server. */
const RERUN_PROGRAM = fileURLToPath(new URL('../../rerun-program.js', import.meta.url));

/** Runs matches again in that program; null for a server built without it. */
export function bundledRerunner(): RerunRunner | null {
  return existsSync(RERUN_PROGRAM) ? new RerunProcess(RERUN_PROGRAM, RERUN_LIMITS) : null;
}
