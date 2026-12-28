import { Campaign } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  hasCampaignProgress,
  readCampaignProgress,
  resetCampaignProgress,
  skipCampaignStage,
} from '../../../../src/campaign/progress.js';
import {
  campaignFilms,
  campaignPassed,
  forgetRevealedRoutes,
  initialCampaign,
  readRevealedRoutes,
  rememberRevealedRoute,
  routeToReveal,
  unlockedStages,
} from '../../../../src/entries/main-menu/campaign/model.js';
import { campaignFixture, madeCampaignFixture, memoryStorage } from '../../../support/campaign.js';

describe('campaign screen stages', () => {
  it('lists only unlocked stages, numbered by their place in the campaign', () => {
    const campaign = campaignFixture();
    expect(unlockedStages(campaign, { unlocked: ['second'], completed: false })).toEqual([
      { stage: campaign.stages[1], number: 2 },
    ]);
    expect(
      unlockedStages(campaign, { unlocked: ['first', 'second'], completed: false }).map(
        ({ number }) => number,
      ),
    ).toEqual([1, 2]);
  });

  it('counts the missions behind the player, the newest open one among them only once completed', () => {
    const campaign = campaignFixture();
    const passed = (unlocked: readonly string[], completed: boolean): number =>
      campaignPassed(campaign, { unlocked, completed });
    expect([passed(['first'], false), passed(['first', 'second'], false)]).toEqual([0, 1]);
    expect(passed(['first', 'second'], true)).toBe(campaign.stages.length);
  });
});

it('draws the route into the newest stage once, never one into the first', () => {
  for (const campaign of [campaignFixture(), madeCampaignFixture()]) {
    const stages = (unlocked: readonly string[]) => unlockedStages(campaign, { unlocked, completed: false });
    expect(routeToReveal(stages(['first']), [])).toBeUndefined();
    expect(routeToReveal(stages(['first', 'second']), ['first'])).toBe('second');
    expect(routeToReveal(stages(['first', 'second']), ['second'])).toBeUndefined();
  }
});

const INTRO = {
  url: '/campaigns/test/video/intro.webm',
  audio: '/campaigns/test/pol/intro.webm',
  width: 640,
  height: 480,
};
const FINALE = {
  url: '/campaigns/test/video/video-0.webm',
  audio: '/campaigns/test/pol/video-0.webm',
  width: 640,
  height: 480,
  sequence: 0,
};
const withFilms = (): Campaign => {
  const campaign = campaignFixture();
  return Campaign.parse({
    ...campaign,
    movies: { ...campaign.movies, pol: { intro: INTRO, videos: [FINALE] } },
  });
};

describe('campaign screen films', () => {
  it('offers the intro whenever there is one, the finale only once completed', () => {
    const campaign = withFilms();
    expect(campaignFilms(campaign, 'pol', { unlocked: ['first'], completed: false })).toEqual({
      intro: INTRO,
      finale: undefined,
    });
    expect(campaignFilms(campaign, 'pol', { unlocked: ['first'], completed: true })).toEqual({
      intro: INTRO,
      finale: FINALE,
    });
  });
});

describe('campaign screen reset', () => {
  it('offers the reset only with progress and leaves stage 1 without the finale after confirming', () => {
    const campaign = withFilms();
    const storage = memoryStorage();
    expect(hasCampaignProgress(campaign, readCampaignProgress(campaign, storage))).toBe(false);
    skipCampaignStage(campaign, storage);
    skipCampaignStage(campaign, storage);
    const before = readCampaignProgress(campaign, storage);
    expect(hasCampaignProgress(campaign, before)).toBe(true);
    expect(campaignFilms(campaign, 'pol', before).finale).toEqual(FINALE);
    rememberRevealedRoute(storage, campaign, 'second');

    const after = resetCampaignProgress(campaign, storage);
    forgetRevealedRoutes(storage, campaign);
    expect(unlockedStages(campaign, after).map(({ stage }) => stage.mapId)).toEqual(['first']);
    expect(campaignFilms(campaign, 'pol', after)).toEqual({ intro: INTRO, finale: undefined });
    expect(hasCampaignProgress(campaign, after)).toBe(false);
    expect(readRevealedRoutes(storage, campaign)).toEqual([]);
  });
});

describe('campaign screen choice', () => {
  const first = campaignFixture();
  const second = Campaign.parse({
    ...first,
    id: 'other',
    order: 1,
    maps: [{ id: 'other-1', missionId: 1 }],
    stages: [{ mapId: 'other-1', title: { eng: 'Other' }, x: 0.5, y: 0.5 }],
  });

  it('opens the URL campaign, else the remembered one, else the first', () => {
    expect(initialCampaign([first, second], 'other', 'test')).toBe(second);
    expect(initialCampaign([first, second], null, 'other')).toBe(second);
    expect(initialCampaign([first, second], 'missing', 'gone')).toBe(first);
    expect(initialCampaign([], null, null)).toBeUndefined();
  });
});
