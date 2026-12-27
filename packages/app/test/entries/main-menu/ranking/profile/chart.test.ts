// @vitest-environment jsdom
import { formatMessage, messages } from '@open-northland/i18n';
import { describe, expect, it } from 'vitest';
import { ratingChart } from '../../../../../src/entries/main-menu/ranking/profile/chart.js';
import {
  nearestPoint,
  ratingPoints,
  ratingScale,
} from '../../../../../src/entries/main-menu/ranking/profile/chart-model.js';
import { on, PROFILE } from '../server.js';

const copy = messages().ranking.profile;

describe('the rating chart', () => {
  it('reads every game by the arrow keys, and rests on the most points of the season', () => {
    const chart = on(ratingChart(ratingPoints(PROFILE.history, 3)));
    const [plot] = chart.all('[role="slider"]');
    if (plot === undefined) throw new Error('no chart');
    const spoken = (): string => plot.getAttribute('aria-valuetext') ?? '';
    const best = formatMessage(copy.best, { points: 1640 });
    expect(chart.text('header span')).toEqual([best]);
    expect(spoken()).toMatch(/^1626, \+14, /);
    chart.press('ArrowLeft', plot);
    expect(spoken()).toMatch(/^1612, −28, /);
    expect(chart.text('header span')[0]).toMatch(/^1612 −28 · /);
    chart.press('Home', plot);
    expect(spoken()).toBe(`1500, ${copy.chartStart}`);
    expect(plot.getAttribute('aria-valuenow')).toBe('0');
    plot.dispatchEvent(new Event('blur'));
    expect(chart.text('header span')).toEqual([best]);
  });

  it('starts at 1500 unless the oldest games are missing', () => {
    const { history } = PROFILE;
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
