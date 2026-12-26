import { readFileSync } from 'node:fs';
import { afterAll, expect, vi } from 'vitest';

/** Vitest setup for every project, before the others: test files share a worker, its globals, its page and
 *  its loaded modules. A file starts on an empty page and leaves behind neither fake timers and stubs nor
 *  modules bound to another file's fakes. Vitest restores the spies itself. */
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
});

/** Whether Esc still reaches the window: what a file left open would take it from the next one's tests. */
function escapeIsHeard(): boolean {
  let heard = false;
  const hear = (): void => {
    heard = true;
  };
  window.addEventListener('keydown', hear);
  document.documentElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  window.removeEventListener('keydown', hear);
  return heard;
}
if (typeof document !== 'undefined')
  afterAll(() => {
    if (!escapeIsHeard()) throw new Error('This file leaves something open that takes Esc: dispose it');
  });

/** Far longer than a frame takes on a busy machine. */
const FRAME_LIMIT_MS = 5000;

/** Whether the page still draws. jsdom starts its frame clock with the `setInterval` of the moment, so one
 *  that a removed focus started under fake timers stands still for the worker's later files. */
function framesCome(): Promise<boolean> {
  return new Promise((resolve) => {
    const limit = setTimeout(resolve, FRAME_LIMIT_MS, false);
    window.requestAnimationFrame(() => {
      clearTimeout(limit);
      resolve(true);
    });
  });
}

const { testPath } = expect.getState();
if (testPath === undefined) throw new Error('clean-worker.ts: Vitest named no test file');
const source = readFileSync(testPath, 'utf8');
if (/vi\.(mock|doMock|resetModules)\(/.test(source)) {
  vi.resetModules();
  afterAll(() => {
    vi.resetModules();
  });
}
if (typeof document !== 'undefined' && /useFakeTimers\(/.test(source))
  afterAll(async () => {
    if (!(await framesCome()))
      throw new Error(
        "This file's fake timers hold the page's frames: call finishFakeFrame before the real ones",
      );
  });
