// @vitest-environment jsdom
import { messages } from '@open-northland/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pageSpans } from '../../../../src/entries/main-menu/ranked/paged-rows.js';
import { ladder, OGAR, openWindow, PAST, player, type Says, SEASON, standing } from './server.js';

afterEach(() => document.body.replaceChildren());

const copy = messages().ranking;
const ROWS = [
  standing(1, player(3, 'Sigrun')),
  // Banned before the account was deleted.
  standing(2, player(4, null, true)),
  standing(3, player(5, 'Torvald', true)),
  standing(4, player(1, 'Ogar')),
];
const seasons = { seasons: [SEASON, PAST] };
const shows =
  (table: ReturnType<typeof ladder>): Says =>
  (path) =>
    path === 'seasons' ? seasons : table;

describe('the season table', () => {
  it('opens on the running season and tells deleted, banned and own accounts apart', async () => {
    const view = openWindow({ kind: 'table' }, shows(ladder(ROWS)), { viewer: OGAR });
    await vi.waitFor(() => expect(view.text('tr.is-own .is-place')).toEqual(['4']));
    expect(view.asked).toContain('ladder');
    expect(view.text('td.is-player')).toEqual([
      'Sigrun',
      copy.deleted,
      `Torvald${copy.banned}`,
      `Ogar${copy.you}`,
    ]);
    expect(view.text('tbody tr:first-child td')).toMatchObject(['1', 'Sigrun', '1799', '9-1', {}]);
    // Only a real account's name carries the mark.
    expect(view.root.querySelectorAll('.is-deleted .ranking-mark')).toHaveLength(0);
    expect(view.root.querySelectorAll('td .ranking-mark')).toHaveLength(3);
  });

  it('gives the first three a badge once the season is final', async () => {
    const says: Says = (path, query) =>
      path === 'seasons' ? seasons : ladder(ROWS, query.get('season') === '1' ? PAST : SEASON);
    const view = openWindow({ kind: 'table' }, says);
    await vi.waitFor(() => expect(view.text('td.is-place')).toHaveLength(4));
    expect(view.text('.ranking-coin')).toEqual([]);
    const past = [...view.root.querySelectorAll<HTMLElement>('[role="option"]')].find((option) =>
      option.textContent?.startsWith(PAST.name),
    );
    past?.click();
    await vi.waitFor(() => expect(view.text('.ranking-coin')).toEqual(['1', '2', '3']));
  });

  it('says why it is empty: no season, nobody yet, nobody of the region, no such name', async () => {
    const planned = { ...SEASON, state: 'upcoming' as const, startsAt: '2030-05-06T12:00:00.000Z' };
    const none = openWindow({ kind: 'table' }, (path) =>
      path === 'seasons' ? { seasons: [planned] } : ladder([], null),
    );
    await vi.waitFor(() => expect(none.text('.ranking-notice h2')).toEqual([copy.empty.noSeason]));
    expect(none.text('.ranking-notice p')[0]).toContain(planned.name);
    none.close();

    const nobody = openWindow({ kind: 'table' }, shows(ladder([])));
    await vi.waitFor(() => expect(nobody.text('.ranking-notice h2')).toEqual([copy.empty.nobody]));
    [...nobody.root.querySelectorAll<HTMLElement>('[role="option"]')]
      .find(({ textContent }) => textContent === copy.regions.ap)
      ?.click();
    await vi.waitFor(() => expect(nobody.text('.ranking-notice h2')).toEqual([copy.empty.nobodyHere]));
    expect(nobody.asked.at(-1)).toBe('ladder?region=ap');
    nobody.close();
  });

  it('searches once the typing pauses and finds its way back from no such name', async () => {
    const view = openWindow({ kind: 'table' }, (path, query) =>
      path === 'seasons' ? seasons : ladder(query.has('q') ? [] : ROWS),
    );
    await vi.waitFor(() => expect(view.text('td.is-place')).toHaveLength(4));
    const search = view.root.querySelector<HTMLInputElement>('input[type="search"]');
    if (search === null) throw new Error('no search');
    for (const typed of ['N', 'Ni', 'Nikt']) {
      search.value = typed;
      search.dispatchEvent(new Event('input'));
    }
    await vi.waitFor(() => expect(view.text('.ranking-notice h2')[0]).toContain('Nikt'));
    expect(view.asked.filter((path) => path.includes('q='))).toEqual(['ladder?q=Nikt']);
    view.button(copy.empty.clear).click();
    await vi.waitFor(() => expect(view.text('td.is-place')).toHaveLength(4));
    expect(search.value).toBe('');
  });

  it('asks again on demand when the server did not answer', async () => {
    let up = false;
    const view = openWindow({ kind: 'table' }, (path, query, request) =>
      up ? shows(ladder(ROWS))(path, query, request) : null,
    );
    await vi.waitFor(() => expect(view.text('.ranking-notice h2')).toEqual([copy.failures.unreachable]));
    up = true;
    view.button(copy.failures.retry).click();
    await vi.waitFor(() => expect(view.text('td.is-place')).toHaveLength(4));
    // The list of seasons, which failed too, is there again.
    await vi.waitFor(() => expect(view.text('[role="option"]').join()).toContain(PAST.name));
  });

  it('lays the table around the reader, or says that they have no place in it', async () => {
    let placed = true;
    const view = openWindow(
      { kind: 'table' },
      (path, query) => {
        if (path === 'seasons') return seasons;
        const rows = ROWS.filter(({ player: { id } }) => placed || id !== OGAR);
        return query.has('around')
          ? { ...ladder(rows), total: 90, offset: 60 }
          : { ...ladder(rows), total: 90 };
      },
      { viewer: OGAR },
    );
    await vi.waitFor(() => expect(view.button(copy.showMe).hidden).toBe(false));
    view.button(copy.showMe).click();
    await vi.waitFor(() => expect(view.root.querySelector('tr.is-found.is-own')).not.toBeNull());
    expect(view.asked.at(-1)).toBe(`ladder?around=${OGAR}`);
    placed = false;
    view.button(copy.showMe).click();
    await vi.waitFor(() => expect(view.text('.ranking-page > .ranking-message')).toEqual([copy.notInSeason]));
  });

  it('offers nothing personal to a reader without an account', async () => {
    const view = openWindow({ kind: 'table' }, shows(ladder(ROWS)));
    await vi.waitFor(() => expect(view.text('td.is-place')).toHaveLength(4));
    expect(view.button(copy.showMe).hidden).toBe(true);
    expect(view.root.querySelector('.is-own')).toBeNull();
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
