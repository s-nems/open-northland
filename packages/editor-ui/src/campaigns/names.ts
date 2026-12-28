import { localizedMapText } from '@open-northland/content/map/strings';
import { MAP_TEXT_LANGUAGES, type MapTextLanguage } from '@open-northland/data';
import type { CampaignDocument } from '@open-northland/map-format';
import type { EditorMessages } from '../i18n/index.js';
import { shownMapText } from '../shell/map-text.js';

/** `text` as a reader of `language` sees it, from the languages the game knows; null where it has none. */
export function campaignText(
  text: { readonly [code: string]: string | undefined },
  language: MapTextLanguage,
): string | null {
  const known = Object.fromEntries(
    MAP_TEXT_LANGUAGES.flatMap((each) => (text[each] === undefined ? [] : [[each, text[each]]])),
  );
  const shown = localizedMapText(known, language);
  return shown === undefined ? null : shownMapText(shown);
}

export const campaignName = (
  campaign: Pick<CampaignDocument, 'title'>,
  words: EditorMessages,
  language: MapTextLanguage,
): string => campaignText(campaign.title, language) ?? words.campaigns.unnamed;
