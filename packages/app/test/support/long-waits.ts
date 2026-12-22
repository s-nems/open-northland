import { afterAll, inject, vi } from 'vitest';

declare module 'vitest' {
  interface ProvidedContext {
    /** How long a wait on a condition may take; `vitest.config.ts` sets it. */
    readonly waitTimeoutMs: number;
  }
}

/** Vitest setup for every project: gives `vi.waitFor` the config's limit, as `expect.poll` takes it from
 *  the config itself. */
const { waitFor } = vi;
const timeout = inject('waitTimeoutMs');
vi.waitFor = (callback, options) =>
  waitFor(callback, typeof options === 'number' ? options : { timeout, ...options });
// The setup runs again for the worker's next file, which would wrap the wrapper.
afterAll(() => {
  vi.waitFor = waitFor;
});
