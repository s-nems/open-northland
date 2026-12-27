import type { SaveSlotInfo, SaveStore } from '@open-northland/client-shell/runtime/save-load/store';
import type { Campaign, MapTextLanguage } from '@open-northland/data';
import { IR_VERSION } from '@open-northland/data/ir-version';
import { currentLocale, type Locale } from '@open-northland/i18n';
import { SAVE_FORMAT_VERSION } from '@open-northland/sim';
import { loadCampaigns } from '../../../campaign/catalog.js';
import { campaignLanguage, localizedText } from '../../../campaign/locale.js';
import { type CampaignProgress, readCampaignProgress } from '../../../campaign/progress.js';
import { worldNameIndex } from '../../../view/runtime/save-load/world-names.js';
import { readChosenCampaign, unlockedStages } from '../campaign/model.js';

type ProgressStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** What the main screen offers first. */
export type Lead =
  | { readonly kind: 'save'; readonly slot: SaveSlotInfo; readonly world: string }
  | {
      readonly kind: 'mission';
      readonly campaign: string;
      readonly title: string;
      /** The mission's place in the campaign, from 1. */
      readonly number: number;
      readonly mapId: string;
      readonly language: MapTextLanguage;
    };

/** The newest save this build can load. A slot that does not record what wrote it is offered too: only
 *  loading it tells. */
export function newestLoadable(slots: readonly SaveSlotInfo[]): SaveSlotInfo | undefined {
  return slots.find(
    ({ writtenBy }) =>
      writtenBy === undefined ||
      writtenBy === null ||
      (writtenBy.formatVersion === SAVE_FORMAT_VERSION && writtenBy.irVersion === IR_VERSION),
  );
}

/** Reads as no saved progress: the first mission alone. */
const NO_PROGRESS: ProgressStorage = { getItem: () => null, setItem: () => undefined };

function progressOf(campaign: Campaign, storage: ProgressStorage): CampaignProgress {
  try {
    return readCampaignProgress(campaign, storage);
  } catch {
    return readCampaignProgress(campaign, NO_PROGRESS);
  }
}

/** The mission the player stands at: in the campaign they last chose, else in the first one they have
 *  not completed. */
export function missionLead(
  campaigns: readonly Campaign[],
  storage: ProgressStorage = NO_PROGRESS,
  locale: Locale = currentLocale(),
): Lead | null {
  const chosen = readChosenCampaign(storage);
  const order = [...campaigns.filter(({ id }) => id === chosen), ...campaigns];
  const campaign = order.find((one) => !progressOf(one, storage).completed) ?? order[0];
  if (campaign === undefined) return null;
  const reached = unlockedStages(campaign, progressOf(campaign, storage)).at(-1);
  if (reached === undefined) return null;
  const language = campaignLanguage(campaign, locale);
  return {
    kind: 'mission',
    campaign: localizedText(campaign.title, language),
    title: localizedText(reached.stage.title, language),
    number: reached.number,
    mapId: reached.stage.mapId,
    language,
  };
}

/** The game to go on with, or a campaign mission for a player who has none; null without either. */
export async function findLead(
  store: Pick<SaveStore, 'list'>,
  storage: ProgressStorage | undefined,
): Promise<Lead | null> {
  const slot = newestLoadable(await store.list().catch(() => []));
  if (slot === undefined) return missionLead(await loadCampaigns(), storage);
  const worldName = await worldNameIndex();
  return { kind: 'save', slot, world: worldName(slot.mapId, slot.worldTitle) ?? slot.name };
}
