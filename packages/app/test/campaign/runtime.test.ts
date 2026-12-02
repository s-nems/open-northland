import type { WorldSnapshot } from '@open-northland/sim';
import { describe, expect, it, vi } from 'vitest';
import { readCampaignProgress } from '../../src/campaign/progress.js';
import { type CampaignFailureRecovery, createCampaignRuntime } from '../../src/campaign/runtime.js';
import { campaignFixture, memoryStorage } from '../support/campaign.js';

const ENGLISH_VIDEO = expect.objectContaining({ audio: '/campaigns/test/eng/video-1.webm' });
const PLAYER_LANGUAGE = 'eng' as const;

const LOCAL_PLAYER = 0;
const OTHER_PLAYER = 1;

function setup(worldToken = 'first') {
  const campaign = campaignFixture();
  const storage = memoryStorage();
  const deps = {
    campaign,
    language: PLAYER_LANGUAGE,
    worldToken,
    localPlayer: LOCAL_PLAYER,
    storage,
    pause: vi.fn(),
    resume: vi.fn(),
    play: vi.fn(async () => undefined),
    exit: vi.fn(),
    failed: vi.fn<(recovery: CampaignFailureRecovery) => void>(),
    signal: new AbortController().signal,
  };
  return { ...deps, runtime: createCampaignRuntime(deps) };
}

describe('campaign handovers', () => {
  it('persists all grants before forwarding an exit or submap', () => {
    const t = setup();
    const proceed = vi.fn(() =>
      expect(readCampaignProgress(t.campaign, t.storage).unlocked).toContain('second'),
    );
    t.runtime.events(
      [
        { kind: 'missionExit', mission: 1 },
        { kind: 'missionCampaignUnlock', campaignId: 3, mapId: 20 },
      ],
      proceed,
    );
    expect(proceed).toHaveBeenCalledOnce();
  });
  it('claims a movie batch once: pause, persist the grants, play, then exit', async () => {
    const t = setup();
    const proceed = vi.fn();
    t.play.mockImplementation(async () => {
      expect(t.pause).toHaveBeenCalledOnce();
      expect(readCampaignProgress(t.campaign, t.storage).unlocked).toContain('second');
      expect(t.exit).not.toHaveBeenCalled();
    });
    const events = [
      { kind: 'missionVideo', sequence: 1 },
      { kind: 'missionExit', mission: 1 },
      { kind: 'missionCampaignUnlock', campaignId: 3, mapId: 20 },
    ] as const;
    t.runtime.events(events, proceed);
    t.runtime.events(events, proceed);
    await vi.waitFor(() => expect(t.exit).toHaveBeenCalledOnce());
    expect(t.play).toHaveBeenCalledExactlyOnceWith(ENGLISH_VIDEO, PLAYER_LANGUAGE);
    expect(proceed).not.toHaveBeenCalled();
    expect(t.resume).not.toHaveBeenCalled();
  });
  it('restores retained grants and movie without requiring repeated events', async () => {
    const t = setup();
    const snapshot = {
      entities: [
        {
          id: 1,
          components: { MissionCampaign: { unlockedMaps: [{ campaignId: 3, mapId: 20 }], video: 1 } },
        },
      ],
    } as unknown as WorldSnapshot;
    t.runtime.restore(snapshot);
    await vi.waitFor(() => expect(t.play).toHaveBeenCalledWith(ENGLISH_VIDEO, PLAYER_LANGUAGE));
    expect(readCampaignProgress(t.campaign, t.storage).unlocked).toContain('second');
  });
  it('does not access storage for ordinary events and retains grants when reads fail', () => {
    const t = setup();
    const proceed = vi.fn();
    vi.spyOn(t.storage, 'getItem').mockImplementationOnce(() => {
      throw new DOMException('Blocked storage', 'SecurityError');
    });
    t.runtime.events([{ kind: 'missionExit', mission: 1 }], proceed);
    expect(proceed).toHaveBeenCalledOnce();
    t.runtime.events([{ kind: 'missionCampaignUnlock', campaignId: 3, mapId: 20 }], proceed);
    expect(t.runtime.isPending()).toBe(true);
    expect(proceed).toHaveBeenCalledOnce();
    t.failed.mock.calls[0]?.[0].retry();
    expect(readCampaignProgress(t.campaign, t.storage).unlocked).toContain('second');
  });
  it('keeps a failed grant batch for retry before transition', () => {
    const t = setup();
    const proceed = vi.fn();
    vi.spyOn(t.storage, 'setItem').mockImplementationOnce(() => {
      throw new Error('quota');
    });
    t.runtime.events([{ kind: 'missionCampaignUnlock', campaignId: 3, mapId: 20 }], proceed);
    expect(proceed).not.toHaveBeenCalled();
    expect(t.runtime.isPending()).toBe(true);
    t.failed.mock.calls[0]?.[0].retry();
    expect(proceed).toHaveBeenCalledOnce();
    expect(t.runtime.isPending()).toBe(false);
  });
  it('drops a failed batch and plays on when the player continues without saving', () => {
    const t = setup();
    const proceed = vi.fn();
    vi.spyOn(t.storage, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    t.runtime.events([{ kind: 'missionCampaignUnlock', campaignId: 3, mapId: 20 }], proceed);
    expect(t.pause).toHaveBeenCalledOnce();
    t.failed.mock.calls[0]?.[0].continueWithoutSaving();
    expect(proceed).toHaveBeenCalledOnce();
    expect(t.resume).toHaveBeenCalledOnce();
    expect(t.runtime.isPending()).toBe(false);
    expect(readCampaignProgress(t.campaign, t.storage).unlocked).toEqual(['first']);
    t.runtime.events([{ kind: 'missionExit', mission: 1 }], proceed);
    expect(proceed).toHaveBeenCalledTimes(2);
  });
  it('still plays a batch film after continuing without saving its grants', async () => {
    const t = setup();
    vi.spyOn(t.storage, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    t.runtime.events(
      [
        { kind: 'missionVideo', sequence: 1 },
        { kind: 'missionCampaignUnlock', campaignId: 3, mapId: 20 },
      ],
      vi.fn(),
    );
    t.failed.mock.calls[0]?.[0].continueWithoutSaving();
    await vi.waitFor(() => expect(t.exit).toHaveBeenCalledOnce());
    expect(t.play).toHaveBeenCalledExactlyOnceWith(ENGLISH_VIDEO, PLAYER_LANGUAGE);
    expect(t.failed).toHaveBeenCalledOnce();
  });
  it('completes the campaign when the local seat wins its last stage', () => {
    const t = setup('second');
    const proceed = vi.fn(() => expect(readCampaignProgress(t.campaign, t.storage).completed).toBe(true));
    t.runtime.events([{ kind: 'playerWon', player: OTHER_PLAYER }], vi.fn());
    expect(readCampaignProgress(t.campaign, t.storage).completed).toBe(false);
    t.runtime.events([{ kind: 'playerWon', player: LOCAL_PLAYER, scripted: true }], proceed);
    expect(proceed).toHaveBeenCalledOnce();
  });
  it('does not complete the campaign on an earlier stage win', () => {
    const t = setup('first');
    const proceed = vi.fn();
    t.runtime.events([{ kind: 'playerWon', player: LOCAL_PLAYER }], proceed);
    expect(proceed).toHaveBeenCalledOnce();
    expect(readCampaignProgress(t.campaign, t.storage).completed).toBe(false);
  });
});
