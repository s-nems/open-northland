// @vitest-environment jsdom

import { Campaign } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as player from '../../../../src/campaign/player.js';
import {
  campaignProgressKey,
  readCampaignProgress,
  skipCampaignStage,
} from '../../../../src/campaign/progress.js';
import { campaignTabBody } from '../../../../src/entries/main-menu/campaign/screen.js';
import type { MountedScreen } from '../../../../src/entries/main-menu/model.js';
import { campaignFixture, madeCampaignFixture } from '../../../support/campaign.js';

const INDEX_VERSION = 4;
const OTHER_ORDER = 1;
const OTHER_CAMPAIGN_ID = 4;

const other = (): Campaign => {
  const base = campaignFixture();
  return Campaign.parse({
    ...base,
    id: 'other',
    campaignId: OTHER_CAMPAIGN_ID,
    order: OTHER_ORDER,
    maps: base.maps.map((map) => ({ ...map, id: `other-${map.id}` })),
    stages: base.stages.map((stage) => ({ ...stage, mapId: `other-${stage.mapId}` })),
  });
};

function serveIndex(value: unknown): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(value), { status: 200 })),
  );
}

const mounted: MountedScreen[] = [];
async function mount(launch = vi.fn<(search: string) => void>()) {
  const screen = campaignTabBody(launch, () => () => undefined);
  mounted.push(screen);
  document.body.append(screen.element);
  await vi.waitFor(() =>
    expect(
      screen.element.querySelector('.campaign-screen__start, .campaign-screen__status:not(:empty)'),
    ).not.toBeNull(),
  );
  return { root: screen.element, launch };
}

const q = <T extends HTMLElement>(root: ParentNode, selector: string): T => {
  const found = root.querySelector<T>(selector);
  if (found === null) throw new Error(`missing ${selector}`);
  return found;
};
const missions = (root: HTMLElement): string[] =>
  [...root.querySelectorAll<HTMLElement>('.campaign-screen__mission')].map((row) => row.dataset.mapId ?? '');
const confirmButtons = (): HTMLButtonElement[] => [
  ...document.querySelectorAll<HTMLButtonElement>('.on-system-confirm__actions button'),
];

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  window.localStorage.clear();
  window.history.replaceState(null, '', '/?menu=campaign');
  serveIndex({ version: INDEX_VERSION, campaigns: [campaignFixture(), other()] });
});

