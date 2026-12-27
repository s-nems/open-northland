import type { CampaignPut, CampaignStore } from '@open-northland/content/campaign/store';
import type { CampaignDocument } from '@open-northland/map-format';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newCampaign, titled } from '../../src/campaigns/draft.js';
import { createCampaignSaver } from '../../src/campaigns/saver.js';
import { MADE, SAVED } from '../save/support.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const made = newCampaign({
  id: 'north',
  made: MADE,
  language: 'pol',
  title: 'A',
  picture: { kind: 'game', campaign: 'asgard' },
});

function setup(held: boolean, answers: CampaignPut[] = []) {
  const puts: { title: string | undefined; revision: number; over: number | null }[] = [];
  const store = {
    put: async (campaign: CampaignDocument, _pictures: unknown, over: CampaignDocument | null) => {
      puts.push({
        title: campaign.title.pol,
        revision: campaign.identity.revision,
        over: over?.identity.revision ?? null,
      });
      return answers.shift() ?? 'stored';
    },
  } as unknown as CampaignStore;
  const wrote = vi.fn<(outcome: CampaignPut) => void>();
  return {
    puts,
    wrote,
    saver: createCampaignSaver({ store, campaign: made, held, stamp: () => SAVED, wrote }),
  };
}

it('writes once the author rests, each save over the revision before it', async () => {
  const { puts, saver } = setup(true);
  saver.change(titled(saver.campaign, 'pol', 'B'));
  saver.change(titled(saver.campaign, 'pol', 'C'));
  await vi.runAllTimersAsync();
  saver.change(titled(saver.campaign, 'pol', 'D'));
  expect(await saver.settled()).toBe(true);
  expect(puts).toEqual([
    { title: 'C', revision: 2, over: 1 },
    { title: 'D', revision: 3, over: 2 },
  ]);
});

it('writes a new campaign over none, and keeps a change made while the store wrote', async () => {
  const { puts, saver } = setup(false);
  const first = saver.settled();
  await Promise.resolve();
  saver.change(titled(saver.campaign, 'pol', 'B'));
  await first;
  expect(await saver.settled()).toBe(true);
  expect(puts).toEqual([
    { title: 'A', revision: 1, over: null },
    { title: 'B', revision: 2, over: 1 },
  ]);
});

it('says a refused write and holds the change until one succeeds', async () => {
  const { puts, wrote, saver } = setup(true, ['full']);
  saver.change(titled(saver.campaign, 'pol', 'B'));
  expect(await saver.settled()).toBe(false);
  expect(wrote).toHaveBeenLastCalledWith('full');
  expect([saver.unsaved, saver.refusal]).toEqual([true, 'full']);
  expect(await saver.settled()).toBe(true);
  expect([saver.unsaved, saver.refusal]).toEqual([false, null]);
  expect(puts.map(({ over }) => over)).toEqual([1, 1]);
});
