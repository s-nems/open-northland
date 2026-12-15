import { existsSync, readFileSync } from 'node:fs';
import { stringEnv } from './knobs.js';

/** What a checkpoint's save header alone cannot answer: the session the world was built with, the
 *  map size a restore would otherwise have to re-read the decoded map for, and the state hash a
 *  restore must reproduce. */
export interface CheckpointStamp {
  /** The session's canonical search (`BenchSession.search`). */
  readonly search: string;
  readonly mapCells: { readonly width: number; readonly height: number };
  readonly stateHash: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** The stamp a checkpoint's save header carries under `session`. */
export function stampOf(session: unknown, path: string): CheckpointStamp {
  const fields = isRecord(session) ? session : {};
  const { search, mapCells, stateHash } = fields;
  if (
    typeof search !== 'string' ||
    !isRecord(mapCells) ||
    typeof mapCells.width !== 'number' ||
    typeof mapCells.height !== 'number' ||
    typeof stateHash !== 'string'
  ) {
    throw new Error(
      `${path} carries no benchmark stamp this tool reads (no session search); take the checkpoint again`,
    );
  }
  return { search, mapCells: { width: mapCells.width, height: mapCells.height }, stateHash };
}

/** The knobs that assemble a session field by field; `ON_BENCH_SESSION` replaces them all. */
export const SESSION_FIELD_KNOBS = [
  'ON_BENCH_MAP',
  'ON_BENCH_SEATS',
  'ON_BENCH_TRIBES',
  'ON_BENCH_SEED',
  'ON_BENCH_PROGRESSION',
  'ON_BENCH_NEEDS',
] as const;

/** The session search a checkpoint file was taken under, read without restoring it. */
export function checkpointSearch(path: string): string {
  let save: unknown;
  try {
    save = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new Error(`${path} is not a readable checkpoint: ${String(err)}`);
  }
  const header = isRecord(save) ? save.header : undefined;
  return stampOf(isRecord(header) ? header.session : undefined, path).search;
}

/** The session to run when no session knob names one: the search of an existing checkpoint, so a
 *  restore needs no session repeated beside it. Null when a knob names the session or none exists. */
export function sessionOfCheckpoint(path: string | null): string | null {
  if (stringEnv('ON_BENCH_SESSION', '') !== '') return null;
  if (SESSION_FIELD_KNOBS.some((name) => stringEnv(name, '') !== '')) return null;
  return path === null || !existsSync(path) ? null : checkpointSearch(path);
}
