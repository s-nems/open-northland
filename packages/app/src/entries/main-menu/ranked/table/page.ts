import type { RankedRegion, RankedSeason } from '@open-northland/data';
import { RANKED_REGIONS } from '@open-northland/data';
import { countText, messages } from '@open-northland/i18n';
import { type DropdownChoice, dropdownControl } from '@open-northland/ui/parts/dropdown';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { node } from '../../dom.js';
import type { RankingContext, RankingPage } from '../context.js';
import { formatDay, formatDays } from '../format.js';
import { matchList } from '../matches/list.js';
import { type StandingsFilter, standings } from './standings.js';

type View = 'table' | 'matches';
const VIEWS: readonly View[] = ['table', 'matches'];
const EVERYWHERE = 'all';
/** The dropdown's word for the running season while the server has not named the seasons. */
const RUNNING = 'running';
/** A pause in typing this long asks the server. */
const SEARCH_PAUSE_MS = 250;
/** As long as an account name gets. */
const MAX_SEARCH = 20;

/** A season as the list names it: the running one by its state, a past one by its days. */
export function seasonChoice({ id, name, state, startsAt, endsAt }: RankedSeason): DropdownChoice<string> {
  const states = messages().ranking.seasonStates;
  const detail =
    state === 'running' || state === 'closing'
      ? states[state]
      : endsAt === null
        ? formatDay(startsAt)
        : formatDays(startsAt, endsAt);
  return { id: String(id), label: name, detail };
}

/** The first page: the table of a season, or its matches. */
export function tablePage(context: RankingContext): RankingPage {
  const copy = messages().ranking;
  const element = node('div', 'ranking-page ranking-page--table');
  let seasons: Promise<readonly RankedSeason[]> = Promise.resolve([]);
  /** The last one that began. */
  let newest: RankedSeason | null = null;
  let filter: StandingsFilter = { season: null, region: null, text: '' };
  let view: View = 'table';
  let viewer: string | null = null;

  const count = node('p', 'ranking-count');
  count.setAttribute('role', 'status');
  const message = node('p', 'ranking-message');
  message.setAttribute('role', 'status');
  const say = (text: string): void => {
    message.textContent = text;
    message.hidden = text === '';
  };
  say('');

  const table = standings({
    context,
    seasons: () => seasons,
    retry: () => {
      seasons = nameSeasons();
      show();
    },
    onCount(total) {
      if (view === 'table') count.textContent = total === null ? '' : countText(copy.players, total);
    },
    clearSearch() {
      search.value = '';
      refilter({ text: '' });
      search.focus();
    },
  });
  const matches = matchList({
    context,
    onCount(total) {
      if (view === 'matches') count.textContent = total === null ? '' : countText(copy.matchCount, total);
    },
  });

  const show = (): void => {
    say('');
    count.textContent = '';
    table.element.hidden = view !== 'table';
    matches.element.hidden = view !== 'matches';
    for (const part of [region.root, search, showMe]) part.hidden = view !== 'table';
    if (viewer === null) showMe.hidden = true;
    if (view === 'table') table.show(filter);
    else matches.show({ season: filter.season ?? newest?.id });
  };
  const refilter = (change: Partial<StandingsFilter>): void => {
    clearTimeout(typing);
    filter = { ...filter, ...change };
    show();
  };

  const season = dropdownControl<string>({
    label: copy.season,
    className: 'main-menu__dropdown',
    entries: [{ id: RUNNING, label: copy.season }],
    active: RUNNING,
    onPick(id) {
      season.setActive(id);
      refilter({ season: Number(id) });
    },
  });
  season.setDisabled(true);
  const region = dropdownControl<RankedRegion | typeof EVERYWHERE>({
    label: copy.region,
    className: 'main-menu__dropdown',
    entries: [
      { id: EVERYWHERE, label: copy.wholeWorld },
      ...RANKED_REGIONS.map((id) => ({ id, label: copy.regions[id] })),
    ],
    active: EVERYWHERE,
    onPick(id) {
      region.setActive(id);
      refilter({ region: id === EVERYWHERE ? null : id });
    },
  });
  const search = quietTextField(node('input', 'ranking-search'));
  search.type = 'search';
  search.maxLength = MAX_SEARCH;
  search.placeholder = copy.search;
  search.setAttribute('aria-label', copy.search);
  let typing: ReturnType<typeof setTimeout> | undefined;
  search.addEventListener('input', () => {
    clearTimeout(typing);
    const text = search.value.trim();
    if (text !== filter.text) typing = setTimeout(() => refilter({ text }), SEARCH_PAUSE_MS);
  });
  const showMe = node('button', 'main-menu__ghost', copy.showMe);
  showMe.type = 'button';
  showMe.hidden = true;
  showMe.addEventListener('click', () => {
    if (viewer === null) return;
    clearTimeout(typing);
    search.value = '';
    region.setActive(EVERYWHERE);
    filter = { ...filter, region: null, text: '' };
    say('');
    void table.showPlayer(filter, viewer).then((found) => {
      if (found !== false) return;
      const past = table.season()?.state !== 'running';
      say(past ? copy.notInPastSeason : copy.notInSeason);
    });
  });

  const tabs = node('div', 'main-menu__seg ranking-tabs');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', copy.title);
  const tabButtons = VIEWS.map((id) => {
    const button = node('button', 'main-menu__seg-btn', copy[id]);
    button.type = 'button';
    button.addEventListener('click', () => {
      if (view === id) return;
      view = id;
      markTab();
      show();
    });
    return { id, button };
  });
  const markTab = (): void => {
    for (const { id, button } of tabButtons) {
      button.classList.toggle('is-active', id === view);
      button.setAttribute('aria-pressed', String(id === view));
    }
  };
  markTab();
  tabs.append(...tabButtons.map(({ button }) => button));
  const toolbar = node('div', 'ranking-toolbar');
  toolbar.append(season.root, region.root, search, showMe, count);
  element.append(toolbar, message, table.element, matches.element);

  async function nameSeasons(): Promise<readonly RankedSeason[]> {
    const answer = await context.api.seasons();
    if (!answer.ok || context.closed.aborted) return [];
    const begun = answer.value.seasons.filter(({ state }) => state !== 'upcoming');
    newest = begun[0] ?? null;
    season.root.hidden = newest === null;
    if (newest !== null) {
      season.setEntries(begun.map(seasonChoice));
      season.setActive(String(filter.season ?? newest.id));
      season.setDisabled(false);
    }
    return answer.value.seasons;
  }
  seasons = nameSeasons();
  void context.viewer.then((id) => {
    if (context.closed.aborted) return;
    viewer = id;
    showMe.hidden = id === null || view !== 'table';
  });
  show();

  return {
    element,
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
