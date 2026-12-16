// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as originalNames from '../src/content/gui/original-names.js';
import { diag } from '../src/diag/index.js';
import { runEntry } from '../src/launch.js';
import * as routes from '../src/routes.js';
import * as colorBlindFilter from '../src/view/accessibility/colorblind-filter.js';
import * as cursors from '../src/view/cursors/theme.js';
import * as cursorConfine from '../src/view/platform/cursor-confine.js';
import * as navigation from '../src/view/platform/navigation-guard.js';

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
  vi.spyOn(routes, 'routeFor').mockReturnValue({ id: 'sounds', matches: () => true, load: async () => run });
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
});
