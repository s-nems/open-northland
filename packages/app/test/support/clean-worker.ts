import { readFileSync } from 'node:fs';
import { afterAll, expect, vi } from 'vitest';

/** Vitest setup for the app suite, before the others: test files share a worker, its page and its loaded
 *  modules. A file starts on an empty page, and one that mocks modules neither meets nor leaves behind
 *  modules that imported the other version. */
if (typeof document !== 'undefined') document.body.replaceChildren();

const { testPath } = expect.getState();
if (testPath === undefined) throw new Error('clean-worker.ts: Vitest named no test file');
if (readFileSync(testPath, 'utf8').includes('vi.mock(')) {
  vi.resetModules();
  afterAll(() => {
    vi.resetModules();
  });
}
