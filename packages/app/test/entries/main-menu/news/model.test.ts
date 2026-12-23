import type { NewsEntry, ReleaseFeed } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  EVENT_DEFAULT_SHOWN_MS,
  MAX_SHOWN_RELEASES,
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
  visibleEntries(entries, nowMs).map(({ entry: shown }) => shown.title.eng);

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
  it('lists the first releases with the language page and leaves out a part that failed', () => {
    const feed = { ...FEED, releases: [release('0.8.0', '2026-11-30'), ...FEED.releases] };
    const model = newsPanelModel({ news: null, feed }, NOW, 'eng', DESKTOP);
    expect(model.releases.map((shown) => shown.version)).toEqual(['0.8.0', '0.7.0', '0.6.0']);
    expect(model.releases).toHaveLength(MAX_SHOWN_RELEASES);
    expect(model.releases[0]?.url).toBe('https://site.test/releases/0.8.0/');
    expect(model.entries).toEqual([]);
  });
});
