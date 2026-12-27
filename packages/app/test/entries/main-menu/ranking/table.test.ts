// @vitest-environment jsdom
import { countText, messages } from '@open-northland/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pageSpans } from '../../../../src/entries/main-menu/ranking/paged-rows.js';
import {
  accountId,
  ladder,
  MATCH,
  matchesOf,
  OGAR,
  openWindow,
  PAST,
  PROFILE,
  player,
  type Says,
  SEASON,
  standing,
} from './server.js';

afterEach(() => document.body.replaceChildren());

const copy = messages().ranking;
const ROWS = [
  standing(1, player(3, 'Sigrun'), 'eu'),
  // Banned before the account was deleted.
  standing(2, player(4, null, true)),
  standing(3, player(5, 'Torvald', true)),
  standing(4, player(1, 'Ogar')),
];
/** The server with `table` as its ladder. */
const shows =
  (table: (query: URLSearchParams) => unknown, profile: unknown = PROFILE): Says =>
  (path, query) => {
    if (path === 'seasons') return { seasons: [SEASON, PAST] };
    if (path === 'matches') return matchesOf(MATCH);
    return path === 'ladder' ? table(query) : profile;
  };
const titles = (view: ReturnType<typeof openWindow>) => view.text('.ranking-notice__title');
const pick = (view: ReturnType<typeof openWindow>, label: string): void =>
  [...view.root.querySelectorAll<HTMLElement>('[role="option"]')]
    .find(({ textContent }) => textContent?.startsWith(label))
    ?.click();
const searchField = (view: ReturnType<typeof openWindow>): HTMLInputElement => {
  const search = view.root.querySelector<HTMLInputElement>('input[type="search"]');
  if (search === null) throw new Error('no search');
  return search;
};

describe('the season table', () => {
  it('opens on the running season and tells deleted, banned and own accounts apart', async () => {
    const view = openWindow(
      { kind: 'table' },
      shows(() => ladder(ROWS)),
      { viewer: OGAR },
    );
    await vi.waitFor(() => expect(view.text('tr.is-own .is-place')).toEqual(['4']));
    expect(view.asked).toContain('ladder');
    expect(view.text('td.is-player')).toEqual([
      'Sigrun',
      copy.deleted,
      `Torvald${copy.banned}`,
      `Ogar${copy.you}`,
    ]);
    expect(view.text('tbody tr:first-child td')).toMatchObject(['1', 'Sigrun', '1799', '9-1', {}]);
    expect(view.text('[data-medal]')).toEqual(['1', '2', '3']);
  });

  it('says why it is empty: no season, nobody yet, nobody of the region, no such name', async () => {
    const planned = { ...SEASON, state: 'upcoming' as const, startsAt: '2030-05-06T12:00:00.000Z' };
    const none = openWindow({ kind: 'table' }, (path) =>
      path === 'seasons' ? { seasons: [planned] } : ladder([], null),
    );
    await vi.waitFor(() => expect(titles(none)).toEqual([copy.empty.noSeason]));
    expect(none.text('.ranking-notice p')[1]).toContain(planned.name);
    none.close();

    const nobody = openWindow(
      { kind: 'table' },
      shows(() => ladder([])),
    );
    await vi.waitFor(() => expect(titles(nobody)).toEqual([copy.empty.nobody]));
    // Nobody to look for.
    expect(searchField(nobody).closest('[hidden]')).not.toBeNull();
    nobody.close();

    const rows = [...ROWS, standing(5, player(6, 'Dave'), 'na')];
    const abroad = openWindow(
      { kind: 'table' },
      shows((query) => ladder(query.has('region') ? [] : rows)),
    );
    await vi.waitFor(() => expect(abroad.text('td.is-place')).toHaveLength(5));
    pick(abroad, messages().network.regions.ap);
    await vi.waitFor(() => expect(titles(abroad)).toEqual([copy.empty.nobodyHere]));
    expect(abroad.asked.at(-1)).toBe('ladder?region=ap');
  });

  it('asks for a region only where the players come from several', async () => {
    const region = (view: ReturnType<typeof openWindow>) =>
      view.root.querySelector(`button[aria-label="${messages().network.region}"]`)?.closest('[hidden]') ??
      null;
    const near = openWindow(
      { kind: 'table' },
      shows(() => ladder(ROWS)),
    );
    await vi.waitFor(() => expect(near.text('td.is-place')).toHaveLength(4));
    expect(region(near)).not.toBeNull();
    near.close();
    const far = openWindow(
      { kind: 'table' },
      shows(() => ladder([...ROWS, standing(5, player(6, 'Dave'), 'na')])),
    );
    await vi.waitFor(() => expect(far.text('td.is-place')).toHaveLength(5));
    expect(region(far)).toBeNull();
  });

  it('searches once the typing pauses and finds its way back from no such name', async () => {
    const view = openWindow(
      { kind: 'table' },
      shows((query) => ladder(query.has('q') ? [] : ROWS)),
    );
    await vi.waitFor(() => expect(view.text('td.is-place')).toHaveLength(4));
    const search = searchField(view);
    for (const typed of ['N', 'Ni', 'Nikt']) {
      search.value = typed;
      search.dispatchEvent(new Event('input'));
    }
    await vi.waitFor(() => expect(titles(view)[0]).toContain('Nikt'));
    expect(view.asked.filter((path) => path.includes('q='))).toEqual(['ladder?q=Nikt']);
    view.button(copy.empty.clear).click();
    await vi.waitFor(() => expect(view.text('td.is-place')).toHaveLength(4));
    expect(search.value).toBe('');
  });

  it('asks again on demand when the server did not answer', async () => {
    let up = false;
    const says = shows(() => ladder(ROWS));
    const view = openWindow({ kind: 'table' }, (...asked) => (up ? says(...asked) : null));
    await vi.waitFor(() => expect(titles(view)).toEqual([copy.failures.unreachable]));
    up = true;
    view.button(copy.failures.retry).click();
    await vi.waitFor(() => expect(view.text('td.is-place')).toHaveLength(4));
    // The list of seasons, which failed too, is there again.
    await vi.waitFor(() => expect(view.text('[role="option"]').join()).toContain(PAST.name));
  });
});

