import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as originalNames from '../src/content/gui/original-names.js';
import { diag } from '../src/diag/index.js';
import { runEntry } from '../src/launch.js';
import type { EntryRunner } from '../src/routes.js';
import * as routes from '../src/routes.js';
import * as cursors from '../src/view/cursors/theme.js';
import * as cursorConfine from '../src/view/platform/cursor-confine.js';
import * as navigation from '../src/view/platform/navigation-guard.js';

const DOWNLOAD_FAILED =
  'Failed to fetch dynamically imported module: https://x/assets/colorblind-filter-A.js';

// The filter's file never arrives, as when the connection drops while it downloads.
vi.mock('../src/view/accessibility/colorblind-filter.js', () => {
  throw new TypeError(DOWNLOAD_FAILED);
});

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.spyOn(cursors, 'installCursorTheme').mockReturnValue(() => undefined);
  vi.spyOn(cursorConfine, 'installCursorConfine').mockImplementation(() => undefined);
  vi.spyOn(navigation, 'guardEntry').mockImplementation(() => undefined);
  class CanvasStub {}
  vi.stubGlobal('HTMLCanvasElement', CanvasStub);
  vi.stubGlobal('document', { documentElement: {}, getElementById: () => new CanvasStub() });
  warn = vi.spyOn(diag, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function routeLoading(load: () => Promise<EntryRunner>): void {
  vi.spyOn(routes, 'routeFor').mockReturnValue({ id: 'sounds', matches: () => true, load });
}

describe('runEntry', () => {
  it('boots the entry without the optional parts that failed to load', async () => {
    const ran = vi.fn();
    routeLoading(async () => ran);
    vi.spyOn(originalNames, 'originalTribeNameOverlay').mockRejectedValue(new Error('chunk failed'));

    await runEntry(new URLSearchParams('?sounds&lang=pl'));

    expect(ran).toHaveBeenCalledOnce();
    const failed = warn.mock.calls.map(([, message]) => String(message));
    expect(failed.some((message) => message.includes('tribe names'))).toBe(true);
    expect(failed.some((message) => message.includes('colour-blind filter'))).toBe(true);
  });

  it('asks once more for an entry module whose download failed', async () => {
    const ran = vi.fn();
    const load = vi
      .fn<() => Promise<EntryRunner>>()
      .mockRejectedValueOnce(new Error('Unable to preload CSS for https://x/assets/editor-address-A.css'))
      .mockResolvedValue(ran);
    routeLoading(load);

    await runEntry(new URLSearchParams('?sounds'));

    expect(load).toHaveBeenCalledTimes(2);
    expect(ran).toHaveBeenCalledOnce();
  });

  it('does not retry an entry module that loaded and threw', async () => {
    const load = vi.fn<() => Promise<EntryRunner>>().mockRejectedValue(new TypeError('x is not a function'));
    routeLoading(load);

    await expect(runEntry(new URLSearchParams('?sounds'))).rejects.toThrow('x is not a function');
    expect(load).toHaveBeenCalledOnce();
  });
});
