import type { Campaign } from '@open-northland/data';

export interface CampaignProgress {
  readonly unlocked: readonly string[];
  /** The last stage was won or skipped past, which opens the finale for replay. */
  readonly completed: boolean;
}

type ProgressStorage = Pick<Storage, 'getItem' | 'setItem'>;
const PREFIX = 'open-northland:campaign:v2:';
const MAX_PROGRESS_BYTES = 65536;

/** One progress per campaign, whatever language or civilization its missions were played in. */
export function campaignProgressKey(campaign: Pick<Campaign, 'id'>): string {
  return `${PREFIX}${campaign.id}`;
}

/**
 * First stage is available even after storage loss. Malformed state cannot unlock arbitrary maps, and
 * anything but a literal `true` reads as not completed. A completed campaign that opens by winning and has
 * got a new stage since is open again at that stage.
 */
export function readCampaignProgress(campaign: Campaign, storage: ProgressStorage): CampaignProgress {
  const initial = campaign.stages[0]?.mapId;
  const allowed = new Set(campaign.stages.map((stage) => stage.mapId));
  const unlocked = new Set(initial === undefined ? [] : [initial]);
  let completed = false;
  const raw = storage.getItem(campaignProgressKey(campaign));
  if (raw !== null && raw.length <= MAX_PROGRESS_BYTES) {
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      value = null;
    }
    if (value !== null && typeof value === 'object') {
      if ('unlocked' in value && Array.isArray(value.unlocked))
        for (const id of value.unlocked) if (typeof id === 'string' && allowed.has(id)) unlocked.add(id);
      completed = 'completed' in value && value.completed === true;
    }
  }
  const added = campaign.stages.find((stage) => !unlocked.has(stage.mapId));
  if (completed && added !== undefined && opensByWinning(campaign))
    return { unlocked: [...unlocked, added.mapId], completed: false };
  return { unlocked: [...unlocked], completed };
}

function writeProgress(
  campaign: Campaign,
  progress: CampaignProgress,
  storage: ProgressStorage,
): CampaignProgress {
  storage.setItem(campaignProgressKey(campaign), JSON.stringify(progress));
  return progress;
}

/** The stage whose win completes the campaign: the last one in campaign order. */
export function isFinalCampaignStage(campaign: Campaign, mapId: string | undefined): boolean {
  return mapId !== undefined && campaign.stages.at(-1)?.mapId === mapId;
}

/** Merges `stages`, by map id, with the latest stored ones before writing. Storage failures reach the UI. */
function unlockStages(
  campaign: Campaign,
  stages: readonly string[],
  storage: ProgressStorage,
): CampaignProgress {
  const { unlocked, completed } = readCampaignProgress(campaign, storage);
  const known = stages.filter((id) => campaign.stages.some((stage) => stage.mapId === id));
  return writeProgress(campaign, { unlocked: [...new Set([...unlocked, ...known])], completed }, storage);
}

/** Unlocks the stages an original campaign's script grants by number. */
export function grantCampaignMaps(
  campaign: Campaign,
  maps: readonly { readonly campaignId: number; readonly mapId: number }[],
  storage: ProgressStorage,
): CampaignProgress {
  const granted = maps
    .filter((grant) => grant.campaignId === campaign.campaignId)
    .flatMap((grant) => campaign.maps.find((map) => map.missionId === grant.mapId)?.id ?? []);
  return unlockStages(campaign, granted, storage);
}

/** Whether winning a stage opens the next: a campaign whose maps' scripts unlock no stage by number. */
export const opensByWinning = (campaign: Campaign): boolean => campaign.campaignId === undefined;

/** A won stage of a campaign that opens by winning: the next one opens, the last completes it with every
 *  stage open, though it was won from a save after the progress was lost. */
export function passCampaignStage(
  campaign: Campaign,
  mapId: string,
  storage: ProgressStorage,
): CampaignProgress {
  if (isFinalCampaignStage(campaign, mapId)) {
    const unlocked = campaign.stages.map((stage) => stage.mapId);
    return writeProgress(campaign, { unlocked, completed: true }, storage);
  }
  const at = campaign.stages.findIndex((stage) => stage.mapId === mapId);
  const next = at < 0 ? undefined : campaign.stages[at + 1];
  return unlockStages(campaign, next === undefined ? [] : [next.mapId], storage);
}

/** Merges with the latest stored grants; storage failures reach the caller. */
export function completeCampaign(campaign: Campaign, storage: ProgressStorage): CampaignProgress {
  const progress = readCampaignProgress(campaign, storage);
  return writeProgress(campaign, { ...progress, completed: true }, storage);
}

/** The stage a skip unlocks. Skipping does not forge a mission outcome or alter a save. */
export function nextCampaignStage(campaign: Campaign, progress: CampaignProgress): string | undefined {
  return campaign.stages.find((stage) => !progress.unlocked.includes(stage.mapId))?.mapId;
}

/** Unlocks the next stage, or past the last one completes the campaign; a completed campaign has none. */
export function skipCampaignStage(campaign: Campaign, storage: ProgressStorage): CampaignProgress {
  const progress = readCampaignProgress(campaign, storage);
  const next = nextCampaignStage(campaign, progress);
  if (next === undefined) return progress.completed ? progress : completeCampaign(campaign, storage);
  return unlockStages(campaign, [next], storage);
}

/** Whether a skip has anything left to do: a locked stage, or an unfinished last one. */
export function canSkipCampaignStage(campaign: Campaign, progress: CampaignProgress): boolean {
  return nextCampaignStage(campaign, progress) !== undefined || !progress.completed;
}

/** Back to the first stage, not completed; other campaigns keep their own keys. */
export function resetCampaignProgress(campaign: Campaign, storage: ProgressStorage): CampaignProgress {
  const initial = campaign.stages[0]?.mapId;
  return writeProgress(
    campaign,
    { unlocked: initial === undefined ? [] : [initial], completed: false },
    storage,
  );
}

/** Whether a reset would forget anything: a stage past the first, or the completion. */
export function hasCampaignProgress(campaign: Campaign, progress: CampaignProgress): boolean {
  const initial = campaign.stages[0]?.mapId;
  return progress.completed || progress.unlocked.some((mapId) => mapId !== initial);
}
