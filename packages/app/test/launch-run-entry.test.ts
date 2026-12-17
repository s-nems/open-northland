// @vitest-environment jsdom

import * as colorBlindFilter from '@open-northland/client-shell/accessibility/colorblind-filter';
import * as cursors from '@open-northland/client-shell/cursors/theme';
import * as cursorConfine from '@open-northland/client-shell/page/cursor-confine';
import * as navigation from '@open-northland/client-shell/page/navigation-guard';
import * as originalNames from '@open-northland/content/gui/original-names';
import { diag } from '@open-northland/platform/log';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runEntry } from '../src/launch.js';
import * as routes from '../src/routes.js';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

beforeEach(() => {
  const canvas = document.createElement('canvas');
  canvas.id = 'game';
  document.body.append(canvas);
  vi.spyOn(cursors, 'installCursorTheme').mockReturnValue(() => undefined);
  vi.spyOn(cursorConfine, 'installCursorConfine').mockImplementation(() => undefined);
  vi.spyOn(colorBlindFilter, 'installColorBlindFilter').mockReturnValue(() => undefined);
  vi.spyOn(navigation, 'guardEntry').mockImplementation(() => undefined);
});

function stubRoute(run: routes.EntryRunner): void {
  stubRouteLoad(async () => run);
}

function stubRouteLoad(load: () => Promise<routes.EntryRunner>): void {
  vi.spyOn(routes, 'routeFor').mockReturnValue({ id: 'sounds', matches: () => true, load });
}

describe('runEntry', () => {
  it('boots the entry with the authored tribe names when the original ones fail to load', async () => {
    const ran = vi.fn();
    stubRoute(ran);
    vi.spyOn(originalNames, 'originalTribeNameOverlay').mockRejectedValue(new Error('chunk failed'));
    const warn = vi.spyOn(diag, 'warn').mockImplementation(() => undefined);

    await runEntry(new URLSearchParams('?sounds&lang=pl'));

    expect(ran).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledOnce();
  });

  it('gives an entry a canvas the one before it never drew on, even one that halted with no teardown', async () => {
    vi.spyOn(originalNames, 'originalTribeNameOverlay').mockResolvedValue({});
    const given: HTMLCanvasElement[] = [];
    stubRoute((canvas) => void given.push(canvas));

    await runEntry(new URLSearchParams('?map=refused'));
    await runEntry(new URLSearchParams('?map=fjord'));

    expect(new Set(given).size).toBe(2);
    expect(document.getElementById('game')).toBe(given[1]);
    expect(document.querySelectorAll('canvas')).toHaveLength(1);
  });

  it('boots the entry without the colour-blind filter when its file fails to download', async () => {
    // A fresh registry: the filter may be loaded and installed already in the shared one.
    vi.resetModules();
    vi.doMock('@open-northland/client-shell/accessibility/colorblind-filter', () => {
      throw new TypeError('Failed to fetch dynamically imported module: https://x/assets/filter-A.js');
    });
    try {
      const ran = vi.fn();
      const load = async (): Promise<routes.EntryRunner> => ran;
      const freshRoutes = await import('../src/routes.js');
      vi.spyOn(freshRoutes, 'routeFor').mockReturnValue({ id: 'sounds', matches: () => true, load });
      const freshDiag = await import('@open-northland/platform/log');
      const warn = vi.spyOn(freshDiag.diag, 'warn').mockImplementation(() => undefined);
      const launch = await import('../src/launch.js');

      await launch.runEntry(new URLSearchParams('?sounds'));

      expect(ran).toHaveBeenCalledOnce();
      expect(warn).toHaveBeenCalledWith(
        'content',
        expect.stringContaining('colour-blind'),
        expect.anything(),
      );
    } finally {
      vi.doUnmock('@open-northland/client-shell/accessibility/colorblind-filter');
      vi.resetModules();
    }
  });

  it('asks once more for an entry module whose download failed', async () => {
    vi.spyOn(diag, 'warn').mockImplementation(() => undefined);
    const ran = vi.fn();
    const load = vi
      .fn<() => Promise<routes.EntryRunner>>()
      .mockRejectedValueOnce(new Error('Unable to preload CSS for https://x/assets/editor-address-A.css'))
      .mockResolvedValue(ran);
    stubRouteLoad(load);

    await runEntry(new URLSearchParams('?sounds'));

    expect(load).toHaveBeenCalledTimes(2);
    expect(ran).toHaveBeenCalledOnce();
  });

  it('does not retry an entry module that loaded and threw', async () => {
    const load = vi
      .fn<() => Promise<routes.EntryRunner>>()
      .mockRejectedValue(new TypeError('x is not a function'));
    stubRouteLoad(load);

    await expect(runEntry(new URLSearchParams('?sounds'))).rejects.toThrow('x is not a function');
    expect(load).toHaveBeenCalledOnce();
  });
});
