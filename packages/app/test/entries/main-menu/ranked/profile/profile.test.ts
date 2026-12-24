// @vitest-environment jsdom
import type { RankedProfileAnswer } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  nearestPoint,
  ratingPoints,
  ratingScale,
} from '../../../../../src/entries/main-menu/ranked/profile/chart-model.js';
import { accountId, OGAR, openWindow, PAST, PROFILE, player } from '../server.js';

afterEach(() => document.body.replaceChildren());

const copy = messages().ranking;
const VIEWER = accountId(2);
const figures = (view: ReturnType<typeof openWindow>) => view.text('.ranking-figure > dd');

describe('a player profile', () => {
  it('shows the season in numbers, the best one of its history, and the record from the reader’s side', async () => {
    const against = { won: 1, lost: 4 };
    const view = openWindow({ kind: 'profile', account: OGAR }, () => ({ ...PROFILE, against }), {
      viewer: VIEWER,
    });
    await vi.waitFor(() => expect(figures(view)).toEqual(['1626', '3', '2-1', '1640', '4-1']));
    expect(view.asked).toEqual([`players/${OGAR}?viewer=${VIEWER}`]);
    expect(view.text('h1 .ranking-player__name')).toEqual(['Ogar']);
    expect(view.text('.ranking-table--own td').slice(1, 5)).toEqual([
      'forest',
      `${copy.results.won}+14`,
      `Astrid${copy.you}`,
      copy.endings.resigned,
    ]);
  });

  it('switches to a past season and back by its row, badges on the places that earned one', async () => {
    const past: RankedProfileAnswer = {
      ...PROFILE,
      season: PAST,
      standing: { place: 2, rating: 1701, won: 20, lost: 9, lastPlayedAt: PAST.startsAt },
    };
    const view = openWindow({ kind: 'profile', account: OGAR }, (_, query) =>
      query.get('season') === '1' ? past : PROFILE,
    );
    await vi.waitFor(() => expect(figures(view)[0]).toBe('1626'));
    expect(view.text('.ranking-seasons td.is-place')).toEqual(['3', '2']);
    expect(view.text('.ranking-seasons .ranking-coin')).toEqual(['2']);
    view.button(PAST.name).click();
    await vi.waitFor(() => expect(figures(view)[0]).toBe('1701'));
    expect(view.text('.ranking-seasons [aria-current]')).toEqual([PAST.name]);
  });

  it('keeps the running season in sight before the first game of it, and has no viewer to compare', async () => {
    const { standing: _, ...rest } = PROFILE;
    const fresh = { ...rest, standing: null, history: [], seasons: PROFILE.seasons.slice(1) };
    const view = openWindow({ kind: 'profile', account: OGAR }, () => fresh);
    await vi.waitFor(() =>
      expect(view.text('.ranking-summary .ranking-notice h2')).toEqual([copy.profile.unrated]),
    );
    expect(view.text('.ranking-seasons .ranking-open')).toEqual(['Second', 'First']);
    expect(view.root.querySelector('.ranking-chart')).toBeNull();
    expect(figures(view)).toEqual([]);
  });

  it('tells a deleted account and an id nobody has', async () => {
    const deleted = openWindow({ kind: 'profile', account: OGAR }, () => ({
      ...PROFILE,
      player: player(1, null),
    }));
    await vi.waitFor(() => expect(deleted.text('h1 .ranking-player')).toEqual([copy.deleted]));
    deleted.close();
    const nobody = openWindow({ kind: 'profile', account: OGAR }, () => 404);
    await vi.waitFor(() => expect(nobody.text('.ranking-notice h2')).toEqual([copy.failures.noPlayer]));
    // Asking again would not help.
    expect(nobody.root.querySelector('.ranking-notice button')).toBeNull();
  });
});

describe('the rating chart', () => {
  it('reads every game by the arrow keys', async () => {
    const view = openWindow({ kind: 'profile', account: OGAR }, () => PROFILE);
    await vi.waitFor(() => expect(view.root.querySelector('.ranking-chart')).not.toBeNull());
    const plot = view.root.querySelector<HTMLElement>('[role="slider"]');
    if (plot === null) throw new Error('no chart');
    const spoken = (): string => plot.getAttribute('aria-valuetext') ?? '';
    expect(spoken()).toMatch(/^1626, \+14, /);
    view.press('ArrowLeft', plot);
    expect(spoken()).toMatch(/^1612, −28, /);
    view.press('Home', plot);
    expect(spoken()).toBe(`1500, ${copy.profile.chartStart}`);
    expect(plot.getAttribute('aria-valuenow')).toBe('0');
  });

  it('starts at 1500 unless the oldest games are missing', () => {
    const history = PROFILE.history;
    expect(ratingPoints(history, 3).map(({ game, rating }) => [game, rating])).toEqual([
      [0, 1500],
      [1, 1640],
      [2, 1612],
      [3, 1626],
    ]);
    expect(ratingPoints(history, 5).map(({ game }) => game)).toEqual([3, 4, 5]);
  });

  it('lays round levels around the points, however little they moved', () => {
    const scale = (...ratings: number[]) => ratingScale(ratings.map((rating) => ({ rating })));
    expect(scale(1500, 1610, 1744)).toEqual({ low: 1500, high: 1800, levels: [1500, 1600, 1700, 1800] });
    expect(scale(1500, 1500)).toEqual({ low: 1500, high: 1510, levels: [1500, 1510] });
    expect([nearestPoint(-1, 5), nearestPoint(0.6, 5), nearestPoint(2, 5)]).toEqual([0, 2, 4]);
  });
});
