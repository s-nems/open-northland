// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Messages } from '../../src/i18n/en.js';

vi.mock('../../src/view/platform/host.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/view/platform/host.js')>()),
  releaseServedByBrowser: () => true,
}));

const RUNNING = '/assets/index-run1.js';

/** Takes the page's watcher off the window the cases share. */
const pageEnd: (() => void)[] = [];

/** A watcher of its own, as a new page installs it, over a host that answers `served` or nothing;
 *  the notice copy it shows. */
async function watcherOver(
  served: unknown,
  asked: () => void = () => undefined,
): Promise<Messages['updateNotice']> {
  vi.stubGlobal('fetch', () => {
    asked();
    return served === null
      ? Promise.reject(new TypeError('offline'))
      : Promise.resolve(Response.json(served));
  });
  vi.resetModules();
  const { installUpdateWatcher } = await import('../../src/update/watcher.js');
  const listen = vi.spyOn(window, 'addEventListener');
  installUpdateWatcher();
  for (const [type, listener] of listen.mock.calls)
    pageEnd.push(() => window.removeEventListener(type, listener));
  listen.mockRestore();
  return (await import('../../src/i18n/index.js')).messages().updateNotice;
}

function failToFetchModule(): void {
  const event = new Event('unhandledrejection') as Event & { reason: unknown };
  event.reason = new TypeError(
    `Failed to fetch dynamically imported module: ${location.origin}/assets/a-x1.js`,
  );
  window.dispatchEvent(event);
}

/** Lets a check that has its answer finish. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** The banner's text and buttons, once the check the failure started has answered. */
async function bannerAfterCheck(): Promise<readonly string[]> {
  await vi.waitFor(() => expect(document.body.querySelector('[role="status"]')).not.toBeNull());
  const banner = document.body.querySelector('[role="status"]');
  return [...(banner?.children ?? [])].map((child) => child.textContent ?? '');
}

describe('update watcher after a module failed to download', () => {
  beforeAll(() => {
    const script = document.createElement('script');
    script.type = 'module';
    script.src = RUNNING;
    document.head.append(script);
  });
  afterEach(() => {
    for (const end of pageEnd.splice(0)) end();
    vi.unstubAllGlobals();
    for (const banner of document.body.querySelectorAll('[role="status"]')) banner.remove();
  });

  it.each([
    { host: 'still serves this build', served: { version: '1.0.0', build: RUNNING, restore: null } },
    { host: 'does not answer', served: null },
  ])('offers a reload when the host $host', async ({ served }) => {
    const copy = await watcherOver(served);
    failToFetchModule();
    expect(await bannerAfterCheck()).toEqual([copy.downloadFailed, copy.reload, copy.dismiss]);
  });

  it('says nothing of a failed load its caller recovered from, until one escapes', async () => {
    const asked = vi.fn();
    const copy = await watcherOver({ version: '1.0.0', build: RUNNING, restore: null }, asked);
    await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(1));
    await settled();
    window.dispatchEvent(new Event('vite:preloadError'));
    await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(2));
    await settled();
    expect(document.body.querySelector('[role="status"]')).toBeNull();

    failToFetchModule();
    expect(await bannerAfterCheck()).toEqual([copy.downloadFailed, copy.reload, copy.dismiss]);
  });
});
