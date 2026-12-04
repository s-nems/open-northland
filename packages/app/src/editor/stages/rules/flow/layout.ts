import {
  ARC_LANES,
  type CurveLimits,
  type FlowLink,
  type FlowRoutes,
  type RuleFlow,
} from '@open-northland/editor/rules';
import type { RuleId } from '@open-northland/map-format';
import type { Rect } from '../../../../hud/geometry.js';

/** How near the flow is seen: full cards, one-line cards, or bars without text. */
export const FLOW_ZOOMS = ['full', 'compact', 'overview'] as const;
export type FlowZoom = (typeof FLOW_ZOOMS)[number];

/** Whether the board takes editing gestures at `zoom`: full cards and rows do, the overview is read only. */
export const editable = (zoom: FlowZoom): boolean => zoom !== 'overview';

/** One zoom level's grid in design px. Every card of a level has one size, so where a card, an arrow
 *  or the scrolled view stands is arithmetic. */
export interface FlowMetrics {
  readonly cardWidth: number;
  readonly cardHeight: number;
  /** The room between two columns, where the arrows run. */
  readonly columnGap: number;
  readonly rowGap: number;
  /** The room round the grid. */
  readonly pad: number;
  /** Past the scrolled view, what cards and arrows are built for, so a slow scroll finds them ready. */
  readonly margin: number;
  /** The back marks on a card's edge: their height, their step, their inset from the card's top and
   *  bottom, and the room they leave either side of the arrow port in the edge's middle. */
  readonly mark: {
    readonly height: number;
    readonly step: number;
    readonly inset: number;
    readonly clear: number;
  };
  /** How far apart two cards may stand for their link to draw as a curve (`flowRoutes`). */
  readonly curve: CurveLimits;
  /** The arcs in the gutter right of a column: the inner lane's distance from the cards' edge, the step
   *  to each next lane, how far a card's ports for leaving arcs stand in from its top and bottom, and
   *  how much further in the ports for arriving ones stand, so a head never meets a tail. */
  readonly arc: {
    readonly first: number;
    readonly step: number;
    readonly inset: number;
    readonly split: number;
  };
}

/** No room on a card's edge: its back marks fold into one in its line. */
const INLINE_MARKS = { height: 0, step: 0, inset: 0, clear: 0 } as const;

/** Every link an overview holds draws as a curve or an arc: it has no stubs. */
const ALL_CURVES: CurveLimits = { columns: Number.POSITIVE_INFINITY, rows: Number.POSITIVE_INFINITY };

/** Editor design values of each level. A full card's pad holds the stubs on its left edge clear of the
 *  window's frame; a level curves a link only between neighbouring columns, so no curve runs under the
 *  cards of a column between, and over about the rows its window shows, so a curve's two ends show
 *  together. The overview's numbers are its largest bars, which `overviewMetrics` fits to the window. */
export const FLOW_METRICS: Readonly<Record<FlowZoom, FlowMetrics>> = {
  full: {
    cardWidth: 240,
    cardHeight: 78,
    columnGap: 76,
    rowGap: 12,
    pad: 32,
    margin: 320,
    mark: { height: 14, step: 15, inset: 4, clear: 4 },
    curve: { columns: 1, rows: 8 },
    arc: { first: 20, step: 7, inset: 10, split: 7 },
  },
  compact: {
    cardWidth: 200,
    cardHeight: 22,
    columnGap: 56,
    rowGap: 4,
    pad: 16,
    margin: 160,
    mark: INLINE_MARKS,
    curve: { columns: 1, rows: 24 },
    arc: { first: 6, step: 6, inset: 4, split: 3 },
  },
  overview: {
    cardWidth: 108,
    cardHeight: 13,
    columnGap: 72,
    rowGap: 3,
    pad: 8,
    margin: 16,
    mark: INLINE_MARKS,
    curve: ALL_CURVES,
    arc: { first: 4, step: 4, inset: 0, split: 0 },
  },
};

/** Editor design values of the fitted overview: the least room a column and a row take, in design px,
 *  below which it scrolls that way instead; the share of a column its bars take; the share of a row
 *  left as the gap under its bar. */
const OVERVIEW_LEAST = { column: 12, row: 3 } as const;
const OVERVIEW_BAR_SHARE = 0.6;
const OVERVIEW_ROW_GAP_SHARE = 0.2;

