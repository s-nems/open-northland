import type { RuleId } from '@open-northland/map-format';
import { cardRect, type FlowGrid, gridPointScroll, type ScrollBox } from './layout.js';
import type { ViewPoint } from './view.js';

/** Scroll offsets in board px. */
export interface ScrollOffsets {
  readonly left: number;
  readonly top: number;
}

/** What holds the author's place across a relayout or a zoom: a card's middle at a point of the
 *  scrolled view, or the grid under a point of it, in board px from the view's top left corner. */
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

/** The scroll offsets of `after`, now seen in a view of `size`, that keep `anchor`, taken on `before`
 *  scrolled to `was`, where it stood on screen: a point of a view that shrank past it keeps its share of
 *  the view. `ratio` is the board px of `after` one board px of `before` stands for on screen, so a zoom
 *  keeps the anchor under the same screen point. A card gone from `after` holds the grid under its
 *  point instead. */
export function anchoredScroll(
  before: FlowGrid,
  after: FlowGrid,
  was: ScrollBox,
  size: { readonly width: number; readonly height: number },
  anchor: BoardAnchor,
  ratio = 1,
): ScrollOffsets {
  const kept = (at: number, wasSize: number, nowSize: number): number =>
    at <= nowSize || wasSize <= 0 ? at : (at * nowSize) / wasSize;
  const at = {
    x: kept(anchor.at.x * ratio, was.width * ratio, size.width),
    y: kept(anchor.at.y * ratio, was.height * ratio, size.height),
  };
  const middle = anchor.kind === 'card' ? middleOf(after, anchor.rule) : null;
  if (middle === null) {
    const point = { x: was.left + anchor.at.x, y: was.top + anchor.at.y };
    return gridPointScroll(before, after, point, at, size);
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
  /** The scrolled part of the grid in board px. */
  readonly box: () => ScrollBox;
  /** The scroll px of one board px: the board's scale. */
  readonly scale: () => number;
  /** The board scrolled: what it shows is built and its heads follow. */
  readonly scrolled: () => void;
}

/** The one way the board scrolls by itself. Whatever lays it out anew, zooms it or resizes its view
 *  keeps the author's place (`keep`); only a reveal, a jump to a find or an edit's spotlight moves it
 *  (`to`). */
export interface BoardPlace {
  /** Run `change`, which may lay the board out anew, zoom it or resize its view, the author's place
   *  kept: the grid under `point`, a point of the view in scroll px, else the first card of `prefer` in
   *  view, else the card or grid at the middle. */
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
    const scale = deps.scale();
    const left = offsets.left * scale;
    const top = offsets.top * scale;
    // Less than a px apart is the same place, whatever the arithmetic left over.
    const same = (now: number, next: number): boolean => Math.round(now) === Math.round(next);
    if (same(scroll.scrollLeft, left) && same(scroll.scrollTop, top)) return;
    scroll.scrollLeft = left;
    scroll.scrollTop = top;
    deps.scrolled();
  }
  return {
    keep(change, how) {
      const before = deps.grid();
      const was = deps.box();
      const wasScale = deps.scale();
      const point =
        how?.point === undefined ? undefined : { x: how.point.x / wasScale, y: how.point.y / wasScale };
      const anchor = before === null ? null : boardAnchor(before, was, how?.prefer ?? [], point);
      change();
      const after = deps.grid();
      if (before === null || after === null || anchor === null) return;
      const now = deps.box();
      const size = { width: now.width, height: now.height };
      to(anchoredScroll(before, after, was, size, anchor, wasScale / deps.scale()));
    },
    to,
  };
}
