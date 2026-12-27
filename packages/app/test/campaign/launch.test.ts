import { mapSession } from '@open-northland/world/game/match/session-url';
import { describe, expect, it } from 'vitest';
import { campaignMissionQuery, withPlayedCampaign } from '../../src/campaign/launch.js';
import { campaignLanguage } from '../../src/campaign/locale.js';
import { campaignFixture, madeCampaignFixture } from '../support/campaign.js';

describe('campaign language', () => {
  const campaign = campaignFixture();
  it('plays in the UI language, else English, else the first one the campaign has', () => {
    expect(campaignLanguage(campaign, 'pol')).toBe('pol');
    expect(campaignLanguage(campaign, 'ger')).toBe('eng');
    expect(campaignLanguage({ languages: ['pol', 'eng', 'chs'] }, 'cht')).toBe('chs');
    expect(campaignLanguage({ languages: ['pol', 'eng'] }, 'cht')).toBe('eng');
    expect(campaignLanguage({ languages: ['rus', 'pol'] }, 'ger')).toBe('rus');
  });
});

describe('campaign mission launch', () => {
  it('names the map, its campaign, missions, language and the chosen civilization', () => {
    expect(campaignMissionQuery({ campaign: 'wonder', mapId: 'wonder-1', language: 'pol' })).toBe(
      '?map=wonder-1&campaign=wonder&missions=on&lang=pol',
    );
    expect(campaignMissionQuery({ campaign: 'wonder', mapId: 'wonder-1', language: 'eng', tribe: 2 })).toBe(
      '?map=wonder-1&campaign=wonder&missions=on&lang=eng&tribe=2',
    );
  });
  it('names a made campaign in a save, which an original map needs no name for', () => {
    const saved = (campaign?: Parameters<typeof withPlayedCampaign>[1]) =>
      withPlayedCampaign(new URLSearchParams({ map: 'first' }), campaign).toString();
    expect(saved(madeCampaignFixture())).toBe('map=first&campaign=made');
    expect(saved(campaignFixture())).toBe('map=first');
    expect(saved()).toBe('map=first');
  });
  it('changes only the person seat, leaving the map AI its tribe', () => {
    const roster = [
      { player: 0, colorId: 0, tribeId: 1, type: 'human', claimable: true },
      { player: 1, colorId: 1, tribeId: 1, type: 'ai', claimable: false },
    ] as const;
    const session = mapSession(
      new URLSearchParams(
        campaignMissionQuery({ campaign: 'wonder', mapId: 'm', language: 'pol', tribe: 2 }),
      ),
      roster,
    );
    expect(session.seats.map((seat) => [seat.player, seat.mode, seat.tribe])).toEqual([
      [0, 'human', 2],
      [1, 'map-ai', undefined],
    ]);
  });
});
