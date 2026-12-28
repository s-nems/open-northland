import { type FramedCampaign, loadShippedCampaigns } from '@open-northland/content/campaign/shipped';
import type { Campaign } from '@open-northland/data';
import { loadPlayerCampaigns } from './player.js';

/** A campaign as the campaign screen offers it. */
export interface ListedCampaign extends FramedCampaign {
  /** Set on a campaign the player made or loaded; the data pack's own have none. */
  readonly community?: true;
  /** The missions whose map is not on this device or that the game does not play. */
  readonly missing?: ReadonlySet<string>;
}

/** Every campaign the screen offers: the data pack's, then the player's own. */
export async function loadCampaigns(): Promise<readonly ListedCampaign[]> {
  const shipped = await loadShippedCampaigns();
  return [...shipped.campaigns, ...(await loadPlayerCampaigns(shipped))];
}

/** The original campaign whose map `mapId` is; its scripts name the campaign's other maps by number. */
export function campaignForMap(campaigns: readonly Campaign[], mapId: string): Campaign | undefined {
  return campaigns.find(
    (campaign) => campaign.campaignId !== undefined && campaign.maps.some((map) => map.id === mapId),
  );
}

/** The campaign map `mapId` plays for: the one its launch names, as a map may be a mission of several and
 *  is also played alone, else the original campaign it belongs to. */
export function playedCampaign(
  campaigns: readonly Campaign[],
  mapId: string,
  named: string | null,
): Campaign | undefined {
  const launched = campaigns.find(
    (campaign) => campaign.id === named && campaign.stages.some((stage) => stage.mapId === mapId),
  );
  return launched ?? campaignForMap(campaigns, mapId);
}
