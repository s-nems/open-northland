import { type PageApi, pageApi } from '@open-northland/client-shell/api/page';
import { RankedApi } from '@open-northland/client-shell/api/ranked';
import { loadMapSources } from '@open-northland/content/map-source/index';
import { mapItems } from '../map-select/items.js';
import type { RankingContext } from './context.js';
import { type ProfileOf, profileDialog } from './profile/dialog.js';
import './ranking.css';
import { type RankingView, seasonRanking } from './view.js';

export type { RankingView } from './view.js';

interface RankingViewDeps {
  /** Leads to a ranked game; null where none can be played now. */
  readonly play: () => (() => void) | null;
}

/** The season's players and matches, as a view of the multiplayer screen. */
export const rankingView = ({ play }: RankingViewDeps): RankingView => seasonRanking(pageRanking(), play);

/** The profile of a player as a dialog over the lobby or a room. Without `openMatch` its matches lead nowhere. */
export const openProfile = (
  by: ProfileOf,
  anchor: HTMLElement,
  openMatch: ((id: string) => void) | null,
): { close(): void } => profileDialog(pageRanking(), by, anchor, openMatch);

function pageRanking(): Omit<RankingContext, 'closed'> {
  const { client, account } = pageApi();
  return {
    api: new RankedApi(client),
    viewer: viewerOf(account),
    maps: loadMapSources().then(mapItems, () => new Map()),
  };
}

/** Whose account is signed in. A page that never had one asks nothing. */
async function viewerOf(account: PageApi['account']): Promise<string | null> {
  if (account.name === null) return null;
  const asked = await account.signedIn();
  return asked.ok ? (asked.value?.id ?? null) : null;
}
