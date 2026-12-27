import { segControl } from '@open-northland/client-shell/settings/controls';
import { ACCOUNT_NAME_LENGTH, type RankedMatch, type RankedSeason } from '@open-northland/data';
import { countText, messages } from '@open-northland/i18n';
import { quietTextField } from '@open-northland/ui/parts/text-field';
import { node } from '../dom.js';
import { lastAsked, type RankingContext } from './context.js';
import { matchList } from './matches/list.js';
import { matchPanel } from './matches/panel.js';
import { failureNotice, waiting } from './notice.js';
import { profilePanel } from './profile/panel.js';
import { noSeason, seasonFacts, seasonPicker } from './season.js';
import { standings } from './table/standings.js';

type Tab = 'players' | 'matches';
const TABS: readonly Tab[] = ['players', 'matches'];
/** A pause in typing this long asks the server. */
const SEARCH_PAUSE_MS = 250;

export interface RankingView {
  readonly element: HTMLElement;
  /** Selects the player, in the running season. */
  showPlayer(account: string): void;
  /** Selects the match in the list of matches. */
  showMatch(id: string): void;
  /** To be called when a ranked game may have become possible, or impossible. */
  refresh(): void;
  focus(): void;
  dispose(): void;
}

/** Whom or what to select once there is a season to show; the reader and the latest match without one. */
interface Wanted {
  readonly player?: string;
  readonly match?: string;
}

/** The season's players and its matches, each a list with its selected row told beside it. `play` leads to a
 *  ranked game, null where none can be played now. */
