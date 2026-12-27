import type { MissionScript } from '@open-northland/sim';
import { expect, it } from 'vitest';
import { winWaitsForScript } from '../../src/campaign/ending.js';
import { campaignFixture, madeCampaignFixture } from '../support/campaign.js';

/** A script of one mission per list of opcodes. */
const script = (...missions: string[][]): MissionScript =>
  ({
    missions: missions.map((opcodes) => ({ results: opcodes.map((opcode) => ({ opcode })) })),
  }) as unknown as MissionScript;

it('waits for the script to end a won map only where it does, and always in an original campaign', () => {
  const made = madeCampaignFixture();
  expect(winWaitsForScript(made, script(['MissionWon', 'ActivateMission'], ['Exit']))).toBe(true);
  expect(winWaitsForScript(made, script(['MissionWon'], ['MissionFailed', 'Exit']))).toBe(false);
  expect(winWaitsForScript(made, undefined)).toBe(false);
  expect(winWaitsForScript(campaignFixture(), undefined)).toBe(true);
});
