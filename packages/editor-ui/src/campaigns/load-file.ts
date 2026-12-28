import type { CampaignStore } from '@open-northland/content/campaign/store';
import { localizedMapText } from '@open-northland/content/map/strings';
import type { MapTextLanguage } from '@open-northland/data';
import type { CopyStamp } from '@open-northland/editor/io';
import { formatMessage } from '@open-northland/i18n';
import { type EditorMessages, joinSentences } from '../i18n/index.js';
import type { LibraryClient } from '../library/client.js';
import { shownMapText } from '../shell/map-text.js';
import { askAboutCampaign } from './ask.js';
import { importCampaign } from './files.js';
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
  /** What says the campaign is in, its `{name}` filled here. */
  readonly loaded: string;
}

/** Reads the campaign of `file` and its maps (`importCampaign`), asking before it replaces a campaign or
 *  a differing map the player holds. Never rejects. */
export async function loadCampaignFile(file: Blob, deps: CampaignLoadDeps): Promise<CampaignLoad> {
  const { words, language, store } = deps;
  const own = words.campaigns;
  if (store === null) return { kind: 'refused', reason: own.unavailable };
  const ask = (question: typeof own.replace | typeof own.replaceMaps, text: string, danger: boolean) =>
    askAboutCampaign(question, text, { scale: deps.scale(), danger });
  const outcome = await importCampaign(file, {
    store,
    worker: deps.worker,
    copyStamp: deps.copyStamp,
    openMapId: deps.openMapId,
    replaceCampaign: (held) =>
      ask(own.replace, formatMessage(own.replace.text, { name: campaignName(held, words, language) }), true),
    replaceMaps: (held) => {
      const names = held.map(({ title, mapId }) => shownMapText(localizedMapText(title, language) ?? mapId));
      const text = formatMessage(own.replaceMaps.text, { names: names.join(NAME_JOINER) });
      return ask(own.replaceMaps, text, false);
    },
  }).catch(() => ({ kind: 'refused', why: 'failed' }) as const);
  if (outcome.kind === 'cancelled') return outcome;
  if (outcome.kind === 'refused') return { kind: 'refused', reason: own.failure[outcome.why] };
  const { campaign, failed, openKept } = outcome;
  const nameOfMap = (map: string): string =>
    campaignText(campaign.missions.find((each) => each.map === map)?.title ?? {}, language) ?? map;
  const text = joinSentences(words.shell, [
    formatMessage(deps.loaded, { name: campaignName(campaign, words, language) }),
    failed.length === 0
      ? ''
      : formatMessage(own.mapsFailed, { names: failed.map(nameOfMap).join(NAME_JOINER) }),
    openKept === null ? '' : own.openKept,
  ]);
  return { kind: 'loaded', text };
}
