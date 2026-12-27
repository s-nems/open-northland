// @vitest-environment jsdom
import { countText, messages } from '@open-northland/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  accountId,
  ladder,
  MATCH,
  matchesOf,
  OGAR,
  openView,
  PAST,
  PROFILE,
  player,
  type Says,
  SEASON,
  standing,
} from './server.js';

afterEach(() => document.body.replaceChildren());

const copy = messages().ranking;
const TORVALD = accountId(5);
const ROWS = [
  standing(1, player(3, 'Sigrun')),
  // Banned before the account was deleted.
  standing(2, player(4, null, true)),
  standing(3, player(5, 'Torvald', true)),
  standing(4, player(1, 'Ogar')),
];
const EARLIER = { ...MATCH, id: 'm0', map: 'desert' };

const profileOf = (account: string) => ({
  ...PROFILE,
  player: ROWS.find(({ player: { id } }) => id === account)?.player ?? player(9, 'Astrid'),
  matches: matchesOf(MATCH, EARLIER),
});
/** A server with two seasons, whose ladder answers `table`. */
const shows =
  (table: (query: URLSearchParams) => unknown = () => ladder(ROWS)): Says =>
  (path, query) => {
    if (path === 'seasons') return { seasons: [SEASON, PAST] };
    if (path === 'matches') return matchesOf(MATCH, EARLIER);
    if (path === 'ladder') return table(query);
    return path.startsWith('players/')
      ? profileOf(path.replace('players/', ''))
      : { match: path.endsWith(EARLIER.id) ? EARLIER : MATCH };
  };

type View = ReturnType<typeof openView>;
const titles = (view: View): string[] => view.text('.ranking-notice h2');
const names = (view: View): string[] => view.text('td.is-player .ranking-player__name');
const chosen = (view: View): string[] => view.text('tr.is-chosen .ranking-player__name');
const told = (view: View): string[] => view.text('aside h2');
/** Picks a season, whose list stands closed in the page. */
const pick = (view: View, label: string): void =>
  [...view.root.querySelectorAll<HTMLElement>('[role="option"]')]
    .find(({ textContent }) => textContent?.startsWith(label))
    ?.click();
const type = (view: View, text: string): HTMLInputElement => {
  const [search] = view.all<HTMLInputElement>('input[type="search"]');
  if (search === undefined) throw new Error('no search');
  search.value = text;
  search.dispatchEvent(new Event('input'));
  return search;
};

describe('the players of a season', () => {
  it('open around the reader, whose row is selected and told beside the table', async () => {
    const view = openView(shows(), { viewer: OGAR });
    await vi.waitFor(() => expect(told(view)).toEqual([`Ogar${copy.you}`]));
    expect(chosen(view)).toEqual(['Ogar']);
    expect(view.asked).toContain(`ladder?season=${SEASON.id}&around=${OGAR}`);
    expect(view.text('.network-count')).toEqual([
      `${countText(copy.players, ROWS.length)} · ${countText(copy.matchCount, 2)}`,
    ]);
    // Deleted, banned and own accounts are told apart.
    expect(view.text('td.is-player')).toEqual([
      'Sigrun',
      copy.deleted,
      `Torvald${copy.banned}`,
      `Ogar${copy.you}`,
    ]);
    expect(view.text('tbody tr:first-child td')).toMatchObject(['1', 'Sigrun', '1799', '9-1', {}]);
    expect(view.text('[data-medal]')).toEqual(['1', '2', '3']);
  });

  it('begin with the first of the table for a reader who has no place in it', async () => {
    const view = openView(shows(), { viewer: accountId(8) });
    await vi.waitFor(() => expect(told(view)).toEqual(['Sigrun']));
    expect(chosen(view)).toEqual(['Sigrun']);
  });

  it('tell of the one pressed last, whatever answer comes last', async () => {
    let late: (profile: unknown) => void = () => undefined;
    const says = shows();
    const view = openView((path, ...rest) =>
      path === `players/${TORVALD}`
        ? new Promise((resolve) => {
            late = resolve;
          })
        : says(path, ...rest),
    );
    await vi.waitFor(() => expect(told(view)).toEqual(['Sigrun']));
    const rows = view.all('tbody tr');
    rows[2]?.click();
    await vi.waitFor(() => expect(view.asked.join()).toContain(TORVALD));
    rows[3]?.click();
    await vi.waitFor(() => expect(told(view)).toEqual(['Ogar']));
    late(profileOf(TORVALD));
    await new Promise((resolve) => setTimeout(resolve));
    expect([told(view), chosen(view)]).toEqual([['Ogar'], ['Ogar']]);
  });

  it('are searched once the typing pauses, with a way back from no such name', async () => {
    const view = openView(shows((query) => ladder(query.has('q') ? [] : ROWS)));
    await vi.waitFor(() => expect(told(view)).toEqual(['Sigrun']));
    for (const typed of ['N', 'Ni']) type(view, typed);
    const search = type(view, 'Nikt');
    await vi.waitFor(() => expect(titles(view)[0]).toContain('Nikt'));
    expect(view.asked.filter((path) => path.includes('q='))).toHaveLength(1);
    expect(view.text('.network-count')).toEqual([countText(copy.players, 0)]);
    // The player told of stays.
    expect(told(view)).toEqual(['Sigrun']);
    view.button(copy.empty.clear).click();
    await vi.waitFor(() => expect(names(view)).toHaveLength(ROWS.length));
    expect([search.value, chosen(view)]).toEqual(['', ['Sigrun']]);
  });

  it('keep to the last search, whose answer may come first', async () => {
    const held: ((rows: unknown) => void)[] = [];
    const view = openView(
      shows((query) => (query.has('q') ? new Promise((resolve) => held.push(resolve)) : ladder(ROWS))),
    );
    await vi.waitFor(() => expect(names(view)).toHaveLength(ROWS.length));
    type(view, 'Tor');
    await vi.waitFor(() => expect(held).toHaveLength(1));
    type(view, 'Oga');
    await vi.waitFor(() => expect(held).toHaveLength(2));
    held[1]?.(ladder(ROWS.slice(3)));
    await vi.waitFor(() => expect(names(view)).toEqual(['Ogar']));
    held[0]?.(ladder(ROWS.slice(2, 3)));
    await new Promise((resolve) => setTimeout(resolve));
    expect(names(view)).toEqual(['Ogar']);
  });

  it('are walked by the arrow keys', async () => {
    const view = openView(shows());
    await vi.waitFor(() => expect(names(view)).toHaveLength(ROWS.length));
    const [first, second] = view.all('.ranking-open');
    first?.focus();
    view.press('ArrowUp');
    expect(document.activeElement).toBe(first);
    view.press('ArrowDown');
    expect(document.activeElement).toBe(second);
  });
});