export function seasonRanking(
  outside: Omit<RankingContext, 'closed'>,
  play: () => (() => void) | null,
): RankingView {
  const copy = messages().ranking;
  const scope = new AbortController();
  const context: RankingContext = { ...outside, closed: scope.signal };
  const questions = lastAsked(scope.signal);
  /** The seasons that began, the newest first. */
  let begun: readonly RankedSeason[] = [];
  let season: RankedSeason | null = null;
  let viewer: string | null = null;
  let tab: Tab = 'players';
  let wanted: Wanted = {};
  /** The selected player. */
  let account: string | null = null;
  /** What the table is narrowed to. */
  let text = '';
  /** How many there are in the season, none until the server told, and in the narrowed table. */
  let players = 0;
  let matchCount = 0;
  let found = 0;
  /** Whether an untouched season showed the way into a ranked game. */
  let playable = play() !== null;

  const profileBox = node('div', 'menu-panel__scroll');
  const sides = { players: node('aside', 'menu-panel'), matches: node('aside', 'menu-panel') };
  const profile = profilePanel(context, profileBox, (match) => selectMatch(match.id, match));
  const match = matchPanel(context, sides.matches, selectPlayer);
  const tables = {
    players: standings({
      context,
      play,
      pick: tellPlayer,
      clearSearch() {
        search.value = '';
        void narrow('');
        search.focus();
      },
    }),
    matches: matchList({ context, play, pick: (picked) => tellMatch(picked.id, picked) }),
  };
  const lists = { players: node('section', 'menu-panel'), matches: node('section', 'menu-panel') };
  for (const id of TABS) lists[id].append(tables[id].element);
  /** Stands in place of both lists while there is no season to show. */
  const cover = node('section', 'menu-panel');

  const tabs = segControl(
    TABS.map((id) => ({ id, label: copy.tabs[id] })),
    tab,
    turnTo,
    copy.title,
  );
  const picker = seasonPicker((picked) => showSeason(picked));
  const count = node('span', 'network-count');
  count.setAttribute('role', 'status');
  const search = quietTextField(node('input', 'network-input is-end'));
  search.type = 'search';
  search.maxLength = ACCOUNT_NAME_LENGTH.maxUnits;
  search.placeholder = copy.search;
  search.setAttribute('aria-label', copy.search);
  let typing: ReturnType<typeof setTimeout> | undefined;
  search.addEventListener('input', () => {
    clearTimeout(typing);
    const next = search.value.trim();
    if (next !== text) typing = setTimeout(() => void narrow(next), SEARCH_PAUSE_MS);
  });

  const bar = node('div', 'network-bar-line');
  bar.append(tabs.root, ...picker.elements, count, search);
  const column = node('div', 'network-column');
  column.append(bar, cover, lists.players, lists.matches);
  const split = node('div', 'network-split');
  split.append(column, sides.players, sides.matches);
  const element = node('div', 'network-view ranking');
  element.tabIndex = -1;
  element.append(split);

  function paint(): void {
    cover.hidden = season !== null;
    for (const id of TABS) {
      lists[id].hidden = season === null || id !== tab;
      sides[id].hidden = id !== tab;
    }
    search.hidden = tab !== 'players' || players === 0;
    const told =
      tab === 'players' && text !== ''
        ? [countText(copy.players, found)]
        : [
            ...(players > 0 ? [countText(copy.players, players)] : []),
            ...(matchCount > 0 ? [countText(copy.matchCount, matchCount)] : []),
          ];
    count.textContent = told.join(' · ');
  }
  function turnTo(next: Tab): void {
    tab = next;
    tabs.setActive(next);
    paint();
    tables[next].settle();
  }
  /** `alone` without the panel beside it, which then has nothing to tell. */
  function coverWith(notice: HTMLElement, alone: boolean): void {
    cover.replaceChildren(notice);
    element.classList.toggle('is-alone', alone);
  }

  function tellPlayer(id: string): void {
    account = id;
    tables.players.choose(id);
    sides.players.replaceChildren(profileBox);
    void profile.show(id, season?.id);
  }
  /** Lays the season's table around the player it selects: `id`, else the reader, else the first of it. */
  async function listPlayers(of: RankedSeason, id?: string): Promise<void> {
    clearTimeout(typing);
    search.value = '';
    text = '';
    if (id !== undefined) tellPlayer(id);
    const list = { season: of, text, viewer };
    const page = await tables.players.show(list, id ?? viewer, () => void listPlayers(of, id));
    if (page === null) return;
    players = page.total;
    paint();
    const [first] = page.rows;
    if (first === undefined) {
      if (id === undefined) sides.players.replaceChildren(seasonFacts(context, of));
      return;
    }
    const chosen = id ?? (page.rows.find(({ player }) => player.id === viewer) ?? first).player.id;
    if (id === undefined) tellPlayer(chosen);
    tables.players.reveal(chosen);
  }
  /** Lists those with `next` in their names; the selected player stays beside them. */
  async function narrow(next: string): Promise<void> {
    if (season === null) return;
    clearTimeout(typing);
    text = next;
    const around = next === '' ? account : null;
    const page = await tables.players.show({ season, text, viewer }, around, () => void narrow(next));
    if (page === null) return;
    found = page.total;
    paint();
    if (around !== null) tables.players.reveal(around);
  }
  function selectPlayer(id: string): void {
    turnTo('players');
    focus();
    if (season === null) return;
    if (text !== '' || tables.players.rowOf(id) === null) {
      void listPlayers(season, id);
      return;
    }
    tellPlayer(id);
    tables.players.reveal(id);
  }

  function tellMatch(id: string, known?: RankedMatch): void {
    tables.matches.choose(id);
    void match.show(id, known).then((told) => {
      // One named by its id alone may be of another season than the lists.
      if (known !== undefined || told === null || told.season === season?.id) return;
      const of = begun.find((each) => each.id === told.season);
      if (of !== undefined) showSeason(of, { match: id });
    });
  }
  async function listMatches(of: RankedSeason, id?: string): Promise<void> {
    if (id !== undefined) tellMatch(id);
    const page = await tables.matches.show(of, () => void listMatches(of, id));
    if (page === null) return;
    matchCount = page.total;
    paint();
    const [latest] = page.rows;
    if (id !== undefined) tables.matches.reveal(id);
    else if (latest === undefined) sides.matches.replaceChildren(seasonFacts(context, of));
    else tellMatch(latest.id, latest);
  }
  function selectMatch(id: string, known?: RankedMatch): void {
    turnTo('matches');
    focus();
    tellMatch(id, known ?? tables.matches.rowOf(id) ?? undefined);
    tables.matches.reveal(id);
  }

  function showSeason(next: RankedSeason, { player, match }: Wanted = {}): void {
    season = next;
    players = 0;
    matchCount = 0;
    picker.show(next, begun);
    void listPlayers(next, player);
    void listMatches(next, match);
    paint();
  }
  async function start(): Promise<void> {
    const counts = questions.ask();
    coverWith(waiting(), false);
    const [answer, self] = await Promise.all([context.api.seasons(), context.viewer]);
    if (!counts()) return;
    if (!answer.ok) {
      coverWith(
        failureNotice(answer.error, () => void start()),
        true,
      );
      return;
    }
    viewer = self;
    const { seasons } = answer.value;
    begun = seasons.filter(({ state }) => state !== 'upcoming');
    const [running] = begun;
    if (running === undefined) coverWith(noSeason(seasons), true);
    else showSeason(running, wanted);
  }
  const focus = (): void => element.focus({ preventScroll: true });
  paint();
  void start();

  return {
    element,
    showPlayer(id) {
      const [running] = begun;
      if (running === undefined) {
        wanted = { player: id };
        turnTo('players');
      } else if (season?.id === running.id) selectPlayer(id);
      else {
        turnTo('players');
        showSeason(running, { player: id });
      }
    },
    showMatch(id) {
      if (season === null) {
        wanted = { match: id };
        turnTo('matches');
      } else selectMatch(id);
    },
    refresh() {
      if ((play() !== null) === playable) return;
      playable = !playable;
      for (const id of TABS) tables[id].repaintEmpty();
    },
    focus,
    dispose() {
      clearTimeout(typing);
      scope.abort();
    },
  };
}
