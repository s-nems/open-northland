import type { RuleId } from '@open-northland/map-format';
import { cardRect, type FlowGrid, type ScrollBox, zoomScroll } from './layout.js';
import type { ViewPoint } from './view.js';

export interface ScrollOffsets {
  readonly left: number;
  readonly top: number;
}

/** What holds the author's place across a relayout: a card's middle at a point of the scrolled view,
 *  or the grid under a point of it. */
export type BoardAnchor =
  | { readonly kind: 'card'; readonly rule: RuleId; readonly at: ViewPoint }
  | { readonly kind: 'point'; readonly at: ViewPoint };

const middleOf = (grid: FlowGrid, rule: RuleId): ViewPoint | null => {
  const place = grid.places.get(rule);
  if (place === undefined) return null;
  const rect = cardRect(grid, place);
  return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
};

/** The rule whose card stands nearest grid point (`x`, `y`) in the column nearest it; undefined for an
 *  empty column. */
function nearestRule(grid: FlowGrid, x: number, y: number): RuleId | undefined {
  const { pad, cardWidth, cardHeight, columnGap, rowGap } = grid.metrics;
  const nearest = (at: number, step: number, count: number): number =>
    Math.max(0, Math.min(count - 1, Math.floor(at / step)));
  const column = grid.columns[nearest(x - pad + columnGap / 2, cardWidth + columnGap, grid.columns.length)];
  const rules = column?.rules ?? [];
  return rules[nearest(y - pad + rowGap / 2, cardHeight + rowGap, rules.length)];
}

/** The anchor of `grid` scrolled to `box`: `point` when given, else the first card of `prefer` whose
 *  middle is in view, else the card in view nearest the view's middle, else the grid there. */
export function boardAnchor(
  grid: FlowGrid,
  box: ScrollBox,
  prefer: readonly (RuleId | null)[],
  point?: ViewPoint,
): BoardAnchor {
  if (point !== undefined) return { kind: 'point', at: point };
  const centre = { x: box.width / 2, y: box.height / 2 };
  const nearest = nearestRule(grid, box.left + centre.x, box.top + centre.y);
  for (const rule of [...prefer, nearest]) {
    const middle = rule === null || rule === undefined ? null : middleOf(grid, rule);
    if (rule === null || rule === undefined || middle === null) continue;
    const at = { x: middle.x - box.left, y: middle.y - box.top };
    if (at.x >= 0 && at.y >= 0 && at.x <= box.width && at.y <= box.height) return { kind: 'card', rule, at };
  }
  return { kind: 'point', at: centre };
}

/** The scroll offsets of `after` that keep `anchor`, taken on `before` scrolled to `was`, where it
 *  stood in the view, now `size`: a point of a view that shrank past it keeps its share of the view.
 *  A card gone from `after` holds the grid under its point instead. */
export function anchoredScroll(
  before: FlowGrid,
  after: FlowGrid,
  was: ScrollBox,
  size: { readonly width: number; readonly height: number },
  anchor: BoardAnchor,
): ScrollOffsets {
  const kept = (at: number, wasSize: number, nowSize: number): number =>
    at <= nowSize || wasSize <= 0 ? at : (at * nowSize) / wasSize;
  const at = { x: kept(anchor.at.x, was.width, size.width), y: kept(anchor.at.y, was.height, size.height) };
  const middle = anchor.kind === 'card' ? middleOf(after, anchor.rule) : null;
  if (middle === null) {
    // `zoomScroll` reads the grid under the anchor as it stood, then keeps it under `at` in a view of `size`.
    const shifted = { ...was, left: was.left + anchor.at.x - at.x, top: was.top + anchor.at.y - at.y };
    return zoomScroll(before, after, { ...shifted, ...size }, at);
  }
  const within = (value: number, most: number): number => Math.max(0, Math.min(value, most));
  return {
    left: within(middle.x - at.x, after.width - size.width),
    top: within(middle.y - at.y, after.height - size.height),
  };
}

export interface BoardPlaceDeps {
  readonly scroll: HTMLElement;
  readonly grid: () => FlowGrid | null;
  readonly box: () => ScrollBox;
  /** The board scrolled: what it shows is built and its heads follow. */
  readonly scrolled: () => void;
}

/** The one way the board scrolls by itself. Whatever lays it out anew or resizes its view keeps the
 *  author's place (`keep`); only a reveal, a jump to a find or an edit's spotlight moves it (`to`). */
export interface BoardPlace {
  /** Run `change`, which may lay the board out anew or resize its view, the author's place kept: the
   *  grid under `point`, else the first card of `prefer` in view, else the card or grid at the middle. */
  keep(
    change: () => void,
    how?: { readonly prefer?: readonly (RuleId | null)[]; readonly point?: ViewPoint | undefined },
  ): void;
  /** Scroll to `offsets`, or stay for null. */
  to(offsets: ScrollOffsets | null): void;
}

export function createBoardPlace(deps: BoardPlaceDeps): BoardPlace {
  const { scroll } = deps;
  function to(offsets: ScrollOffsets | null): void {
    if (offsets === null) return;
    // Less than a px apart is the same place, whatever the arithmetic left over.
    const same = (now: number, next: number): boolean => Math.round(now) === Math.round(next);
    if (same(scroll.scrollLeft, offsets.left) && same(scroll.scrollTop, offsets.top)) return;
    scroll.scrollLeft = offsets.left;
    scroll.scrollTop = offsets.top;
    deps.scrolled();
  }
  return {
    keep(change, how) {
      const before = deps.grid();
      const was = deps.box();
      const anchor = before === null ? null : boardAnchor(before, was, how?.prefer ?? [], how?.point);
      change();
      const after = deps.grid();
      if (before === null || after === null || anchor === null) return;
      const now = deps.box();
      to(anchoredScroll(before, after, was, { width: now.width, height: now.height }, anchor));
    },
    to,
  };
}
