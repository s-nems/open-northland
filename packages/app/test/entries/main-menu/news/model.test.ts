import type { NewsEntry, ReleaseFeed } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  EVENT_DEFAULT_SHOWN_MS,
  newsPanelModel,
  updateNotice,
  visibleEntries,
} from '../../../../src/entries/main-menu/news/model.js';

const NOW = Date.parse('2026-11-25T18:00:00Z');
const DESKTOP = { version: '0.6.0', browser: false };

const entry = (title: string, dates: Pick<NewsEntry, 'startsAt' | 'until'> = {}): NewsEntry => ({
  title: { eng: title, pol: title },
  ...dates,
});
const titles = (entries: readonly NewsEntry[], nowMs = NOW): readonly string[] =>
  visibleEntries(entries, nowMs).map((shown) => shown.title.eng);

const release = (version: string, date: string) => ({
  version,
  date,
  url: { en: `https://site.test/releases/${version}/`, pl: `https://site.test/pl/releases/${version}/` },
});
const FEED: ReleaseFeed = {
  schema: 1,
  download: { en: 'https://site.test/download/', pl: 'https://site.test/pl/download/' },
  releases: [release('0.7.0', '2026-11-14'), release('0.6.0', '2026-11-05'), release('0.5.0', '2026-10-29')],
};

describe('news entry visibility', () => {
  it('shows an event until its end, or for the default window after its start', () => {
    const start = '2026-11-25T17:00:00Z';
    expect(titles([entry('ended', { startsAt: start, until: '2026-11-25T17:30:00Z' })])).toEqual([]);
    expect(titles([entry('running', { startsAt: start, until: '2026-11-25T19:00:00Z' })])).toEqual([
      'running',
    ]);
    const openEnded = [entry('open', { startsAt: start })];
    expect(titles(openEnded)).toEqual(['open']);
    expect(titles(openEnded, Date.parse(start) + EVENT_DEFAULT_SHOWN_MS)).toEqual([]);
  });
});

describe('release versions', () => {
  it('offers the newest version to an older desktop build only', () => {
    expect(updateNotice(FEED, DESKTOP, 'pol')).toEqual({
      version: '0.7.0',
      url: 'https://site.test/pl/download/',
    });
    expect(updateNotice(FEED, { version: '0.6.0', browser: true }, 'pol')).toBeNull();
    expect(updateNotice(FEED, { version: '0.7.0', browser: false }, 'pol')).toBeNull();
    expect(updateNotice(FEED, { version: '0.8.0', browser: false }, 'pol')).toBeNull();
    expect(updateNotice(FEED, { version: 'dev', browser: false }, 'pol')).toBeNull();
    expect(updateNotice({ ...FEED, releases: [] }, DESKTOP, 'pol')).toBeNull();
  });
});

describe('news panel model', () => {
  const changelog = (version: string, feed: ReleaseFeed | null = FEED): string | null =>
    newsPanelModel({ news: null, feed }, NOW, 'pol', { version, browser: true }).changelogUrl;

  it("links the build's own changelog, else the newest one, else none", () => {
    expect(changelog('0.6.0')).toBe('https://site.test/pl/releases/0.6.0/');
    expect(changelog('dev')).toBe('https://site.test/pl/releases/0.7.0/');
    expect(changelog('0.6.0', null)).toBeNull();
  });
});
