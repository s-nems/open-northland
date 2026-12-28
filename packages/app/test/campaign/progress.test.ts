import { describe, expect, it } from 'vitest';
import {
  campaignProgressKey,
  canSkipCampaignStage,
  completeCampaign,
  grantCampaignMaps,
  hasCampaignProgress,
  passCampaignStage,
  readCampaignProgress,
  resetCampaignProgress,
  skipCampaignStage,
} from '../../src/campaign/progress.js';
import { campaignFixture, madeCampaignFixture, memoryStorage } from '../support/campaign.js';

describe('campaign progression', () => {
  it('starts at the authored first stage and persists only main-stage grants in this campaign', () => {
    const campaign = campaignFixture();
    const storage = memoryStorage();
    expect(readCampaignProgress(campaign, storage).unlocked).toEqual(['first']);
    grantCampaignMaps(
      campaign,
      [
        { campaignId: 9, mapId: 20 },
        { campaignId: 3, mapId: 11 },
      ],
      storage,
    );
    expect(readCampaignProgress(campaign, storage).unlocked).toEqual(['first']);
    grantCampaignMaps(
      campaign,
      [
        { campaignId: 3, mapId: 20 },
        { campaignId: 3, mapId: 20 },
      ],
      storage,
    );
    expect(readCampaignProgress(campaign, storage).unlocked).toEqual(['first', 'second']);
    expect(readCampaignProgress({ ...campaign, languages: ['eng'] }, storage).unlocked).toEqual([
      'first',
      'second',
    ]);
    expect(readCampaignProgress({ ...campaign, id: 'other' }, storage).unlocked).toEqual(['first']);
  });
  it('opens a completed campaign again at the stage its author added since', () => {
    const grown = madeCampaignFixture();
    const before = { ...grown, stages: grown.stages.slice(0, 1) };
    const storage = memoryStorage();
    expect(passCampaignStage(before, 'first', storage).completed).toBe(true);
    expect(readCampaignProgress(grown, storage)).toEqual({
      unlocked: ['first', 'second'],
      completed: false,
    });
    passCampaignStage(grown, 'second', storage);
    expect(readCampaignProgress(grown, storage).completed).toBe(true);
    // An original's script completes it, whatever stages it left out.
    const original = campaignFixture();
    completeCampaign(original, storage);
    expect(readCampaignProgress(original, storage)).toEqual({ unlocked: ['first'], completed: true });
  });
  it('recovers corrupt progress and unlocks the next stage once', () => {
    const campaign = campaignFixture();
    const storage = memoryStorage();
    storage.setItem(campaignProgressKey(campaign), '{broken');
    expect(skipCampaignStage(campaign, storage).unlocked).toEqual(['first', 'second']);
    expect(skipCampaignStage(campaign, storage).unlocked).toEqual(['first', 'second']);
  });
  it('completes the campaign once the skip passes the last stage, keeping its grants', () => {
    const campaign = campaignFixture();
    const storage = memoryStorage();
    expect(readCampaignProgress(campaign, storage).completed).toBe(false);
    skipCampaignStage(campaign, storage);
    const last = readCampaignProgress(campaign, storage);
    expect(last).toEqual({ unlocked: ['first', 'second'], completed: false });
    expect(canSkipCampaignStage(campaign, last)).toBe(true);
    const done = skipCampaignStage(campaign, storage);
    expect(done).toEqual({ unlocked: ['first', 'second'], completed: true });
    expect(readCampaignProgress(campaign, storage)).toEqual(done);
    expect(canSkipCampaignStage(campaign, done)).toBe(false);
    expect(skipCampaignStage(campaign, storage)).toEqual(done);
  });
  it('resets one campaign to its first stage and leaves the others alone', () => {
    const campaign = campaignFixture();
    const other = { ...campaign, id: 'other' };
    const storage = memoryStorage();
    skipCampaignStage(campaign, storage);
    skipCampaignStage(campaign, storage);
    skipCampaignStage(other, storage);
    expect(hasCampaignProgress(campaign, readCampaignProgress(campaign, storage))).toBe(true);
    const reset = resetCampaignProgress(campaign, storage);
    expect(reset).toEqual({ unlocked: ['first'], completed: false });
    expect(readCampaignProgress(campaign, storage)).toEqual(reset);
    expect(hasCampaignProgress(campaign, reset)).toBe(false);
    expect(readCampaignProgress(other, storage)).toEqual({ unlocked: ['first', 'second'], completed: false });
  });
});
