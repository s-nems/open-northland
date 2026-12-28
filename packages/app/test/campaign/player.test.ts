import type { CampaignStore } from '@open-northland/content/campaign/store';
import * as campaigns from '@open-northland/content/campaign/store';
import * as sources from '@open-northland/content/map-source/index';
import type { CampaignDocument } from '@open-northland/map-format';
import { afterEach, expect, it, vi } from 'vitest';
import { loadPlayerCampaigns } from '../../src/campaign/player.js';
import { campaignFixture } from '../support/campaign.js';

const PICTURE = '0123456789abcdef';
const made: CampaignDocument = {
  header: { document: 'campaign', format: 1, campaign: '0c1b2a3f-4e5d-4c6b-9a8f-7e9d0c1b2a3f' },
  identity: { revision: 1, saved: { release: '0.10.0', at: '2026-12-28T12:00:00Z' } },
  title: { pol: 'Wyprawa' },
  language: 'pol',
  picture: { kind: 'own', asset: PICTURE },
  missions: ['played', 'gone', 'draft', 'old', 'newer'].map((map, at) => ({ map, x: at * 1000, y: 0 })),
  assets: [{ id: PICTURE, type: 'image/png', bytes: 1, width: 1, height: 1 }],
};
const VIKING = 1;
const source = (id: string, more: Partial<sources.MapSource> = {}): sources.MapSource =>
  ({
    entry: {
      id,
      name: { pol: `Mapa ${id}` },
      players: [{ hidden: false, claimable: true, tribeId: VIKING }],
    },
    stale: false,
    ...more,
  }) as unknown as sources.MapSource;

afterEach(() => vi.restoreAllMocks());

it('lists a campaign with what stops each mission, though its picture cannot be read', async () => {
  vi.spyOn(campaigns, 'campaignStore').mockReturnValue({
    list: async () => ({ campaigns: [made], unread: [] }),
    picture: async () => Promise.reject(new Error('the database is closed')),
  } as unknown as CampaignStore);
  vi.spyOn(sources, 'loadMapSources').mockResolvedValue([
    source('played'),
    source('draft', { refused: { kind: 'draft' } as sources.ListedRefusal }),
    source('old', { stale: true }),
    source('newer', { refused: { kind: 'newer', release: '9.0.0' } }),
  ]);
  const original = campaignFixture();
  const [listed] = await loadPlayerCampaigns({ campaigns: [original], frame: '/campaigns/frame.png' });
  expect(listed).toMatchObject({ community: true, tribe: VIKING, languages: ['pol'], background: '' });
  expect(listed?.order).toBeGreaterThan(original.order);
  expect(listed?.stages[0]).toMatchObject({ mapId: 'played', title: { pol: 'Mapa played' } });
  expect([...(listed?.unplayable ?? [])]).toEqual([
    ['gone', 'missing'],
    ['draft', 'missing'],
    ['old', 'otherVersion'],
    ['newer', 'otherVersion'],
  ]);
});
