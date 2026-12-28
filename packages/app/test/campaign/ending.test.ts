import type { MissionScript } from '@open-northland/sim';
import { expect, it } from 'vitest';
import { winWaitsForScript } from '../../src/campaign/ending.js';
import { campaignFixture, madeCampaignFixture } from '../support/campaign.js';

const PERSON = 0;
const RIVAL = 1;
const win = (player: number) => ({ opcode: 'MissionWon', player });
const WIN = win(PERSON);
const LOSE = { opcode: 'MissionFailed', player: PERSON };
const EXIT = { opcode: 'Exit' };
const activate = (missionIndex: number) => ({ opcode: 'ActivateMission', missionIndex });

/** A script of one mission per list of results. */
const script = (...missions: { opcode: string }[][]): MissionScript =>
  ({ missions: missions.map((results) => ({ results })) }) as unknown as MissionScript;

it('waits for the script to end a won map only where the win leads to its end', () => {
  const made = madeCampaignFixture();
  const waits = (of: MissionScript | undefined) => winWaitsForScript(made, of, PERSON);
  expect(waits(script([WIN, activate(1)], [activate(2), activate(0)], [EXIT]))).toBe(true);
  const film = { opcode: 'Mission quit and play video' };
  expect(waits(script([WIN, film]))).toBe(true);
  // The exit stands ready, but a defeat or a rival's win alone switches it on.
  expect(waits(script([WIN], [LOSE, activate(2)], [EXIT]))).toBe(false);
  expect(waits(script([WIN], [win(RIVAL), activate(2)], [EXIT]))).toBe(false);
  expect(waits(undefined)).toBe(false);
});

it('always waits in an original campaign, whose scripts hand over themselves', () => {
  expect(winWaitsForScript(campaignFixture(), undefined, PERSON)).toBe(true);
});