describe('the cards beside the table', () => {
  const recent = (view: ReturnType<typeof openWindow>) => view.text('.ranking-recent bdi');

  it('tell of the season, the reader and the last matches, and follow another season', async () => {
    const past = { ...PROFILE, standing: { ...ROWS[0], place: 2, rating: 1701 } };
    const says: Says = (path, query, request) =>
      shows(
        () =>
          ladder(
            query.get('season') === '1' ? ROWS.slice(0, 2) : ROWS,
            query.get('season') === '1' ? PAST : SEASON,
          ),
        query.get('season') === '1' ? past : PROFILE,
      )(path, query, request);
    const view = openWindow({ kind: 'table' }, says, { viewer: OGAR });
    const about = () => view.text('.ranking-season .network-menu__muted')[0];
    await vi.waitFor(() => expect(view.text('.ranking-figures dd')).toEqual(['3', '1626', '2-1']));
    expect(about()).toContain(countText(copy.players, 4));
    expect(about()).toContain(countText(copy.matchCount, 1));
    // The winner first.
    expect(recent(view)).toEqual(['Ogar', 'Astrid']);

    pick(view, PAST.name);
    await vi.waitFor(() => expect(view.text('.ranking-figures dd')[1]).toBe('1701'));
    expect(about()).toContain(countText(copy.players, 2));

    view.button(copy.matches).click();
    // Beside everybody's matches the reader's own, told by the opponent.
    expect(recent(view)).toEqual(['Astrid']);
  });

  const shown = (view: ReturnType<typeof openWindow>): readonly string[] =>
    [...view.root.querySelectorAll<HTMLElement>('.ranking-page .network-menu__side > *')]
      .filter((card) => card.closest('[hidden]') === null)
      .map((card) => card.querySelector('h2')?.textContent ?? '');
  const { title: ownTitle } = messages().networkRanked.own;

  it('come although the player searches while they are on their way', async () => {
    let answer: (profile: unknown) => void = () => undefined;
    const profile = new Promise((resolve) => {
      answer = resolve;
    });
    const view = openWindow(
      { kind: 'table' },
      shows((query) => ladder(query.has('q') ? ROWS.slice(0, 1) : ROWS), profile),
      { viewer: OGAR },
    );
    await vi.waitFor(() => expect(view.text('td.is-place')).toHaveLength(4));
    const search = searchField(view);
    search.value = 'Sig';
    search.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(view.text('td.is-place')).toHaveLength(1));
    answer(PROFILE);
    await vi.waitFor(() => expect(shown(view)).toEqual([copy.season, ownTitle, copy.recent]));
  });

  it('are asked for again after one did not come', async () => {
    let away = true;
    const says = shows((query) => ladder(query.has('q') ? ROWS.slice(0, 1) : ROWS));
    const view = openWindow(
      { kind: 'table' },
      (...asked) => (away && asked[0].startsWith('players') ? null : says(...asked)),
      { viewer: OGAR },
    );
    await vi.waitFor(() => expect(shown(view)).toEqual([copy.season, copy.recent]));
    away = false;
    const search = searchField(view);
    search.value = 'Sig';
    search.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(shown(view)).toEqual([copy.season, ownTitle, copy.recent]));
    const loads = view.asked.filter((path) => path.startsWith('matches')).length;
    search.value = '';
    search.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(view.text('td.is-place')).toHaveLength(4));
    // Once they are there nothing asks for them again.
    expect(view.asked.filter((path) => path.startsWith('matches'))).toHaveLength(loads);
  });

  it('stay with their season while another one does not come, which the matches say as well', async () => {
    let away = false;
    const says = shows((query) => ladder(ROWS, query.get('season') === '1' ? PAST : SEASON));
    const view = openWindow({ kind: 'table' }, (...asked) => (away ? null : says(...asked)), {
      viewer: OGAR,
    });
    await vi.waitFor(() => expect(shown(view)).toHaveLength(3));
    view.button(copy.matches).click();
    await vi.waitFor(() => expect(view.text('td.is-map')).toHaveLength(1));
    away = true;
    pick(view, PAST.name);
    const visible = (): readonly string[] =>
      [...view.root.querySelectorAll<HTMLElement>('.ranking-notice__title')]
        .filter((title) => title.closest('[hidden]') === null)
        .map(({ textContent }) => textContent ?? '');
    await vi.waitFor(() => expect(visible()).toEqual([copy.failures.unreachable]));
    expect(shown(view)).toEqual([copy.season, ownTitle, copy.yours]);
    away = false;
    [...view.root.querySelectorAll('button')]
      .find((each) => each.textContent === copy.failures.retry && each.closest('[hidden]') === null)
      ?.click();
    await vi.waitFor(() => expect(view.asked).toContain('matches?season=1'));
    await vi.waitFor(() => expect(view.text('td.is-map')).toHaveLength(1));
    expect(visible()).toEqual([]);
  });

  it('lead the reader to their row, wherever in the table it is', async () => {
    const view = openWindow(
      { kind: 'table' },
      shows((query) => ({ ...ladder(ROWS), total: 90, offset: query.has('around') ? 60 : 0 })),
      { viewer: OGAR },
    );
    await vi.waitFor(() => view.button(copy.inTable));
    view.button(copy.matches).click();
    view.button(copy.inTable).click();
    await vi.waitFor(() => expect(view.root.querySelector('tr.is-found.is-own')).not.toBeNull());
    expect(view.asked).toContain(`ladder?around=${OGAR}`);
  });

  it('say so to a reader without a match in the season or without an account', async () => {
    const fresh = openWindow(
      { kind: 'table' },
      shows(() => ladder(ROWS), { ...PROFILE, standing: null }),
      {
        viewer: accountId(9),
      },
    );
    await vi.waitFor(() => expect(fresh.text('.network-own').join()).toContain(copy.empty.unrated));
    expect(fresh.button(copy.inTable).hidden).toBe(true);
    fresh.close();

    const stranger = openWindow(
      { kind: 'table' },
      shows(() => ladder(ROWS)),
    );
    const { signedOut } = messages().networkRanked.own;
    await vi.waitFor(() => expect(stranger.text('.network-own').join()).toContain(signedOut));
    expect(() => stranger.button(copy.ownProfile)).toThrow();
    expect(stranger.root.querySelector('.is-own')).toBeNull();
  });
});

describe('a list that comes in pages', () => {
  it('holds every row once, the first answer whole wherever it begins', () => {
    expect(pageSpans(120, 0)).toEqual([
      { from: 0, count: 50 },
      { from: 50, count: 50 },
      { from: 100, count: 20 },
    ]);
    expect(pageSpans(120, 63)).toEqual([
      { from: 0, count: 13 },
      { from: 13, count: 50 },
      { from: 63, count: 50 },
      { from: 113, count: 7 },
    ]);
    expect(pageSpans(0, 0)).toEqual([]);
  });
});
