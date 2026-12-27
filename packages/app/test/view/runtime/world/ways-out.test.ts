import { describe, expect, it, vi } from 'vitest';
import { routeFor } from '../../../../src/routes.js';
import { pendingReplaySearch } from '../../../../src/view/runtime/save-load/pending-store.js';
import { createWorldExit } from '../../../../src/view/runtime/world/exit.js';
import { createWaysOut } from '../../../../src/view/runtime/world/ways-out.js';
import { campaignFixture } from '../../../support/campaign.js';

type Deps = Parameters<typeof createWaysOut>[0];

function ways(over: Partial<Deps> = {}) {
  const trace: string[] = [];
  const waysOut = createWaysOut({
    exit: createWorldExit({
      hold: () => undefined,
      release: () => undefined,
      record: async () => void trace.push('record'),
    }),
    params: new URLSearchParams('map=saga&seed=42&editorReturn=saga%3Arules'),
    sharedClock: false,
    campaign: undefined,
    parentSave: undefined,
    restartSubMission: undefined,
    enter: (search) => trace.push(`enter ${search}`),
    onReturnToMenu: undefined,
    destroy: () => trace.push('destroy'),
    ...over,
  });
  return { waysOut, trace };
}

describe('createWaysOut', () => {
  it('leads a local match to the menu, on the campaign it plays, with the session recorded', async () => {
    vi.stubGlobal('window', { location: { search: '?map=saga&lang=pol' } });
    try {
      const campaign = campaignFixture();
      const { waysOut, trace } = ways({ campaign });
      waysOut.toMenu();
      waysOut.toMenu();
      await vi.waitFor(() => expect(trace).toHaveLength(2), { interval: 1 });
      const [record, entered] = trace;
      expect(record).toBe('record');
      const search = new URLSearchParams(entered?.replace('enter ', ''));
      expect([search.get('menu'), search.get('campaign'), search.get('map')]).toEqual([
        'campaign',
        campaign.id,
        null,
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('leads from the replay of a match just played to the screen that match was found on', async () => {
    vi.stubGlobal('window', { location: { search: '?map=saga&lang=pol' } });
    try {
      const params = new URLSearchParams(pendingReplaySearch('saga', 'multiplayer'));
      expect(routeFor(params).id).toBe('map');
      const { waysOut, trace } = ways({ params });
      waysOut.toMenu();
      await vi.waitFor(() => expect(trace.at(-1)).toContain('enter'), { interval: 1 });
      const search = new URLSearchParams(trace.at(-1)?.replace('enter ', ''));
      expect(Object.fromEntries(search)).toEqual({ lang: 'pol', menu: 'multiplayer' });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('ends the game for its script once the way out under way falls through, as no menu press does', async () => {
    const exit = createWorldExit({ hold: () => {}, release: () => {}, record: () => Promise.resolve() });
    const { waysOut, trace } = ways({
      exit,
      sharedClock: true,
      onReturnToMenu: () => trace.push('menu'),
    });
    const reload = (): Promise<never> => Promise.reject(new Error('the game cannot be staged'));
    const pressedDuring = exit.leave(() => undefined, reload);
    waysOut.toMenu();
    await expect(pressedDuring).rejects.toThrow('cannot be staged');
    expect(trace).toEqual([]);
    const endedDuring = exit.leave(() => undefined, reload);
    waysOut.endOfScript();
    await expect(endedDuring).rejects.toThrow('cannot be staged');
    await vi.waitFor(() => expect(trace).toEqual(['destroy', 'menu']), { interval: 1 });
  });

  it('offers a room neither its editor nor the match over again', () => {
    const local = ways().waysOut;
    const room = ways({ sharedClock: true }).waysOut;
    expect([local.toEditor !== null, local.replay?.scope]).toEqual([true, 'thisMap']);
    expect([room.toEditor, room.replay]).toEqual([null, null]);
  });

  it('gives a room up once its view is gone, even when a part of the view fails to let go', async () => {
    const trace: string[] = [];
    const { waysOut } = ways({
      sharedClock: true,
      onReturnToMenu: () => trace.push('menu'),
      destroy: () => {
        trace.push('destroy');
        throw new Error('cleanup failed');
      },
    });
    waysOut.toMenu();
    await vi.waitFor(() => expect(trace).toEqual(['destroy', 'menu']), { interval: 1 });
  });
});
