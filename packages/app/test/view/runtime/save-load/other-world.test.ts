import type { SwapEntry } from '@open-northland/client-shell/runtime/entry-exit';
import { targetSearch } from '@open-northland/client-shell/target-search';
import { exportSaveGame, Simulation } from '@open-northland/sim';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testContent } from '../../../../../sim/test/fixtures/content.js';
import { otherWorldLoader } from '../../../../src/view/runtime/save-load/other-world.js';
import * as pending from '../../../../src/view/runtime/save-load/pending-store.js';
import { relaunchSearch } from '../../../../src/view/runtime/save-load/relaunch.js';

it('takes the civilization from the save entry alone, never from the running page', () => {
  const current = new URLSearchParams('map=campaign&lang=pol&tribe=2');
  const launch = (entry: string): URLSearchParams =>
    new URLSearchParams(
      targetSearch(relaunchSearch({ mapId: 'campaign_sub', subMapId: null, entry }) ?? '', current),
    );
  expect(launch('?map=campaign_sub').get('tribe')).toBeNull();
  expect(launch('?map=campaign_sub').get('lang')).toBe('pol');
  expect(launch('?map=campaign_sub&tribe=3').get('tribe')).toBe('3');
});

it("relaunches a sub-map's save into its sub-map, with the recorded entry when it names that world", () => {
  const header = { mapId: 'campaign', subMapId: 's1' };
  expect(relaunchSearch({ ...header, entry: '?map=campaign&subMap=s1&player=2' })).toBe(
    '?map=campaign&subMap=s1&player=2',
  );
  expect(relaunchSearch({ ...header, entry: '?map=campaign&player=2' })).toBe('?map=campaign&subMap=s1');
  expect(relaunchSearch({ ...header, entry: null })).toBe('?map=campaign&subMap=s1');
  expect(relaunchSearch({ mapId: 'campaign', subMapId: null, entry: '?map=campaign&subMap=s1' })).toBe(
    '?map=campaign',
  );
});

describe('otherWorldLoader', () => {
  const save = exportSaveGame(new Simulation({ seed: 3, content: testContent() }), {
    mapId: 'isle',
    entry: '?map=isle',
  });
  const BYTES = new Uint8Array([1]);

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function loading(swap: SwapEntry) {
    vi.stubGlobal('window', { location: { search: '?map=saga' } });
    const trace: string[] = [];
    vi.spyOn(pending, 'storePendingLoad').mockImplementation(async () => void trace.push('stage'));
    vi.spyOn(pending, 'clearPendingLoad').mockImplementation(async () => void trace.push('clear'));
    const load = otherWorldLoader(
      () => trace.push('teardown'),
      swap,
      undefined,
      (search) => trace.push(`navigate to ${new URLSearchParams(search).get('map') ?? 'the menu'}`),
    );
    return { loaded: load(save, BYTES), trace };
  }

  it('keeps the running world when the entry of the save never took over', async () => {
    const { loaded, trace } = loading(() => Promise.reject(new Error('the module did not load')));
    await expect(loaded).rejects.toThrow('the module did not load');
    expect(trace).toEqual(['stage', 'clear']);
  });

  it('boots the save in a fresh document when its entry fails once the running world is gone', async () => {
    const { loaded, trace } = loading(async (_search, teardown) => {
      teardown();
      throw new Error('the art did not load');
    });
    await loaded;
    expect(trace).toEqual(['stage', 'teardown', 'stage', 'navigate to isle']);
  });

  it('leads to the menu when the save cannot be staged again, never into a fresh start of its map', async () => {
    const { loaded, trace } = loading(async (_search, teardown) => {
      teardown();
      vi.mocked(pending.storePendingLoad).mockRejectedValueOnce(new Error('quota'));
      throw new Error('the art did not load');
    });
    await loaded;
    expect(trace).toEqual(['stage', 'teardown', 'navigate to the menu']);
  });
});
