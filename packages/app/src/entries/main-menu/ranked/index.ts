import { type PageApi, pageApi } from '@open-northland/client-shell/api/page';
import { RankedApi } from '@open-northland/client-shell/api/ranked';
import { apiBaseUrl, loadMapSources } from '@open-northland/content/map-source/index';
import { type MapSelectItem, mapSourceItem } from '@open-northland/content/map-source/listing';
import { messages } from '@open-northland/i18n';
import type { LaunchEntry } from '../../../launch.js';
import { node } from '../dom.js';
import type { RankingPlace } from './context.js';
import { openRankingWindow, type RankingWindow } from './window.js';

export type { RankingWindow } from './window.js';

export interface RankingHost {
  /** Leaves for the entry a replay plays on. Null where that would cost the player something, such as
   *  their place in a room: the replay then says to leave first. */
  readonly launch: LaunchEntry | null;
}

/** The season's table and matches. */
export function openRanking(host: RankingHost): RankingWindow {
  return open(host, [{ kind: 'table' }]);
}

/** The profile of the account with this id. */
export function openProfile(account: string, host: RankingHost): RankingWindow {
  return open(host, [{ kind: 'profile', account }]);
}

export function openMatch(id: string, host: RankingHost): RankingWindow {
  return open(host, [{ kind: 'match', id }]);
}

/** The match's page as it stands when opened from the season's table, which its way back leads to. */
export function openMatchInRanking(id: string, host: RankingHost): RankingWindow {
  return open(host, [{ kind: 'table' }, { kind: 'match', id }]);
}

/** The way in from a screen of the menu. */
export function rankingButton(host: RankingHost): HTMLButtonElement {
  const button = node('button', 'main-menu__ghost', messages().ranking.title);
  button.type = 'button';
  button.addEventListener('click', () => openRanking(host));
  return button;
}

function open({ launch }: RankingHost, places: readonly RankingPlace[]): RankingWindow {
  const { client, account } = pageApi();
  // Inside the menu the window leaves with it; over a game it stands on the page.
  const parent = document.querySelector<HTMLElement>('body > .main-menu') ?? document.body;
  return openRankingWindow(parent, places, {
    api: new RankedApi(client),
    viewer: viewerOf(account),
    maps: listedMaps(),
    launch,
  });
}

/** Whose account is signed in. A page that never had one asks nothing. */
async function viewerOf(account: PageApi['account']): Promise<string | null> {
  if (account.name === null) return null;
  const asked = await account.signedIn();
  return asked.ok ? (asked.value?.id ?? null) : null;
}

async function listedMaps(): Promise<ReadonlyMap<string, MapSelectItem>> {
  const api = apiBaseUrl();
  const sources = await loadMapSources().catch(() => []);
  return new Map(sources.map((source) => [source.entry.id, mapSourceItem(source, api)]));
}
