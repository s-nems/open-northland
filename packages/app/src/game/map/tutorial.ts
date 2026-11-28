import type { MapsIndexEntry } from '@open-northland/data';

/** The campaign number the converted mod gives its tutorial. Keying on it keeps the lessons found when a
 *  source folder or generated id is renamed. */
const TUTORIAL_CAMPAIGN_ID = 100;

/** The lesson number of a tutorial map, which orders the game's tutorial list; undefined for any other
 *  map. */
export function tutorialStepOf(campaign: MapsIndexEntry['campaign']): number | undefined {
  return campaign?.campaignId === TUTORIAL_CAMPAIGN_ID ? campaign.missionId : undefined;
}
