import { STANDARD_CUSTOM_RULES } from '@open-northland/lockstep';
import { describe, expect, it } from 'vitest';
import {
  readCampaignRules,
  rememberCampaignRules,
} from '../../../../src/entries/main-menu/campaign/rules.js';
import { type LobbyOptions, lobbyRules } from '../../../../src/entries/main-menu/lobby/model.js';
import { memoryStorage } from '../../../support/campaign.js';

describe('the campaign rules', () => {
  it("keep the viewer's choice, the authored ore stock included, for the next visit", () => {
    const storage = memoryStorage();
    const chosen: LobbyOptions = {
      ...readCampaignRules(storage),
      oreYield: null,
      basicYield: 3,
      settlerNeeds: false,
      custom: { ...STANDARD_CUSTOM_RULES, playerHitpoints: 200, aiLoot: false },
    };
    rememberCampaignRules(storage, chosen);
    expect(lobbyRules(readCampaignRules(storage))).toEqual(lobbyRules(chosen));
  });
});