/** The overview's metrics for `columns` columns of at most `rows` rows in a view of `width` by `height`
 *  design px: as large as fits each way, between `OVERVIEW_LEAST` and the bars of `FLOW_METRICS`. */
export function overviewMetrics(columns: number, rows: number, width: number, height: number): FlowMetrics {
  const most = FLOW_METRICS.overview;
  const { pad } = most;
  const fit = (room: number, count: number, least: number, largest: number): number =>
    Math.max(least, Math.min(largest, Math.floor(room / Math.max(1, count))));
  // A grid of n columns is n steps less one gap wide.
  const across = fit(
    width - 2 * pad,
    columns - (1 - OVERVIEW_BAR_SHARE),
    OVERVIEW_LEAST.column,
    most.cardWidth + most.columnGap,
  );
  const down = fit(height - 2 * pad, rows, OVERVIEW_LEAST.row, most.cardHeight + most.rowGap);
  const cardWidth = Math.round(across * OVERVIEW_BAR_SHARE);
  const rowGap = Math.max(1, Math.round(down * OVERVIEW_ROW_GAP_SHARE));
  const columnGap = across - cardWidth;
  // The lanes of a column's arcs and the room past the outermost share its gap.
  const lane = Math.max(1, Math.floor(columnGap / (ARC_LANES + 1)));
  return {
    ...most,
    cardWidth,
    cardHeight: down - rowGap,
    columnGap,
    rowGap,
    arc: { first: lane, step: lane, inset: 0, split: 0 },
  };
}

/** The first step column, a later one, or the rules that never come into play. */
export type FlowColumnKind = 'start' | 'step' | 'never';

export interface FlowColumn {
  readonly kind: FlowColumnKind;
  readonly rules: readonly RuleId[];
}

export interface GridPlace {
  readonly column: number;
  readonly row: number;
}

export interface FlowGrid {
  readonly zoom: FlowZoom;
  readonly metrics: FlowMetrics;
  readonly columns: readonly FlowColumn[];
  readonly places: ReadonlyMap<RuleId, GridPlace>;
  /** The longest column's length. */
  readonly rows: number;
  readonly width: number;
  readonly height: number;
}

const columnStep = (metrics: FlowMetrics): number => metrics.cardWidth + metrics.columnGap;
const rowStep = (metrics: FlowMetrics): number => metrics.cardHeight + metrics.rowGap;

/** Whether two levels' grids lay their cards out alike. */
export const sameMetrics = (a: FlowMetrics, b: FlowMetrics): boolean =>
  a.cardWidth === b.cardWidth &&
  a.cardHeight === b.cardHeight &&
  a.columnGap === b.columnGap &&
  a.rowGap === b.rowGap;

/** The columns `flowGrid` lays out for `flow` and the longest one's length. */
export const flowSize = (flow: RuleFlow): { readonly columns: number; readonly rows: number } => ({
  columns: flow.steps.length + Number(flow.never.length > 0),
  rows: Math.max(0, flow.never.length, ...flow.steps.map((column) => column.length)),
});

/** The step columns of `flow` at `zoom`, then its never-switched-on column while it holds a rule.
 *  `startKept`: its first step column is the script's first, as a part of a flow may not be;
 *  `metrics`: the level's own, or the overview's fitted to its view. */
export function flowGrid(
  flow: RuleFlow,
  zoom: FlowZoom,
  startKept = true,
  metrics: FlowMetrics = FLOW_METRICS[zoom],
): FlowGrid {
  const columns: FlowColumn[] = flow.steps.map((rules, at) => ({
    kind: at === 0 && startKept ? 'start' : 'step',
    rules,
  }));
  if (flow.never.length > 0) columns.push({ kind: 'never', rules: flow.never });
  const places = new Map<RuleId, GridPlace>();
  let rows = 0;
  columns.forEach((column, at) => {
    for (const [row, rule] of column.rules.entries()) places.set(rule, { column: at, row });
    rows = Math.max(rows, column.rules.length);
  });
  return {
    zoom,
    metrics,
    columns,
    places,
    rows,
    width: 2 * metrics.pad + columns.length * columnStep(metrics) - metrics.columnGap,
    height: 2 * metrics.pad + rows * rowStep(metrics) - metrics.rowGap,
  };
}

export const columnLeft = ({ metrics }: FlowGrid, column: number): number =>
  metrics.pad + column * columnStep(metrics);
