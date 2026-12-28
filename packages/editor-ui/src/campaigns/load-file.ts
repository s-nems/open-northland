import type { CampaignStore } from '@open-northland/content/campaign/store';
import { localizedMapText } from '@open-northland/content/map/strings';
import type { MapTextLanguage } from '@open-northland/data';
import type { CopyStamp } from '@open-northland/editor/io';
import { bcp47Tag, formatMessage } from '@open-northland/i18n';
import type { CampaignDocument } from '@open-northland/map-format';
import { type EditorMessages, joinSentences } from '../i18n/index.js';
import type { LibraryClient } from '../library/client.js';
import { importFailureText } from '../map-file/refusal.js';
import { shownMapText } from '../shell/map-text.js';
import { askAboutCampaign, type CampaignQuestion } from './ask.js';
import { type FailedMap, importCampaign } from './files.js';
import { campaignName, campaignText } from './names.js';

/** Between the names of several maps in one sentence. */
export const NAME_JOINER = ', ';

/** How a campaign's file ended, in the player's words. */
export type CampaignLoad =
  | { readonly kind: 'loaded'; readonly text: string }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'refused'; readonly reason: string };

export interface CampaignLoadDeps {
  readonly words: EditorMessages;
  readonly language: MapTextLanguage;
  /** The interface scale the questions open at. */
  readonly scale: () => number;
  /** Null where the page keeps no campaigns. */
  readonly store: CampaignStore | null;
  readonly worker: Pick<LibraryClient, 'importZip'>;
  readonly copyStamp: () => CopyStamp | null;
  /** The id of the map open in the editor; null where none is. */
  readonly openMapId: () => string | null;
  /** Whether the screen that asked is gone. */
  readonly ended: () => boolean;
  /** What says the campaign is in, its `{name}` filled here. */
  readonly loaded: string;
}

/** Reads the campaign of `file` and its maps (`importCampaign`), asking before it replaces a campaign or
 *  a differing map the player holds. Never rejects. */
export async function loadCampaignFile(file: Blob, deps: CampaignLoadDeps): Promise<CampaignLoad> {
  const { words, language, store } = deps;
  const own = words.campaigns;
  if (store === null) return { kind: 'refused', reason: own.unavailable };
  // No question opens over another screen: what the player holds then stays.
  const ask = async (question: CampaignQuestion, text: string, danger: boolean) =>
    !deps.ended() && (await askAboutCampaign(question, text, { scale: deps.scale(), danger }));
  const dated = new Intl.DateTimeFormat(bcp47Tag(), { dateStyle: 'medium', timeStyle: 'short' });
  const savedAt = ({ identity }: CampaignDocument): string => dated.format(new Date(identity.saved.at));
  const outcome = await importCampaign(file, {
    store,
    worker: deps.worker,
    copyStamp: deps.copyStamp,
    openMapId: deps.openMapId,
    replaceCampaign: (held, incoming) => {
      const name = campaignName(held, words, language);
      const dates = { held: savedAt(held), incoming: savedAt(incoming) };
      return ask(own.replace, formatMessage(own.replace.text, { name, ...dates }), true);
    },
    replaceMaps: (held) => {
      const names = held.map(({ title, mapId }) => shownMapText(localizedMapText(title, language) ?? mapId));
      const text = formatMessage(own.replaceMaps.text, { names: names.join(NAME_JOINER) });
      return ask(own.replaceMaps, text, false);
    },
  }).catch(() => ({ kind: 'refused', why: 'failed', mapsTaken: false }) as const);
  if (outcome.kind === 'cancelled') return outcome;
  if (outcome.kind === 'refused') {
    const maps = outcome.mapsTaken ? own.mapsTaken : '';
    return { kind: 'refused', reason: joinSentences(words.shell, [own.failure[outcome.why], maps]) };
  }
  const { campaign, failed, openKept } = outcome;
  const nameOf = ({ map, title }: FailedMap): string => {
    const at = campaign.missions.findIndex((mission) => mission.map === map);
    return campaignText(campaign.missions[at]?.title ?? title ?? {}, language) ?? `#${at + 1}`;
  };
  const why = failed.find(({ failure }) => failure !== null && failure.kind !== 'failed')?.failure;
  const text = joinSentences(words.shell, [
    formatMessage(deps.loaded, { name: campaignName(campaign, words, language) }),
    failed.length === 0 ? '' : formatMessage(own.mapsFailed, { names: failed.map(nameOf).join(NAME_JOINER) }),
    why == null ? '' : importFailureText(why, words.mapFile),
    openKept === null ? '' : own.openKept,
  ]);
  return { kind: 'loaded', text };
}
