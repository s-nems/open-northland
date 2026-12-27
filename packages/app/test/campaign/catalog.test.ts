import { expect, it } from 'vitest';
import { campaignForMap, playedCampaign } from '../../src/campaign/catalog.js';
import { campaignFixture, madeCampaignFixture } from '../support/campaign.js';

it('plays a map for the campaign its launch names, and a map started alone for its original one', () => {
  const original = campaignFixture();
  const made = madeCampaignFixture();
  const campaigns = [made, original];
  expect(playedCampaign(campaigns, 'first', 'made')).toBe(made);
  expect(playedCampaign(campaigns, 'first', null)).toBe(original);
  expect(playedCampaign(campaigns, 'elsewhere', 'made')).toBeUndefined();
  expect(playedCampaign([made], 'first', null)).toBeUndefined();
  expect(campaignForMap(campaigns, 'child')).toBe(original);
});
