import { execFileSync } from 'node:child_process';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { clientBuildIdentity } from '../../../../app/build/client-version.js';
import { RerunProcess } from '../../../src/ranked/rerun/runner.js';
import { gzipped } from '../../support/ranked-server.js';
import { ISLAND, recordIsland, startContentHost } from '../../support/rerun-world.js';

const ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));
const LIMITS = { memoryMb: 2048, timeoutMs: 60_000 };

it('runs a match to its end in the bundled program, on the content of a web host', async () => {
  // The run may not follow a link to its program, and macOS keeps temporary files behind one.
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'on-api-rerun-program-')));
  const host = await startContentHost();
  try {
    const program = join(dir, 'program.mjs');
    execFileSync(process.execPath, [join(ROOT, 'packages/api/scripts/bundle-rerun.mjs'), program], {
      stdio: 'pipe',
    });
    const accounts = ['ann', 'bea'] as const;
    const played = await recordIsland({ match: 'm', accounts, build: clientBuildIdentity(ROOT) });
    const recording = join(dir, 'm.jsonl.gz');
    await writeFile(recording, gzipped(played.text));
    const report = await new RerunProcess(program, LIMITS).run({
      match: 'm',
      map: ISLAND,
      speed: 3,
      players: accounts.map((account, seat) => ({ account, seat })),
      recording,
      contentUrl: host.url,
      cacheDir: join(dir, 'content'),
    });
    expect(report).toMatchObject({ kind: 'played', hash: played.hash, ending: { winner: 0 } });
  } finally {
    await host.close();
    await rm(dir, { recursive: true, force: true });
  }
});
