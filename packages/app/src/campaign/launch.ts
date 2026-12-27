import { type Campaign, type MapTextLanguage, RECOMMENDED_CIVILIZATION_TRIBE } from '@open-northland/data';
import type { MapOptionChoices, SessionRules } from '@open-northland/lockstep';
import { HUMAN_TRIBE_PARAM } from '@open-northland/platform/url-params';
import { writeMapOptionsParam } from '@open-northland/world/game/match/map-options';
import { writeSessionRuleParams } from '@open-northland/world/game/match/session-url';

/** The tribe `campaign` was designed for, which its maps seat the person as. */
export const recommendedTribe = (campaign: Pick<Campaign, 'tribe'>): number =>
  campaign.tribe ?? RECOMMENDED_CIVILIZATION_TRIBE;

/** The launch parameter that names the campaign a mission is played for. */
export const CAMPAIGN_PARAM = 'campaign';

/** `search`, the entry a save records, naming the made campaign its world is played for: such a campaign
 *  is known by its launch alone, where an original's map names its own. */
export function withPlayedCampaign(
  search: URLSearchParams,
  campaign: Pick<Campaign, 'id' | 'campaignId'> | undefined,
): URLSearchParams {
  if (campaign !== undefined && campaign.campaignId === undefined) search.set(CAMPAIGN_PARAM, campaign.id);
  return search;
}

export interface CampaignMissionLaunch {
  /** The id of the campaign the mission is played for. */
  readonly campaign: string;
  readonly mapId: string;
  readonly language: MapTextLanguage;
  /** The civilization of the person's seat; the map's own when omitted. Map AIs keep theirs. */
  readonly tribe?: number;
  /** The rules the person chose for the campaign; the map's own where omitted. */
  readonly rules?: SessionRules;
  /** What the person picked of the mission's own options; the author's start values where omitted. */
  readonly options?: MapOptionChoices;
}

/** The entry search that starts a campaign mission; the menu layers carried settings over it. */
export function campaignMissionQuery({
  campaign,
  mapId,
  language,
  tribe,
  rules,
  options,
}: CampaignMissionLaunch): string {
  const params = new URLSearchParams({
    map: mapId,
    [CAMPAIGN_PARAM]: campaign,
    missions: 'on',
    lang: language,
  });
  if (tribe !== undefined) params.set(HUMAN_TRIBE_PARAM, String(tribe));
  if (rules !== undefined) writeSessionRuleParams(params, rules);
  writeMapOptionsParam(params, options);
  return `?${params}`;
}
