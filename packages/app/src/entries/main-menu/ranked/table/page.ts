import type { ApiResult } from '@open-northland/client-shell/api/client';
import type { RankedLadderAnswer, RankedMatch, RankedRegion, RankedSeason } from '@open-northland/data';
import { ACCOUNT_NAME_LENGTH, RANKED_REGIONS } from '@open-northland/data';
import { countText, messages } from '@open-northland/i18n';
import { dropdownControl } from '@open-northland/ui/parts/dropdown';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { node } from '../../dom.js';
import { regionName } from '../../network/server/regions.js';
import type { RankingContext, RankingPage } from '../context.js';
import { matchList } from '../matches/list.js';
import { recentCard } from '../matches/recent.js';
import { card, pageColumns } from '../parts.js';
import { ownCard, seasonCard } from './cards.js';
import { type StandingsFilter, standings } from './standings.js';

type View = 'table' | 'matches';
const VIEWS: readonly View[] = ['table', 'matches'];
const EVERYWHERE = 'all';
/** A pause in typing this long asks the server. */
const SEARCH_PAUSE_MS = 250;

/** The first page: the table of a season or its matches, and beside them the season and the reader's place. */
export function tablePage(context: RankingContext): RankingPage {
  const copy = messages().ranking;
  let seasons: Promise<readonly RankedSeason[]> = Promise.resolve([]);
  /** The ones that began, the newest first. */
  let begun: readonly RankedSeason[] = [];
  let filter: StandingsFilter = { season: null, region: null, text: '' };
  /** The season the cards are about, null until the server named it. */
  let season: RankedSeason | null = null;
  /** Everybody in it, whatever the filter leaves of them. */
  let players = 0;
  let matchTotal: number | null = null;
  /** Where the players of the season seen so far play from. */
  let regions = new Set<RankedRegion>();
  let view: View = 'table';
  let viewer: string | null = null;

  const retry = (): void => {
    seasons = nameSeasons();
    table.show(filter);
  };
  const table = standings({
    context,
    seasons: () => seasons,
    retry,
    onAnswer: (answer) => take(answer),
    clearSearch() {
      search.value = '';
      refilter({ text: '' });
      search.focus();
    },
  });
  const matches = matchList({ context });
  /** The season whose matches were listed last, null for none or after a failure. */
  let listed: number | null = null;
  const listMatches = (): void => {
    listed = season?.id ?? null;
    matches.show({ season: season?.id });
  };

  const refilter = (change: Partial<StandingsFilter>): void => {
    clearTimeout(typing);
    filter = { ...filter, ...change };
    table.show(filter);
  };
  /** Everybody again, in the running season or the one picked. */
  const clearFilters = (next: number | null): void => {
    clearTimeout(typing);
    search.value = '';
    region.setActive(EVERYWHERE);
    filter = { season: next, region: null, text: '' };
  };

  const region = dropdownControl<RankedRegion | typeof EVERYWHERE>({
    label: copy.region,
    className: 'main-menu__dropdown',
    entries: [
      { id: EVERYWHERE, label: copy.wholeWorld },
      ...RANKED_REGIONS.map((id) => ({ id, label: regionName(id) })),
    ],
    active: EVERYWHERE,
    onPick(id) {
      region.setActive(id);
      refilter({ region: id === EVERYWHERE ? null : id });
    },
  });
  const search = quietTextField(node('input'));
  search.type = 'search';
  search.maxLength = ACCOUNT_NAME_LENGTH.maxUnits;
  search.placeholder = copy.search;
  search.setAttribute('aria-label', copy.search);
  let typing: ReturnType<typeof setTimeout> | undefined;
  search.addEventListener('input', () => {
    clearTimeout(typing);
    const text = search.value.trim();
    if (text !== filter.text) typing = setTimeout(() => refilter({ text }), SEARCH_PAUSE_MS);
  });
  const found = node('span', 'ranking-aside');
  found.setAttribute('role', 'status');
  const filters = node('div', 'ranking-filters');
  filters.append(region.root, search, found);
  const showFilters = (): void => {
    filters.hidden = players === 0;
    region.root.hidden = regions.size < 2;
  };
  showFilters();

  const seasonPart = seasonCard((id) => {
    clearFilters(id);
    table.show(filter);
  });
  const own = ownCard({
    showInTable() {
      if (viewer === null) return;
      setView('table');
      clearFilters(filter.season);
      void table.showPlayer(filter, viewer);
    },
    openProfile() {
      if (viewer !== null) context.go({ kind: 'profile', account: viewer, season: season?.id });
    },
  });
  /** The last matches of the season, everybody's and the reader's own; null while they are not known. */
  let latest: readonly RankedMatch[] | null = null;
  let yours: readonly RankedMatch[] | null = null;
  const recent = recentCard(context);
  /** Beside everybody's matches stand the reader's own. */
  const showRecent = (): void => {
    if (view === 'table') recent.show(copy.recent, latest, null);
    else recent.show(copy.yours, yours, viewer);
  };

  const showSeason = (): void => {
    if (season !== null) seasonPart.show(season, begun, { players, matches: matchTotal });
  };
  /** The season whose cards are there or on their way; null once one of them did not come. */
  let carded: number | null = null;
  const loadCards = async (of: number): Promise<void> => {
    carded = of;
    const [played, profile] = await Promise.all([
      context.api.matches({ season: of }),
      context.viewer.then((id) => {
        viewer = id;
        return id === null ? null : context.api.profile(id, { season: of });
      }),
    ]);
    if (carded !== of || context.closed.aborted) return;
    if (!played.ok || profile?.ok === false) carded = null;
    matchTotal = played.ok ? played.value.total : null;
    latest = played.ok ? played.value.matches : null;
    yours = profile?.ok === true ? profile.value.matches.matches : null;
    if (profile === null) own.show(null, false);
    else if (profile.ok) own.show(profile.value.standing, true);
    else own.element.hidden = true;
    showSeason();
    showRecent();
  };
  function take(told: ApiResult<RankedLadderAnswer>): void {
    if (!told.ok) {
      // The cards stay with the season they are about, which is the last one that came.
      page.side.hidden = season === null;
      if (view !== 'matches') return;
      listed = null;
      matches.fail(told.error, retry);
      return;
    }
    const answer = told.value;
    page.side.hidden = answer.season === null;
    if (answer.season === null) return;
    if (answer.season.id !== season?.id) {
      regions = new Set();
      matchTotal = null;
    }
    season = answer.season;
    if (view === 'matches' && listed !== season.id) listMatches();
    const narrowed = filter.region !== null || filter.text !== '';
    found.textContent = narrowed ? countText(copy.players, answer.total) : '';
    if (!narrowed) {
      players = answer.total;
      for (const { region: from } of answer.rows) if (from !== null) regions.add(from);
      showFilters();
    }
    showSeason();
    if (carded !== season.id) void loadCards(season.id);
  }

  const lists = {
    table: card(messages().network.players, 'ranking-list', filters),
    matches: card(copy.matches, 'ranking-list'),
  };
  lists.table.append(table.element);
  lists.matches.append(matches.element);
  const page = pageColumns();
  page.show(Object.values(lists), [seasonPart.element, own.element, recent.element]);

  const tabs = node('div', 'main-menu__seg');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', copy.title);
  const tabButtons = VIEWS.map((id) => {
    const button = node('button', 'main-menu__seg-btn', copy[id]);
    button.type = 'button';
    button.addEventListener('click', () => setView(id));
    return { id, button };
  });
  tabs.append(...tabButtons.map(({ button }) => button));
  function setView(next: View): void {
    const changed = view !== next;
    view = next;
    for (const { id, button } of tabButtons) {
      button.classList.toggle('is-active', id === view);
      button.setAttribute('aria-pressed', String(id === view));
      lists[id].hidden = id !== view;
    }
    showRecent();
    if (changed && view === 'matches') listMatches();
  }
  setView(view);

  async function nameSeasons(): Promise<readonly RankedSeason[]> {
    const answer = await context.api.seasons();
    if (!answer.ok || context.closed.aborted) return [];
    begun = answer.value.seasons.filter(({ state }) => state !== 'upcoming');
    showSeason();
    return answer.value.seasons;
  }
  seasons = nameSeasons();
  table.show(filter);

  return {
    element: page.element,
    heading: node('span', '', copy.title),
    tools: tabs,
    name: () => copy.title,
    scroller: () => (view === 'table' ? table.element : matches.element),
    dispose() {
      clearTimeout(typing);
      table.dispose();
      matches.dispose();
    },
  };
}
