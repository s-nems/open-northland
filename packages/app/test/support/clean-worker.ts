import { readFileSync } from 'node:fs';
import { afterAll, expect, vi } from 'vitest';

/** Vitest setup for every project, before the others: test files share a worker, its globals, its page and
 *  its loaded modules. A file starts on an empty page and leaves behind neither its patches of what Vitest
 *  can restore nor modules bound to another file's fakes. */
if (typeof document !== 'undefined') {
  document.body.replaceChildren();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
}

afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const { testPath } = expect.getState();
if (testPath === undefined) throw new Error('clean-worker.ts: Vitest named no test file');
if (/vi\.(mock|doMock|resetModules)\(/.test(readFileSync(testPath, 'utf8'))) {
  vi.resetModules();
  afterAll(() => {
    vi.resetModules();
  });
}