const rowTop = ({ metrics }: FlowGrid, row: number): number => metrics.pad + row * rowStep(metrics);

export function cardRect(grid: FlowGrid, { column, row }: GridPlace): Rect {
  const { cardWidth, cardHeight } = grid.metrics;
  return { x: columnLeft(grid, column), y: rowTop(grid, row), w: cardWidth, h: cardHeight };
}

/** The card at grid point (`x`, `y`): a card's width and its row with the gap under it, so a pointer
 *  finds the thin bars of the overview; null between columns and below a column's end. */
export function placeAt(grid: FlowGrid, x: number, y: number): GridPlace | null {
  const { metrics } = grid;
  const column = Math.floor((x - metrics.pad) / columnStep(metrics));
  const row = Math.floor((y - metrics.pad) / rowStep(metrics));
  const holds = grid.columns[column]?.rules.length ?? 0;
  if (column < 0 || row < 0 || row >= holds) return null;
  return x - columnLeft(grid, column) < metrics.cardWidth ? { column, row } : null;
}

/** The scrolled part of the grid: its scroll offsets and its size, in design px. */
export interface ScrollBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** The columns and rows a scroll box shows, both ends inclusive; empty where `last < first`. */
export interface VisibleRange {
  readonly firstColumn: number;
  readonly lastColumn: number;
  readonly firstRow: number;
  readonly lastRow: number;
}

/** The columns and rows `box` shows of `grid`, `margin` design px wider on every side. */
export function visibleRange(grid: FlowGrid, box: ScrollBox, margin = grid.metrics.margin): VisibleRange {
  const { pad } = grid.metrics;
  const first = (from: number, step: number): number => Math.max(0, Math.floor((from - pad) / step));
  const last = (to: number, step: number, count: number): number =>
    Math.min(count - 1, Math.floor((to - pad) / step));
  const across = columnStep(grid.metrics);
  const down = rowStep(grid.metrics);
  return {
    firstColumn: first(box.left - margin, across),
    lastColumn: last(box.left + box.width + margin, across, grid.columns.length),
    firstRow: first(box.top - margin, down),
    lastRow: last(box.top + box.height + margin, down, grid.rows),
  };
}

export const sameRange = (a: VisibleRange, b: VisibleRange): boolean =>
  a.firstColumn === b.firstColumn &&
  a.lastColumn === b.lastColumn &&
  a.firstRow === b.firstRow &&
  a.lastRow === b.lastRow;

export const sameBox = (a: ScrollBox | null, b: ScrollBox): boolean =>
  a !== null && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;

/** The rules whose cards stand in `range`. */
export function rulesIn(grid: FlowGrid, range: VisibleRange): RuleId[] {
  const rules: RuleId[] = [];
  for (let column = range.firstColumn; column <= range.lastColumn; column += 1) {
    const holds = grid.columns[column]?.rules ?? [];
    const end = Math.min(range.lastRow, holds.length - 1);
    for (let row = range.firstRow; row <= end; row += 1) {
      const rule = holds[row];
      if (rule !== undefined) rules.push(rule);
    }
  }
  return rules;
}

/** The part of the grid `range` covers, the gaps on both sides included, where its arrows run. */
export function rangeRect(grid: FlowGrid, range: VisibleRange): Rect {
  const x = columnLeft(grid, range.firstColumn) - grid.metrics.columnGap;
  const y = rowTop(grid, range.firstRow);
  return {
    x,
    y,
    w: columnLeft(grid, range.lastColumn) + columnStep(grid.metrics) - x,
    h: Math.max(0, rowTop(grid, range.lastRow) + grid.metrics.cardHeight - y),
  };
}

