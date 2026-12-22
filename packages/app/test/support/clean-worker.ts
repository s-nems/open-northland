import { readFileSync } from 'node:fs';
import { afterAll, expect, vi } from 'vitest';

/** Vitest setup for the app suite, before the others: test files share a worker, its page and its loaded
 *  modules. A file starts on an empty page, and one that mocks or reloads modules neither meets nor leaves
 *  behind modules bound to another file's fakes. */
if (typeof document !== 'undefined') document.body.replaceChildren();

const { testPath } = expect.getState();
if (testPath === undefined) throw new Error('clean-worker.ts: Vitest named no test file');
if (/vi\.(mock|doMock|resetModules)\(/.test(readFileSync(testPath, 'utf8'))) {
  vi.resetModules();
  afterAll(() => {
    vi.resetModules();
  });
}
