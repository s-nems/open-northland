import { formatMessage, messages } from '@open-northland/i18n';
import { shape } from '@open-northland/ui/parts/svg';
import { node } from '../../dom.js';
import { formatChange, formatDate, formatDay, formatPoints } from '../format.js';
import { nearestPoint, type RatingPoint, ratingScale } from './chart-model.js';

const PERCENT = 100;
/** Points a page key moves. */
const PAGE_POINTS = 10;

const percent = (share: number): string => `${(share * PERCENT).toFixed(2)}%`;

/** The step a key takes along `count` points from `at`; null for a key the chart has no use for. */
function keyTarget(key: string, at: number, count: number): number | null {
  const target: Readonly<Record<string, number>> = {
    ArrowLeft: at - 1,
    ArrowDown: at - 1,
    ArrowRight: at + 1,
    ArrowUp: at + 1,
    PageDown: at - PAGE_POINTS,
    PageUp: at + PAGE_POINTS,
    Home: 0,
    End: count - 1,
  };
  const wanted = target[key];
  return wanted === undefined ? null : Math.min(count - 1, Math.max(0, wanted));
}

/**
 * The points over a season's games as one line, under the most they came to. The pointer finds the nearest
 * game and the arrow keys step from game to game, each telling its points, change and day in place of that.
 * Drawn in shares of its box, so it takes whatever size the panel gives it.
 */
export function ratingChart(points: readonly RatingPoint[]): HTMLElement {
  const copy = messages().ranking.profile;
  const { low, high, levels } = ratingScale(points);
  const last = points.length - 1;
  const across = (index: number): number => (last === 0 ? 0 : index / last);
  const down = (rating: number): number => (high - rating) / (high - low);

  const chart = node('section', 'ranking-chart');
  const head = node('header', 'ranking-part');
  const readout = node('span', 'network-muted network-small');
  head.append(node('h3', 'network-caption', copy.points), readout);
  const best = formatPoints(Math.max(...points.map(({ rating }) => rating)));
  const plot = node('div', 'ranking-chart__plot');
  // It reads like a slider: one value among many, moved by the arrow keys and spoken as it moves.
  plot.tabIndex = 0;
  plot.setAttribute('role', 'slider');
  plot.setAttribute('aria-label', copy.points);
  plot.setAttribute('aria-valuemin', String(points[0]?.game ?? 0));
  plot.setAttribute('aria-valuemax', String(points[last]?.game ?? 0));

  for (const level of levels) {
    const line = node('div', 'ranking-chart__level');
    line.style.top = percent(down(level));
    plot.append(line);
  }
  const path = points.map(({ rating }, index) => `${across(index)},${down(rating)}`).join(' L');
  const drawing = shape(
    'svg',
    { viewBox: '0 0 1 1', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
    shape('path', { class: 'ranking-chart__area', d: `M0,1 L${path} L1,1 Z` }),
    shape('path', { class: 'ranking-chart__line', d: `M${path}`, 'vector-effect': 'non-scaling-stroke' }),
  );
  const cursor = node('div', 'ranking-chart__cursor');
  const dot = node('div', 'ranking-chart__dot');
  plot.append(drawing, cursor, dot);

  let at = last;
  const put = (index: number, reading: boolean): void => {
    const point = points[index];
    if (point === undefined) return;
    at = index;
    const before = points[index - 1];
    const value = formatPoints(point.rating);
    const change = before === undefined ? '' : formatChange(before.rating, point.rating);
    cursor.style.left = percent(across(index));
    dot.style.left = percent(across(index));
    dot.style.top = percent(down(point.rating));
    chart.classList.toggle('is-reading', reading);
    if (reading) {
      const when = point.at === null ? copy.chartStart : formatDate(point.at);
      const words = [change === '' ? value : `${value} ${change}`, when];
      readout.textContent = words.join(' · ');
    } else readout.textContent = formatMessage(copy.best, { points: best });
    const about =
      point.at === null
        ? copy.chartStart
        : `${formatMessage(copy.chartGame, { game: point.game })} · ${formatDay(point.at)}`;
    plot.setAttribute('aria-valuenow', String(point.game));
    plot.setAttribute('aria-valuetext', [value, change, about].filter((text) => text !== '').join(', '));
  };
  /** Back to the last game, whose points the line ends on. */
  const rest = (): void => put(last, false);
  plot.addEventListener('pointermove', (event) => {
    const box = plot.getBoundingClientRect();
    if (box.width > 0) put(nearestPoint((event.clientX - box.left) / box.width, points.length), true);
  });
  plot.addEventListener('pointerleave', () => (document.activeElement === plot ? undefined : rest()));
  plot.addEventListener('keydown', (event) => {
    const target = keyTarget(event.key, at, points.length);
    if (target === null) return;
    event.preventDefault();
    put(target, true);
  });
  plot.addEventListener('focus', () => {
    if (plot.matches(':focus-visible')) put(at, true);
  });
  plot.addEventListener('blur', rest);
  rest();
  chart.append(head, plot);
  return chart;
}
