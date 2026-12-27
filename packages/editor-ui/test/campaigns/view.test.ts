// @vitest-environment jsdom

import type { ShippedCampaigns } from '@open-northland/content/campaign/shipped';
import { type CampaignStore, campaignStore } from '@open-northland/content/campaign/store';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newCampaign, withMission } from '../../src/campaigns/draft.js';
import { createCampaignForm } from '../../src/campaigns/edit.js';
import { createCampaignSaver } from '../../src/campaigns/saver.js';
import { openCampaigns } from '../../src/campaigns/view.js';
import { type EditorMessages, loadEditorMessages } from '../../src/i18n/index.js';
import { MADE, SAVED } from '../save/support.js';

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
    const page = campaignStore();
    if (page === null) throw new Error('no store');
    store = page;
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

  const opened = (words: EditorMessages): { close(): void } =>
    openCampaigns({
      words,
      scale: () => 1,
      worker: { importZip: vi.fn(), exportZip: vi.fn() },
      copyStamp: () => null,
      openMapId: () => null,
      closed: () => undefined,
      store,
      uploads: () => ({ convert: vi.fn(), dispose: () => undefined }),
    });

  it('makes a campaign of maps in the order the author sets, and lists it saved', async () => {
    const words = await loadEditorMessages('eng');
    const own = words.campaigns;
    const window = opened(words);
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

  it('keeps asking about a campaign the store refused until its author lets it go', async () => {
    const words = await loadEditorMessages('eng');
    const own = words.campaigns;
    const window = opened(words);
    await vi.waitFor(() => press(own.create));
    await vi.waitFor(() => press(own.add));
    await vi.waitFor(() => press('Fjord'));
    const put = vi.spyOn(store, 'put').mockResolvedValue('full');
    window.close();
    await vi.waitFor(() => press(own.unsaved.cancel));
    await vi.waitFor(() => expect(put).toHaveBeenCalledTimes(2));
    const leaving = new Event('beforeunload', { cancelable: true });
    globalThis.window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);
    await vi.waitFor(() => press(own.unsaved.confirm));
    await vi.waitFor(() => {
      const after = new Event('beforeunload', { cancelable: true });
      globalThis.window.dispatchEvent(after);
      expect(after.defaultPrevented).toBe(false);
    });
  });

  /** The form of a campaign of two maps, over the store, its uploads answered with `picture`. */
  async function form(picture: Uint8Array) {
    const campaign = ['fjord', 'valley'].reduce(
      withMission,
      newCampaign({
        id: 'north',
        made: MADE,
        language: 'eng',
        title: 'North',
        picture: { kind: 'game', campaign: 'asgard' },
      }),
    );
    const saver = createCampaignSaver({ store, campaign, held: false, stamp: () => SAVED, wrote: vi.fn() });
    const made = createCampaignForm({
      words: await loadEditorMessages('eng'),
      scale: () => 1,
      saver,
      store,
      maps: new Map(),
      shipped: INDEX as unknown as ShippedCampaigns,
      uploads: {
        convert: async () => ({
          kind: 'converted',
          upload: {
            kind: 'picture',
            type: 'image/png',
            bytes: picture,
            width: 1,
            height: 1,
            source: { width: 1, height: 1 },
          },
        }),
        dispose: () => undefined,
      },
      language: 'eng',
      say: vi.fn(),
    });
    document.body.append(made.element);
    return { saver, element: made.element };
  }

  it('takes a mission’s name at every key and leaves the rows under the author’s hand', async () => {
    const { saver, element } = await form(new Uint8Array());
    const [first, second] = element.querySelectorAll<HTMLInputElement>('.editor-campaigns__mission input');
    if (first === undefined || second === undefined) throw new Error('no rows');
    first.focus();
    first.value = 'Into the fjord';
    first.dispatchEvent(new Event('input'));
    expect(saver.campaign.missions[0]?.title).toEqual({ eng: 'Into the fjord' });
    first.dispatchEvent(new Event('change'));
    second.focus();
    expect(document.activeElement).toBe(second);
    expect(element.querySelectorAll('.editor-campaigns__mission input')[1]).toBe(second);
  });

  it('gives an own picture back after a game picture took its place and the campaign was saved', async () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:own', revokeObjectURL: vi.fn() }));
    const png = Uint8Array.of(1, 2, 3);
    const { saver, element } = await form(png);
    const input = element.querySelector<HTMLInputElement>('input[type="file"]');
    Object.defineProperty(input, 'files', { value: [new File([png], 'map.png')] });
    input?.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(saver.campaign.picture.kind).toBe('own'));
    const own = saver.campaign.picture;
    const pick = (label: string): void => {
      element.querySelector<HTMLButtonElement>('.editor-campaigns__row .on-res-select-btn')?.click();
      const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((each) =>
        each.textContent?.includes(label),
      );
      if (option === undefined) throw new Error(`no option ${label}`);
      option.click();
    };
    expect(await saver.settled()).toBe(true);
    pick('Asgard');
    expect(await saver.settled()).toBe(true);
    pick('Own picture');
    expect(saver.campaign.picture).toEqual(own);
    // The save before dropped the file from the store, which refuses a campaign whose picture it lacks.
    const put = vi.spyOn(store, 'put');
    expect(await saver.settled()).toBe(true);
    const brought = put.mock.lastCall?.[1];
    expect(brought && [...brought.values()].map(({ bytes }) => bytes)).toEqual([png]);
  });
});
