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
});