/** Where a forward arrow leaves its source card's right edge and reaches its target's left edge. */
export interface ArrowEnds {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export function arrowEnds(grid: FlowGrid, from: GridPlace, to: GridPlace): ArrowEnds {
  const source = cardRect(grid, from);
  const target = cardRect(grid, to);
  return { x1: source.x + source.w, y1: source.y + source.h / 2, x2: target.x, y2: target.y + target.h / 2 };
}

/** The links drawn as curves or arcs, filed under every column they run across, which `linksIn`
 *  reads. A bundled link draws as its card's count and a stub link as a mark on each of its cards. */
export type LinkColumns = readonly (readonly FlowLink[])[];

export function linkColumns(grid: FlowGrid, links: readonly FlowLink[], routes: FlowRoutes): LinkColumns {
  const columns = grid.columns.map((): FlowLink[] => []);
  for (const link of links) {
    const route = routes.of(link);
    const from = grid.places.get(link.from);
    const to = grid.places.get(link.to);
    if (route === undefined || route.shape === 'stub' || from === undefined || to === undefined) continue;
    for (let column = from.column; column <= to.column; column += 1) columns[column]?.push(link);
  }
  return columns;
}

/** The links among `filed` whose run meets `range`. */
export function linksIn(grid: FlowGrid, filed: LinkColumns, range: VisibleRange): FlowLink[] {
  const found = new Set<FlowLink>();
  const area = rangeRect(grid, range);
  for (let column = range.firstColumn; column <= range.lastColumn; column += 1) {
    for (const link of filed[column] ?? []) {
      if (found.has(link)) continue;
      const from = grid.places.get(link.from);
      const to = grid.places.get(link.to);
      if (from === undefined || to === undefined) continue;
      const ends = arrowEnds(grid, from, to);
      if (Math.max(ends.y1, ends.y2) >= area.y && Math.min(ends.y1, ends.y2) <= area.y + area.h)
        found.add(link);
    }
  }
  return [...found];
}

/** The scroll offsets that centre `rect` in `box`, as far as the grid scrolls back. */
export const centreScroll = (
  rect: Rect,
  box: ScrollBox,
): { readonly left: number; readonly top: number } => ({
  left: Math.max(0, rect.x + rect.w / 2 - box.width / 2),
  top: Math.max(0, rect.y + rect.h / 2 - box.height / 2),
});

/** The scroll offsets that bring `rect` wholly into `box`, centred; null while it is already in. */
export function revealScroll(
  rect: Rect,
  box: ScrollBox,
): { readonly left: number; readonly top: number } | null {
  const inside =
    rect.x >= box.left &&
    rect.y >= box.top &&
    rect.x + rect.w <= box.left + box.width &&
    rect.y + rect.h <= box.top + box.height;
  return inside ? null : centreScroll(rect, box);
}

/** The scroll offsets of `to` that keep under `anchor`, a point of the scrolled view, the same column
 *  and row and the same share of them that it stood over in `from` scrolled to `box`, as far as `to`
 *  scrolls. */
export function zoomScroll(
  from: FlowGrid,
  to: FlowGrid,
  box: ScrollBox,
  anchor: { readonly x: number; readonly y: number },
): { readonly left: number; readonly top: number } {
  const across = (box.left + anchor.x - from.metrics.pad) / columnStep(from.metrics);
  const down = (box.top + anchor.y - from.metrics.pad) / rowStep(from.metrics);
  const within = (at: number, most: number): number => Math.max(0, Math.min(at, most));
  return {
    left: within(to.metrics.pad + across * columnStep(to.metrics) - anchor.x, to.width - box.width),
    top: within(to.metrics.pad + down * rowStep(to.metrics) - anchor.y, to.height - box.height),
  };
}

/** The tops of the stubs a card's edge holds at `metrics`, nearest its middle first, alternately above
 *  and below, never over the arrow port in the edge's middle; the outer ones last, where a card's arcs
 *  leave and enter. */
export function backSlots({ cardHeight, mark }: FlowMetrics): readonly number[] {
  if (mark.height === 0) return [];
  const port = cardHeight / 2;
  const above: number[] = [];
  for (let top = port - mark.clear - mark.height; top >= mark.inset; top -= mark.step) above.push(top);
  const below: number[] = [];
  for (let top = port + mark.clear; top + mark.height <= cardHeight - mark.inset; top += mark.step)
    below.push(top);
  const slots: number[] = [];
  for (let at = 0; at < Math.max(above.length, below.length); at += 1) {
    const up = above[at];
    const down = below[at];
    if (up !== undefined) slots.push(up);
    if (down !== undefined) slots.push(down);
  }
  return slots;
}

/** `marks` on an edge of `slots` places: each in its own while they fit, else all but the last place's
 *  worth, the rest folded into one mark there. */
export function capMarks<Mark>(
  marks: readonly Mark[],
  slots: number,
): { readonly shown: readonly Mark[]; readonly folded: readonly Mark[] } {
  if (marks.length <= slots) return { shown: marks, folded: [] };
  const kept = Math.max(0, slots - 1);
  return { shown: marks.slice(0, kept), folded: marks.slice(kept) };
}
