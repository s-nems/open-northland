// @vitest-environment jsdom
import { messages } from '@open-northland/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ladder,
  MATCH,
  matchesOf,
  openWindow,
  PROFILE,
  player,
  type Says,
  SEASON,
  standing,
} from './server.js';

afterEach(() => document.body.replaceChildren());

const copy = messages().ranking;
const ranking: Says = (path) => {
  if (path === 'seasons') return { seasons: [SEASON] };
  if (path === 'ladder') return ladder([standing(1, player(3, 'Sigrun')), standing(2, player(1, 'Ogar'))]);
  if (path === 'matches') return matchesOf(MATCH);
  return path.startsWith('players/') ? PROFILE : { match: MATCH };
};

describe('the ranking window', () => {
  it('leads from the table to a player and a match, and back by Escape with the place kept', async () => {
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    const view = openWindow({ kind: 'table' }, ranking);
    const title = (): string => view.root.querySelector('h1')?.textContent ?? '';
    await vi.waitFor(() => expect(view.text('td.is-place')).toHaveLength(2));
    expect(view.text('.main-menu__back')).toEqual([`← ${messages().account.back}`]);
    const row = [...view.root.querySelectorAll<HTMLElement>('.ranking-open')][1];
    row?.focus();
    row?.click();
    await vi.waitFor(() => expect(title()).toContain('Ogar'));
    expect(view.text('.main-menu__back')).toEqual([`← ${copy.title}`]);
    view.root.querySelector<HTMLElement>('.ranking-table--matches .ranking-open')?.click();
    await vi.waitFor(() => expect(title()).toBe('forest'));
    // The menu below never hears the key.
    const below = vi.fn();
    window.addEventListener('keydown', below);
    view.press('Escape');
    expect(title()).toContain('Ogar');
    view.press('Escape');
    expect(title()).toBe(copy.title);
    expect(document.activeElement).toBe(row);
    view.press('Escape');
    window.removeEventListener('keydown', below);
    expect(below).not.toHaveBeenCalled();
    expect(document.querySelector('.ranking-window')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('opens on a match as from the table, which the way back leads to', async () => {
    const view = openWindow([{ kind: 'table' }, { kind: 'match', id: MATCH.id }], ranking);
    const title = (): string => view.root.querySelector('h1')?.textContent ?? '';
    await vi.waitFor(() => expect(title()).toBe('forest'));
    view.button(`← ${copy.title}`).click();
    expect(title()).toBe(copy.title);
  });

  it('gives an Escape to the search text before it leads anywhere', async () => {
    const view = openWindow({ kind: 'table' }, ranking);
    const search = view.root.querySelector<HTMLInputElement>('input[type="search"]');
    if (search === null) throw new Error('no search');
    search.value = 'Si';
    view.press('Escape', search);
    expect(search.value).toBe('');
    expect(document.querySelector('.ranking-window')).not.toBeNull();
  });

  it('steps from row to row by the arrow keys', async () => {
    const view = openWindow({ kind: 'table' }, ranking);
    await vi.waitFor(() => expect(view.text('td.is-place')).toHaveLength(2));
    const [first, second] = view.root.querySelectorAll<HTMLElement>('.ranking-open');
    first?.focus();
    view.press('ArrowDown');
    expect(document.activeElement).toBe(second);
    view.press('ArrowDown');
    expect(document.activeElement).toBe(second);
    view.press('ArrowUp');
    expect(document.activeElement).toBe(first);
  });
});
