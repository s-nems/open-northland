import type { Seat } from '@open-northland/data';
import type { PlanCard } from '@open-northland/editor/rules';
import type { ConditionRef } from '@open-northland/map-format';
import type { Rect } from '../../../../../hud/geometry.js';
import {
  type ArrowEnds,
  cardRect,
  columnLeft,
  type FlowGrid,
  type FlowZoom,
  rangeRect,
  type ScrollBox,
  type VisibleRange,
} from '../layout.js';
import type { PlanLink } from './links.js';

/** One zoom level's plan cards in design px: the band's width, one line of a card (its seat, its
 *  standing tasks, a row or the fold), the room above and below a card's lines, and between cards. */
export interface PlanMetrics {
  readonly width: number;
  readonly line: number;
  readonly inset: number;
  readonly gap: number;
}

/** Editor design values of each level. A compact card is one line; an overview bar has a line for its
 *  seat and one per row, so an arrow reaches its row's height on it, and takes the rule bars' width. */
export const PLAN_METRICS: Readonly<Record<FlowZoom, PlanMetrics>> = {
  full: { width: 340, line: 20, inset: 6, gap: 12 },
  compact: { width: 220, line: 22, inset: 0, gap: 4 },
  overview: { width: 36, line: 4, inset: 0, gap: 6 },
};

/** The condition rows a full card lists before it folds the rest behind „+N”, an editor design value. */
export const PLAN_ROWS_SHOWN = 6;

/** Where one seat's plan card stands and what it lists. */
export interface PlanPlace {
  readonly seat: Seat;
  readonly rect: Rect;
  /** The full card lists its standing tasks on a line of their own. */
  readonly standing: boolean;
  /** The rows the card lists, from its first. */
  readonly listed: number;
  /** The card has a fold line: its rows outnumber `PLAN_ROWS_SHOWN`, listed or not. */
  readonly folds: boolean;
  /** Per row, the height its arrows reach: its line's middle, or the fold's for a row it folds. */
  readonly rowY: ReadonlyMap<ConditionRef, number>;
}

/** The plan cards to the right of the last rule column, one under the other. */
export interface PlanBand {
  readonly metrics: PlanMetrics;
  readonly rect: Rect;
  readonly places: readonly PlanPlace[];
  readonly bySeat: ReadonlyMap<Seat, PlanPlace>;
}

/** The band of `cards` beside `grid`, the seats in `unfolded` listing every row; null without a card. */
export function planBand(
  grid: FlowGrid,
  cards: readonly PlanCard[],
  unfolded: ReadonlySet<Seat>,
): PlanBand | null {
  if (cards.length === 0) return null;
  // The overview's bars are as wide as its fitted rule bars.
  const metrics =
    grid.zoom === 'overview'
      ? { ...PLAN_METRICS.overview, width: grid.metrics.cardWidth }
      : PLAN_METRICS[grid.zoom];
  const left = columnLeft(grid, grid.columns.length);
  const top = grid.metrics.pad;
  let y = top;
  const places = cards.map((card) => {
    const place = placeCard(card, grid.zoom, metrics, { x: left, y }, unfolded.has(card.seat));
    y += place.rect.h + metrics.gap;
    return place;
  });
  return {
    metrics,
    rect: { x: left, y: top, w: metrics.width, h: y - metrics.gap - top },
    places,
    bySeat: new Map(places.map((place) => [place.seat, place])),
  };
}

function placeCard(
  card: PlanCard,
  zoom: FlowZoom,
  { width, line, inset }: PlanMetrics,
  at: { readonly x: number; readonly y: number },
  unfolded: boolean,
): PlanPlace {
  const rowY = new Map<ConditionRef, number>();
  const middleOf = (lineAt: number): number => at.y + inset + (lineAt + 1 / 2) * line;
  if (zoom === 'compact') {
    for (const { ref } of card.rows) rowY.set(ref, middleOf(0));
    return {
      seat: card.seat,
      rect: { ...at, w: width, h: line },
      standing: false,
      listed: 0,
      folds: false,
      rowY,
    };
  }
  if (zoom === 'overview') {
    // The bar's first line stands for the seat, each next one for a row.
    for (const [row, { ref }] of card.rows.entries()) rowY.set(ref, middleOf(1 + row));
    const h = (1 + card.rows.length) * line;
    return { seat: card.seat, rect: { ...at, w: width, h }, standing: false, listed: 0, folds: false, rowY };
  }
  const standing = Object.keys(card.standing).length > 0;
  const folds = card.rows.length > PLAN_ROWS_SHOWN;
  const listed = folds && !unfolded ? PLAN_ROWS_SHOWN : card.rows.length;
  const first = 1 + Number(standing);
  for (const [row, { ref }] of card.rows.entries()) rowY.set(ref, middleOf(first + Math.min(row, listed)));
  const lines = first + listed + Number(folds);
  return {
    seat: card.seat,
    rect: { ...at, w: width, h: 2 * inset + lines * line },
    standing,
    listed,
    folds,
    rowY,
  };
}

