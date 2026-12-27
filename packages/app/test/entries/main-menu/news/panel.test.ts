// @vitest-environment jsdom

import { afterEach, expect, it, vi } from 'vitest';
import type { MenuNews } from '../../../../src/entries/main-menu/news/model.js';
import { mountNewsPanel } from '../../../../src/entries/main-menu/news/panel.js';

const START = '2026-11-25T19:00:00+01:00';
const BEFORE = Date.parse('2026-11-25T12:00:00Z');
const NEWS: MenuNews = {
  news: {
    schema: 1,
    entries: [
      { title: { eng: 'Notes', pol: 'Notatki' }, text: { eng: 'More', pol: 'Szczegóły' } },
      {
        title: { eng: 'Showmatch', pol: 'Pokaz' },
        link: { url: 'https://stream.test/' },
        startsAt: START,
      },
    ],
  },
  feed: {
    schema: 1,
    download: { en: 'https://site.test/download/' },
    releases: [{ version: '0.7.0', date: '2026-11-14', url: { en: 'https://site.test/releases/0.7.0/' } }],
  },
};

const scope = new AbortController();
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

const lines = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.main-menu__news-line')];

it('names the version alone until the news come, then lists them with links that leave the game', async () => {
  vi.useFakeTimers();
  let now = BEFORE;
  mountNewsPanel(document.body, Promise.resolve(NEWS), scope.signal, () => now);
  expect(lines().map((line) => line.textContent)).toEqual(['Wersja dev']);

  await vi.advanceTimersByTimeAsync(0);
  const [showmatch, notes, version] = lines();
  expect(showmatch?.textContent).toMatch(/ · Pokaz$/);
  expect([notes?.textContent, notes?.title, notes?.tagName]).toEqual(['Notatki', 'Szczegóły', 'SPAN']);
  expect(version?.textContent).toBe('Wersja dev · Lista zmian');
  const links = [...document.querySelectorAll('a')];
  expect(links.map((link) => link.href)).toEqual([
    'https://stream.test/',
    'https://site.test/releases/0.7.0/',
  ]);
  for (const link of links) expect([link.target, link.rel]).toEqual(['_blank', 'noopener noreferrer']);

  now = Date.parse(START);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(lines()[0]?.textContent).toBe('Trwa teraz · Pokaz');
  scope.abort();
});
