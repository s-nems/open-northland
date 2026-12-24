import { bcp47Tag, formatMessage, messages } from '@open-northland/i18n';
import { shape } from '@open-northland/ui/parts/svg';
import { node } from '../../dom.js';
import { formatChange, formatDay, formatPoints } from '../format.js';
import { nearestPoint, type RatingPoint, ratingScale } from './chart-model.js';

const PERCENT = 100;
/** Points a page key moves. */
const PAGE_POINTS = 10;
/** Shares of the width beyond which the readout hangs from its other side. */
const READOUT_TURNS_AT = 0.5;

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
 * The points over a season's games as one line. The pointer finds the nearest game and the arrow keys step
 * from game to game, each telling its points, change and day. Drawn in shares of its box, so it takes
 * whatever size the page gives it.
 */
export function ratingChart(points: readonly RatingPoint[]): HTMLElement {
  const copy = messages().ranking.profile;
  const { low, high, levels } = ratingScale(points);
  const last = points.length - 1;
  const across = (index: number): number => (last === 0 ? 0 : index / last);
  const down = (rating: number): number => (high - rating) / (high - low);

  const chart = node('div', 'ranking-chart');
  const plot = node('div', 'ranking-chart__plot');
  // It reads like a slider: one value among many, moved by the arrow keys and spoken as it moves.
  plot.tabIndex = 0;
  plot.setAttribute('role', 'slider');
  plot.setAttribute('aria-label', copy.chart);
  plot.setAttribute('aria-valuemin', String(points[0]?.game ?? 0));
  plot.setAttribute('aria-valuemax', String(points[last]?.game ?? 0));

  for (const level of levels) {
    const line = node('div', 'ranking-chart__level');
    line.style.top = percent(down(level));
    line.append(node('span', '', formatPoints(level)));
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
  const readout = node('div', 'ranking-chart__readout');
  plot.append(drawing, cursor, dot, readout);

  let at = last;
  const wordsOf = (index: number) => {
    const point = points[index];
    const before = points[index - 1];
    if (point === undefined) return null;
    return {
      point,
      value: formatPoints(point.rating),
      change: before === undefined ? '' : formatChange(before.rating, point.rating),
      game: point.at === null ? copy.chartStart : formatMessage(copy.chartGame, { game: point.game }),
      day: point.at === null ? '' : formatDay(point.at),
    };
  };
  const put = (index: number): void => {
    const words = wordsOf(index);
    if (words === null) return;
    at = index;
    const { point, value, change, game, day } = words;
    cursor.style.left = percent(across(index));
    dot.style.left = percent(across(index));
    dot.style.top = percent(down(point.rating));
    readout.style.left = percent(across(index));
    readout.classList.toggle('is-turned', across(index) > READOUT_TURNS_AT);
    const about = [game, day].filter((text) => text !== '').join(' · ');
    const main = node('strong', '', value);
    if (change !== '') main.append(node('span', 'ranking-chart__change', change));
    readout.replaceChildren(main, node('span', '', about));
    plot.setAttribute('aria-valuenow', String(point.game));
    plot.setAttribute('aria-valuetext', [value, change, about].filter((text) => text !== '').join(', '));
  };
  const read = (index: number): void => {
    put(index);
    chart.classList.add('is-reading');
  };
  /** Back to the last game, whose points the line ends on. */
  const rest = (): void => {
    chart.classList.remove('is-reading');
    put(last);
  };
  plot.addEventListener('pointermove', (event) => {
    const box = plot.getBoundingClientRect();
    if (box.width > 0) read(nearestPoint((event.clientX - box.left) / box.width, points.length));
  });
  plot.addEventListener('pointerleave', () => (document.activeElement === plot ? undefined : rest()));
  plot.addEventListener('keydown', (event) => {
    const target = keyTarget(event.key, at, points.length);
    if (target === null) return;
    event.preventDefault();
    read(target);
  });
  plot.addEventListener('focus', () => {
    if (plot.matches(':focus-visible')) read(at);
  });
  plot.addEventListener('blur', rest);
  put(last);

  const ends = node('div', 'ranking-chart__ends');
  const first = points[0];
  const end = points[last];
  const opening = first?.at ?? null;
  ends.append(
    node('span', '', opening === null ? copy.chartStart : formatDay(opening)),
    node('span', '', end?.at == null ? '' : formatDay(end.at)),
  );
  ends.lang = bcp47Tag();
  chart.append(node('p', 'ranking-chart__caption', copy.chart), plot, ends);
  return chart;
}