describe('the matches of a season', () => {
  it('list the winner first and tell of the latest', async () => {
    const view = openView(shows());
    await vi.waitFor(() => expect(names(view)).toHaveLength(ROWS.length));
    view.button(copy.tabs.matches).click();
    await vi.waitFor(() => expect(told(view)).toEqual(['Forest']));
    expect(view.text('tbody tr:first-child .is-side')).toEqual(['Ogar+14', 'Astrid−16']);
    expect(view.text('tbody tr:first-child .is-ending')).toEqual([copy.endings.resigned]);
    // There is nobody to look for among matches.
    expect(view.all('input')).toEqual([]);
  });

  it('name both players of one nobody has won under neither title, and the map where there is no picture', async () => {
    const running = { ...MATCH, state: 'running', winner: null, ending: null, endedAt: null } as const;
    const view = openView((path, ...asked) =>
      path === 'matches' ? matchesOf(running) : shows()(path, ...asked),
    );
    await vi.waitFor(() => expect(names(view)).toHaveLength(ROWS.length));
    view.button(copy.tabs.matches).click();
    await vi.waitFor(() => expect(view.all('td.is-side')).toHaveLength(1));
    const [both] = view.all<HTMLTableCellElement>('td.is-side');
    expect(both?.colSpan).toBe(2);
    expect(view.text('td.is-side .ranking-player__name')).toEqual(['Astrid', 'Ogar']);
    expect(view.text('td.is-map')).toEqual(['Forest']);
  });

  it('are reached from a profile, and the profiles from a match', async () => {
    const view = openView(shows(), { viewer: OGAR });
    await vi.waitFor(() => expect(view.all('.ranking-lately button')).toHaveLength(2));
    view.all('.ranking-lately button')[1]?.click();
    await vi.waitFor(() => expect(told(view)).toEqual(['Desert']));
    expect(view.all('tr.is-chosen')).toHaveLength(1);
    // The button that was pressed is gone, and the keyboard stays with the ranking.
    expect(document.activeElement).toBe(view.root);
    view.all('.ranking-side')[1]?.click();
    // Who has no row in the table yet is told of all the same.
    await vi.waitFor(() => expect(told(view)).toEqual(['Astrid']));
    expect(chosen(view)).toEqual([]);
    expect(view.asked).toContain(`ladder?season=${SEASON.id}&around=${accountId(2)}`);
  });
});

