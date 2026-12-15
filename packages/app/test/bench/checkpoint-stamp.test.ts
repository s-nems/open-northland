import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sessionOfCheckpoint } from '../../bench/checkpoint-stamp.js';

const SEARCH = 'map=magiczny_las&player=observer&computer=0,1&seed=31&fog=classic';

function checkpointFile(): { readonly path: string; readonly dir: string } {
  const dir = mkdtempSync(join(tmpdir(), 'on-stamp-'));
  const path = join(dir, 'ml.t10.checkpoint');
  const session = { search: SEARCH, mapCells: { width: 10, height: 10 }, stateHash: 'abc' };
  writeFileSync(path, JSON.stringify({ header: { session } }));
  return { path, dir };
}

describe('sessionOfCheckpoint', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('runs the session a checkpoint was taken under unless a knob names one', () => {
    const { path, dir } = checkpointFile();
    try {
      vi.stubEnv('ON_BENCH_SESSION', '');
      vi.stubEnv('ON_BENCH_MAP', '');
      expect(sessionOfCheckpoint(path)).toBe(SEARCH);
      expect(sessionOfCheckpoint(join(dir, 'missing.checkpoint'))).toBeNull();
      vi.stubEnv('ON_BENCH_MAP', 'other');
      expect(sessionOfCheckpoint(path)).toBeNull();
      vi.stubEnv('ON_BENCH_MAP', '');
      vi.stubEnv('ON_BENCH_SESSION', '?map=other');
      expect(sessionOfCheckpoint(path)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});