/** `grid` grown to hold `band` too, as the scrolled canvas does. */
export function withBand(grid: FlowGrid, band: PlanBand | null): FlowGrid {
  if (band === null) return grid;
  const { pad } = grid.metrics;
  return {
    ...grid,
    width: Math.max(grid.width, band.rect.x + band.rect.w + pad),
    height: Math.max(grid.height, band.rect.y + band.rect.h + pad),
  };
}

const meets = (rect: Rect, box: ScrollBox, margin: number): boolean =>
  rect.x <= box.left + box.width + margin &&
  rect.x + rect.w >= box.left - margin &&
  rect.y <= box.top + box.height + margin &&
  rect.y + rect.h >= box.top - margin;

/** The cards of `band` that `box`, `margin` design px wider on every side, shows. */
export const placesIn = (band: PlanBand, box: ScrollBox, margin: number): readonly PlanPlace[] =>
  meets(band.rect, box, margin) ? band.places.filter((place) => meets(place.rect, box, margin)) : [];

/** Where a plan link's arrow leaves its rule's card and reaches its row; null off the grid or band. */
export function planLinkEnds(grid: FlowGrid, band: PlanBand, link: PlanLink): ArrowEnds | null {
  const from = grid.places.get(link.from);
  const y2 = band.bySeat.get(link.seat)?.rowY.get(link.ref);
  if (from === undefined || y2 === undefined) return null;
  const source = cardRect(grid, from);
  return { x1: source.x + source.w, y1: source.y + source.h / 2, x2: band.rect.x, y2 };
}

/** The plan links drawn as lines, filed under every rule column they run across and, last, under the
 *  band, which `planLinksIn` reads. */
export type PlanLinkColumns = readonly (readonly PlanLink[])[];

export function planLinkColumns(grid: FlowGrid, links: readonly PlanLink[]): PlanLinkColumns {
  const columns = Array.from({ length: grid.columns.length + 1 }, (): PlanLink[] => []);
  for (const link of links) {
    const from = grid.places.get(link.from);
    if (link.bundled || from === undefined) continue;
    for (let column = from.column; column < columns.length; column += 1) columns[column]?.push(link);
  }
  return columns;
}

/** The lines among `filed` that cross `range` of `grid` or `box` over the band, with their ends. */
export function planLinksIn(
  grid: FlowGrid,
  band: PlanBand,
  filed: PlanLinkColumns,
  range: VisibleRange,
  box: ScrollBox,
): { readonly link: PlanLink; readonly ends: ArrowEnds }[] {
  const { margin } = grid.metrics;
  const columns: number[] = [];
  for (let column = range.firstColumn; column <= range.lastColumn; column += 1) columns.push(column);
  if (meets(band.rect, box, margin)) columns.push(grid.columns.length);
  const found = new Map<PlanLink, ArrowEnds>();
  const low = box.top - margin;
  const high = box.top + box.height + margin;
  for (const column of columns)
    for (const link of filed[column] ?? []) {
      if (found.has(link)) continue;
      const ends = planLinkEnds(grid, band, link);
      if (ends !== null && Math.max(ends.y1, ends.y2) >= low && Math.min(ends.y1, ends.y2) <= high)
        found.set(link, ends);
    }
  return [...found].map(([link, ends]) => ({ link, ends }));
}

/** The part of the canvas the arrows of `range` and the band's in `now` run over. */
export function arrowArea(grid: FlowGrid, band: PlanBand | null, range: VisibleRange, now: ScrollBox): Rect {
  const parts: Rect[] = [];
  if (range.firstColumn <= range.lastColumn && range.firstRow <= range.lastRow)
    parts.push(rangeRect(grid, range));
  if (band !== null && meets(band.rect, now, grid.metrics.margin)) parts.push(band.rect);
  if (parts.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  const x = Math.min(...parts.map((part) => part.x));
  const y = Math.min(...parts.map((part) => part.y));
  const right = Math.max(...parts.map((part) => part.x + part.w));
  const bottom = Math.max(...parts.map((part) => part.y + part.h));
  return { x, y, w: right - x, h: bottom - y };
}
