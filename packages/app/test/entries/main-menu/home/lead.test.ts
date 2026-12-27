import type { SaveSlotInfo } from '@open-northland/client-shell/runtime/save-load/store';
import { Campaign } from '@open-northland/data';
import { IR_VERSION } from '@open-northland/data/ir-version';
import { SAVE_FORMAT_VERSION } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { completeCampaign, skipCampaignStage } from '../../../../src/campaign/progress.js';
import { rememberChosenCampaign } from '../../../../src/entries/main-menu/campaign/model.js';
import { missionLead, newestLoadable } from '../../../../src/entries/main-menu/home/lead.js';
import { campaignFixture, memoryStorage } from '../../../support/campaign.js';

const slot = (id: string, writtenBy: SaveSlotInfo['writtenBy']): SaveSlotInfo => ({
  id,
  name: id,
  mapId: 'forest',
  worldTitle: null,
  tick: 0,
  entry: null,
  savedAt: 1,
  seed: 1,
  thumbnail: null,
  ...(writtenBy === undefined ? {} : { writtenBy }),
});
const CURRENT = { formatVersion: SAVE_FORMAT_VERSION, irVersion: IR_VERSION };

describe('newestLoadable', () => {
  it('passes over saves another save format, other content or an unnamed build wrote', () => {
    const older = slot('older', { ...CURRENT, formatVersion: SAVE_FORMAT_VERSION - 1 });
    const otherContent = slot('content', { ...CURRENT, irVersion: IR_VERSION - 1 });
    const loadable = slot('loadable', CURRENT);
    expect(newestLoadable([older, otherContent, loadable])?.id).toBe('loadable');
    expect(newestLoadable([older, otherContent])).toBeUndefined();
    expect(newestLoadable([slot('unknown', null), slot('unrecorded', undefined), loadable])?.id).toBe(
      'loadable',
    );
  });
});

describe('missionLead', () => {
  const first = campaignFixture();
  const second = Campaign.parse({ ...campaignFixture(), id: 'second-campaign', order: 2 });

  it('starts a new player on the first mission and follows the campaign from there', () => {
    const storage = memoryStorage();
    const start = missionLead([first, second], storage, 'pol');
    expect(start).toMatchObject({ kind: 'mission', number: 1, mapId: first.stages[0]?.mapId });
    skipCampaignStage(first, storage);
    expect(missionLead([first, second], storage, 'pol')).toMatchObject({
      number: 2,
      mapId: first.stages[1]?.mapId,
    });
  });

  it('leads to the chosen campaign, and past a completed one', () => {
    const storage = memoryStorage();
    skipCampaignStage(second, storage);
    rememberChosenCampaign(storage, second.id);
    expect(missionLead([first, second], storage, 'pol')).toMatchObject({ number: 2 });
    completeCampaign(second, storage);
    expect(missionLead([first, second], storage, 'pol')).toMatchObject({ number: 1 });
    expect(missionLead([], storage, 'pol')).toBeNull();
  });
});
