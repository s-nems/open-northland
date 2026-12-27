import { loadShippedCampaigns } from '@open-northland/content/campaign/shipped';
import { contentUrl } from '@open-northland/content/url';
import type { Campaign, OriginalGame } from '@open-northland/data';
import { currentLocale, formatMessage, mapTextLanguage, messages } from '@open-northland/i18n';
import { campaignLogo } from '../../../campaign/locale.js';

/** The campaigns, read once they answer: an original game's logo is its campaign's title artwork. A
 *  failed read answers none and is asked again by the next row. */
let campaigns: Promise<readonly Campaign[]> | undefined;

/** "Source: <game>" for a map taken from one of the original games. */
export function gameSourceLabel(game: OriginalGame): string {
  const select = messages().mainMenu.mapSelect;
  return formatMessage(select.source, { game: select.originalGames[game] });
}

/**
 * A row's mark of the original game a map comes from: the game's logo in the reader's language once
 * the campaigns answer, named for a screen reader and on hover. Without a logo it stays empty.
 */
export function gameLogoBadge(game: OriginalGame): HTMLElement {
  const label = gameSourceLabel(game);
  const badge = document.createElement('span');
  badge.className = 'main-menu__game-logo';
  badge.setAttribute('role', 'img');
  badge.setAttribute('aria-label', label);
  badge.title = label;
  campaigns ??= loadShippedCampaigns().then((shipped) => shipped.campaigns);
  const read = campaigns;
  void read.then((list) => {
    if (list.length === 0 && campaigns === read) campaigns = undefined;
    const campaign = list.find((entry) => entry.id === game);
    const url = campaign === undefined ? undefined : campaignLogo(campaign, mapTextLanguage(currentLocale()));
    if (url === undefined) return;
    const img = document.createElement('img');
    img.alt = '';
    img.src = contentUrl(url);
    img.addEventListener('error', () => img.remove(), { once: true });
    badge.append(img);
  });
  return badge;
}
