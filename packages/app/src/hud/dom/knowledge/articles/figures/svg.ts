import { bcp47Tag } from '@open-northland/i18n';
import { line, shape } from '@open-northland/ui/parts/svg';
import type { Point } from './geometry.js';

/** The width every drawn figure lays out in; the viewBox scales it to the column or the pane. */
export const FIGURE_WIDTH = 560;

const ARROW_HEAD = 7;
const ARROW_HALF_WIDTH = 4;

export function drawing(height: number, ...children: readonly SVGElement[]): SVGElement {
  return shape(
    'svg',
    { viewBox: `0 0 ${FIGURE_WIDTH} ${height}`, class: 'kn-fig__svg', 'aria-hidden': 'true' },
    ...children,
  );
}

/** A line with a solid head at `to`; the head takes the line's colour through `className`. */
export function arrow(from: Point, to: Point, className: string): SVGElement {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const ux = (to.x - from.x) / length;
  const uy = (to.y - from.y) / length;
  const base = { x: to.x - ux * ARROW_HEAD, y: to.y - uy * ARROW_HEAD };
  const head = [
    `${to.x},${to.y}`,
    `${base.x - uy * ARROW_HALF_WIDTH},${base.y + ux * ARROW_HALF_WIDTH}`,
    `${base.x + uy * ARROW_HALF_WIDTH},${base.y - ux * ARROW_HALF_WIDTH}`,
  ].join(' ');
  return shape(
    'g',
    { class: className },
    line(from, base, 'kn-fig__arrow-shaft'),
    shape('polygon', { points: head, class: 'kn-fig__arrow-head' }),
  );
}

export function number(value: number): string {
  return new Intl.NumberFormat(bcp47Tag()).format(value);
}
