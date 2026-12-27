// @vitest-environment jsdom
import { type CampaignStore, campaignStore } from '@open-northland/content/campaign/store';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openCampaigns } from '../../src/campaigns/view.js';
import { loadEditorMessages } from '../../src/i18n/index.js';

const INDEX = {
  version: 4,
  campaigns: [
    {
      id: 'asgard',
      campaignId: 1,
      order: 0,
      title: { eng: 'Asgard' },
      languages: ['eng'],
      maps: [{ id: 'asgard_1', missionId: 1 }],
      stages: [{ mapId: 'asgard_1', title: { eng: 'One' }, x: 0.5, y: 0.5 }],
      background: '/campaigns/asgard/map.png',
      movies: {},
    },
  ],
};
const FINGERPRINT_DIGITS = 64;
const MAPS = ['Fjord', 'Valley'].map((name) => ({
  id: name.toLowerCase(),
  fingerprint: 'a'.repeat(FINGERPRINT_DIGITS),
  minimap: false,
  name: { eng: name, pol: name },
}));

describe('the window of campaigns', () => {
  let store: CampaignStore;
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const body = url.endsWith('campaigns-index.json')
          ? INDEX
          : url.endsWith('maps-index.json')
            ? MAPS
            : [];
        return new Response(JSON.stringify(body), { status: 200 });
      }),
    );
    const opened = campaignStore();
    if (opened === null) throw new Error('no store');
    store = opened;
  });
  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });
  const press = (label: string): void => {
    const found = [...document.querySelectorAll<HTMLButtonElement>('button')].findLast(
      (node) => node.textContent === label || node.getAttribute('aria-label') === label,
    );
    if (found === undefined) throw new Error(`no button ${label}`);
    found.click();
  };

  it('makes a campaign of maps in the order the author sets, and lists it saved', async () => {
    const words = await loadEditorMessages('eng');
    const own = words.campaigns;
    const window = openCampaigns({
      words,
      scale: () => 1,
      worker: { importZip: vi.fn(), exportZip: vi.fn() },
      copyStamp: () => null,
      openMapId: () => null,
      closed: () => undefined,
      store,
      uploads: () => ({ convert: vi.fn(), dispose: () => undefined }),
    });
    await vi.waitFor(() => press(own.create));
    for (const map of ['fjord', 'valley']) {
      await vi.waitFor(() => press(own.add));
      document.querySelector<HTMLElement>(`.editor-campaigns__pick[data-map-id="${map}"]`)?.click();
    }
    expect(document.querySelectorAll('.editor-campaigns__point')).toHaveLength(2);
    document
      .querySelector<HTMLElement>('.editor-campaigns__mission[data-map-id="valley"] [data-step="-1"]')
      ?.click();
    press(own.back);
    await vi.waitFor(() => expect(document.querySelectorAll('.editor-campaigns__card')).toHaveLength(1));
    const [campaign] = (await store.list()).campaigns;
    expect(campaign?.missions.map(({ map }) => map)).toEqual(['valley', 'fjord']);
    expect(campaign?.picture).toEqual({ kind: 'game', campaign: 'asgard' });
    window.close();
  });
});