describe('what is asked for from elsewhere', () => {
  it('is selected once the season is there', async () => {
    const view = openView(shows(), { viewer: OGAR });
    view.view.showPlayer(TORVALD);
    await vi.waitFor(() => expect(told(view)).toEqual([`Torvald${copy.banned}`]));
    expect(chosen(view)).toEqual(['Torvald']);
    view.view.showMatch(EARLIER.id);
    await vi.waitFor(() => expect(told(view)).toEqual(['Desert']));
  });

  it('turns to the season it belongs to', async () => {
    const says = shows((query) => ladder(ROWS, query.get('season') === '1' ? PAST : SEASON));
    const view = openView((path, ...rest) =>
      path === 'matches/old' ? { match: { ...MATCH, id: 'old', season: PAST.id } } : says(path, ...rest),
    );
    const season = (): string[] => view.text('.main-menu__dropdown-btn');
    await vi.waitFor(() => expect(season()).toEqual([SEASON.name]));
    view.view.showMatch('old');
    await vi.waitFor(() => expect(season()).toEqual([PAST.name]));
    view.view.showPlayer(OGAR);
    await vi.waitFor(() => expect(chosen(view)).toEqual(['Ogar']));
    expect(season()).toEqual([SEASON.name]);
  });
});

describe('another season', () => {
  it('is picked where there are several, for both lists', async () => {
    const view = openView(
      shows((query) => (query.get('season') === '1' ? ladder(ROWS.slice(0, 2), PAST) : ladder(ROWS))),
    );
    await vi.waitFor(() => expect(names(view)).toHaveLength(ROWS.length));
    pick(view, PAST.name);
    await vi.waitFor(() => expect(names(view)).toHaveLength(2));
    expect(view.asked).toEqual(expect.arrayContaining([`matches?season=${PAST.id}&offset=0`]));
    await vi.waitFor(() => expect(view.asked).toContain(`players/${accountId(3)}?season=${PAST.id}`));
  });

  it('is only named where there is one', async () => {
    const says = shows();
    const view = openView((path, ...rest) =>
      path === 'seasons' ? { seasons: [SEASON] } : says(path, ...rest),
    );
    await vi.waitFor(() => expect(view.text('.ranking-season')).toEqual([SEASON.name]));
    expect(view.all('.main-menu__dropdown-btn')).toEqual([]);
  });

  it('says so in either list when it does not come, and comes when asked again', async () => {
    let away = false;
    const says = shows((query) => ladder(ROWS, query.get('season') === '1' ? PAST : SEASON));
    const view = openView((...asked) => (away ? null : says(...asked)));
    await vi.waitFor(() => expect(names(view)).toHaveLength(ROWS.length));
    away = true;
    pick(view, PAST.name);
    await vi.waitFor(() => expect(titles(view)).toContain(copy.failures.unreachable));
    view.button(copy.tabs.matches).click();
    await vi.waitFor(() => expect(titles(view)).toContain(copy.failures.unreachable));
    away = false;
    view.button(copy.failures.retry).click();
    await vi.waitFor(() => expect(view.all('td.is-map')).toHaveLength(2));
    view.button(copy.tabs.players).click();
    view.button(copy.failures.retry).click();
    await vi.waitFor(() => expect(names(view)).toHaveLength(ROWS.length));
  });
});

describe('nothing to list', () => {
  it('is a server that does not answer, asked again on demand', async () => {
    let up = false;
    const says = shows();
    const view = openView((...asked) => (up ? says(...asked) : null));
    await vi.waitFor(() => expect(titles(view)).toEqual([copy.failures.unreachable]));
    up = true;
    view.button(copy.failures.retry).click();
    await vi.waitFor(() => expect(names(view)).toHaveLength(ROWS.length));
  });

  it('is no season yet, with the start of the first', async () => {
    const planned = { ...SEASON, state: 'upcoming' as const, startsAt: '2030-05-06T12:00:00.000Z' };
    const view = openView(() => ({ seasons: [planned] }));
    await vi.waitFor(() => expect(titles(view)).toEqual([copy.empty.noSeason]));
    expect(view.text('.ranking-notice p')[0]).toContain(planned.name);
  });

  it('is a season nobody has played in, told by what it begins with and a way into its first match', async () => {
    let play: (() => void) | null = null;
    const view = openView(
      (path) => {
        if (path === 'seasons') return { seasons: [SEASON] };
        return path === 'matches' ? matchesOf() : path === 'ladder' ? ladder([]) : null;
      },
      { play: () => play },
    );
    await vi.waitFor(() => expect(titles(view)).toEqual([copy.empty.season]));
    expect(told(view)).toEqual([SEASON.name]);
    expect(view.text('aside dt')).toEqual([copy.facts.from, copy.facts.start]);
    expect(view.all('input')).toEqual([]);
    const way = () => view.all('.ranking-notice button');
    expect(way()).toEqual([]);
    // The lobby got its connection meanwhile.
    const lead = vi.fn();
    play = lead;
    view.view.refresh();
    way()[0]?.click();
    expect(lead).toHaveBeenCalledOnce();
  });
});