afterEach(() => {
  for (const screen of mounted.splice(0)) screen.dispose?.();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('campaign tab', () => {
  it('starts the selected mission and stays usable when the launch does not hand over', async () => {
    const { root, launch } = await mount();
    q<HTMLButtonElement>(root, '.campaign-screen__start').click();
    expect(launch).toHaveBeenCalledOnce();
    const search = new URLSearchParams(launch.mock.calls[0]?.[0]);
    expect(search.get('map')).toBe('first');
    expect(search.get('missions')).toBe('on');
    expect([...root.querySelectorAll('button')].every((button) => !button.disabled)).toBe(true);
    q<HTMLButtonElement>(root, '.campaign-screen__start').click();
    expect(launch).toHaveBeenCalledTimes(2);
  });

  it('offers the options of the selected mission and starts it at what was picked', async () => {
    const campaigns = { version: INDEX_VERSION, campaigns: [campaignFixture()] };
    const choice = (value: number, eng: string) => ({ value, title: { eng } });
    const maps = [
      {
        id: 'first',
        fingerprint: '0'.repeat(64),
        provenance: { kind: 'mod', folder: 'first' },
        name: { eng: 'First' },
        minimap: false,
        options: [
          {
            counter: 'ct1',
            initial: 1,
            title: { eng: 'Guards' },
            choices: [choice(1, 'one'), choice(5, 'five')],
          },
        ],
      },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (url: string | URL) =>
          new Response(JSON.stringify(String(url).includes('maps-index') ? maps : campaigns), {
            status: 200,
          }),
      ),
    );
    const { root, launch } = await mount();
    const panel = q(root, '.main-menu__map-options');
    await vi.waitFor(() => expect(panel.hidden).toBe(false));
    const started = () => {
      q<HTMLButtonElement>(root, '.campaign-screen__start').click();
      return new URLSearchParams(launch.mock.lastCall?.[0]).get('options');
    };
    expect(started()).toBe('ct1:1');
    [...panel.querySelectorAll<HTMLElement>('[role="option"]')]
      .find((row) => row.textContent === 'five')
      ?.click();
    expect(started()).toBe('ct1:5');
  });

  it('starts no mission it cannot play, and says why', async () => {
    const made = madeCampaignFixture();
    vi.spyOn(player, 'loadPlayerCampaigns').mockResolvedValue(
      (['missing', 'otherVersion'] as const).map((why) => ({
        ...made,
        id: why,
        community: true,
        unplayable: new Map([['first', why]]),
      })),
    );
    const { root, launch } = await mount();
    const { mapMissing, mapOtherVersion } = messages().campaign;
    const said = [...root.querySelectorAll('.campaign-screen__campaign')].map((_, at) => {
      root.querySelectorAll<HTMLElement>('.campaign-screen__campaign')[at]?.click();
      q(root, '.campaign-screen__start').click();
      return q(root, '.campaign-screen__status').textContent;
    });
    expect(said).toEqual(['', '', mapMissing, mapOtherVersion]);
    expect(launch).toHaveBeenCalledTimes(2);
  });

  it('lists the kinds of campaigns under headings, and one kind alone without a heading', async () => {
    const column = (root: HTMLElement) =>
      [...q(root, '.campaign-screen__campaigns').children].map((child) =>
        child instanceof HTMLButtonElement ? 'campaign' : child.textContent,
      );
    expect(column((await mount()).root)).toEqual(['campaign', 'campaign']);
    serveIndex({
      version: INDEX_VERSION,
      campaigns: [campaignFixture(), other(), { ...madeCampaignFixture(), order: OTHER_ORDER + 1 }],
    });
    const { original, openNorthland, community } = messages().campaign;
    const shipped = [original, 'campaign', 'campaign', openNorthland, 'campaign'];
    expect(column((await mount()).root)).toEqual(shipped);
    vi.spyOn(player, 'loadPlayerCampaigns').mockResolvedValue([
      { ...madeCampaignFixture(), id: 'loaded', community: true },
    ]);
    expect(column((await mount()).root)).toEqual([...shipped, community, 'campaign']);
  });

  it('does not launch while a question is open', async () => {
    const { root, launch } = await mount();
    q<HTMLButtonElement>(root, '.campaign-screen__skip').click();
    q<HTMLButtonElement>(root, '.campaign-screen__start').click();
    expect(launch).not.toHaveBeenCalled();
    confirmButtons()[0]?.click();
  });

  it('unlocks the next mission on a skip, completes the campaign past the last, then hides the skip', async () => {
    const { root } = await mount();
    q<HTMLButtonElement>(root, '.campaign-screen__skip').click();
    expect(q(document.body, '.on-system-confirm__message').textContent).toBe(messages().campaign.confirm);
    confirmButtons()[1]?.click();
    await vi.waitFor(() => expect(missions(root)).toEqual(['first', 'second']));
    expect(q(root, '.campaign-screen__mission[aria-pressed="true"]').dataset.mapId).toBe('second');
    await new Promise((resolve) => setTimeout(resolve, 0));
    q<HTMLButtonElement>(root, '.campaign-screen__skip').click();
    expect(q(document.body, '.on-system-confirm__message').textContent).toBe(messages().campaign.confirm);
    confirmButtons()[1]?.click();
    await vi.waitFor(() => expect(root.querySelector('.campaign-screen__skip')).toBeNull());
    expect(readCampaignProgress(campaignFixture(), window.localStorage)).toEqual({
      unlocked: ['first', 'second'],
      completed: true,
    });
  });

  it('resets one campaign only after confirmation, with cancel focused first', async () => {
    skipCampaignStage(campaignFixture(), window.localStorage);
    skipCampaignStage(other(), window.localStorage);
    const { root } = await mount();
    q<HTMLButtonElement>(root, '.campaign-screen__reset').click();
    expect(document.activeElement).toBe(confirmButtons()[0]);
    confirmButtons()[0]?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(missions(root)).toEqual(['first', 'second']);
    q<HTMLButtonElement>(root, '.campaign-screen__reset').click();
    confirmButtons()[1]?.click();
    await vi.waitFor(() => expect(missions(root)).toEqual(['first']));
    expect(root.querySelector('.campaign-screen__reset')).toBeNull();
    expect(readCampaignProgress(other(), window.localStorage).unlocked).toEqual([
      'other-first',
      'other-second',
    ]);
  });

  it('re-renders only for its own progress key and keeps focus on the same control', async () => {
    const { root } = await mount();
    const start = q<HTMLButtonElement>(root, '.campaign-screen__start');
    window.dispatchEvent(new StorageEvent('storage', { key: campaignProgressKey(other()) }));
    expect(q(root, '.campaign-screen__start')).toBe(start);
    q<HTMLButtonElement>(root, '[data-map-id="first"]').focus();
    skipCampaignStage(campaignFixture(), window.localStorage);
    window.dispatchEvent(new StorageEvent('storage', { key: campaignProgressKey(campaignFixture()) }));
    expect(missions(root)).toEqual(['first', 'second']);
    expect(document.activeElement).toBe(q(root, '[data-map-id="first"]'));
  });

  it('shows the first mission with a warning when progress cannot be read', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked storage', 'SecurityError');
    });
    const { root } = await mount();
    expect(missions(root)).toEqual(['first']);
    expect(q(root, '.campaign-screen__status').textContent).toBe(messages().campaign.storageUnreadable);
    expect(root.querySelector('.campaign-screen__skip')).toBeNull();
    expect(q<HTMLButtonElement>(root, '.campaign-screen__start').disabled).toBe(false);
  });
});
