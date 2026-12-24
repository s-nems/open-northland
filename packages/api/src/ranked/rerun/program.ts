import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The bundle `scripts/bundle-rerun.mjs` makes of `child/main.ts`, beside the compiled server. */
const RERUN_PROGRAM = fileURLToPath(new URL('../../rerun-program.js', import.meta.url));

/** The path of the program that runs a match again; null for a server built without it. */
export function rerunProgram(): string | null {
  return existsSync(RERUN_PROGRAM) ? RERUN_PROGRAM : null;
}
