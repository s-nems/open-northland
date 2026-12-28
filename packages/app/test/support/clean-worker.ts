import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, vi } from 'vitest';

/** Vitest setup for every project, before the others: test files share a worker, its globals, its page and
 *  its loaded modules. A file starts on an empty page and leaves behind neither fake timers and stubs nor
 *  modules bound to another file's fakes. Vitest restores the spies itself. */
if (typeof document !== 'undefined') {
  document.body.replaceChildren();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
}

/** A little over a sixtieth of a second. */
const FRAME_MS = 17;

/** jsdom draws a frame on the `setTimeout` of the moment and asks for no other until it is drawn. One that a removed
 *  focus asked for under fake timers is drawn before they go, or the page stands still for the worker's later
 *  files. */
const { useRealTimers } = vi;
if (typeof document !== 'undefined')
  vi.useRealTimers = () => {
    if (vi.isFakeTimers()) vi.advanceTimersByTime(FRAME_MS);
    return useRealTimers();
  };

/** Notes every listener added to `target` from here on. Returns what takes them off again and ends the notes. */
function noteListeners(target: EventTarget): () => void {
  const own = Object.getOwnPropertyDescriptor(target, 'addEventListener');
  const { addEventListener } = target;
  const added: Parameters<typeof addEventListener>[] = [];
  target.addEventListener = (...listener: Parameters<typeof addEventListener>): void => {
    added.push(listener);
    addEventListener.apply(target, listener);
  };
  return () => {
    if (own === undefined) Reflect.deleteProperty(target, 'addEventListener');
    else Object.defineProperty(target, 'addEventListener', own);
    for (const listener of added) target.removeEventListener(...listener);
  };
}

/** A listener that a test leaves on the page would wake in every later file of the worker, and its timer may run
 *  once the page is gone. Those that modules add as they load stay with the modules. */
if (typeof document !== 'undefined') {
  let noted: readonly (() => void)[] = [];
  beforeAll(() => {
    noted = [window, document].map(noteListeners);
  });
  // Runs after the hook below, on real timers.
  afterAll(async () => {
    for (const takeOff of noted) takeOff();
    await new Promise((resolve) => setTimeout(resolve));
  });
}

afterAll(() => {
  vi.useRealTimers();
  vi.useRealTimers = useRealTimers;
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

const { testPath } = expect.getState();
if (testPath === undefined) throw new Error('clean-worker.ts: Vitest named no test file');
const source = readFileSync(testPath, 'utf8');
if (/vi\.(mock|doMock|resetModules)\(/.test(source)) {
  vi.resetModules();
  afterAll(() => {
    vi.resetModules();
  });
}
