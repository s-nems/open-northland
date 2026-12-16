import type { Seat } from '@open-northland/data';
import type { PlanCard } from '@open-northland/editor/rules';
import type { ConditionRef } from '@open-northland/map-format';
import type { Rect } from '@open-northland/ui/layout/geometry';
import {
  type ArrowEnds,
  cardRect,
  columnLeft,
  type FlowGrid,
  type FlowLevel,
  rangeRect,
  type ScrollBox,
  type VisibleRange,
} from '../layout.js';
import type { PlanLink } from './links.js';

/** One level's plan cards in design px: the band's width, one line of a card (its seat, its
 *  standing tasks, a row or the fold), the room above and below a card's lines, and between cards. */
export interface PlanMetrics {
  readonly width: number;
  readonly line: number;
  readonly inset: number;
  readonly gap: number;
}

/** Editor design values of each level. A compact card is one line; an overview bar has a line for its
 *  seat and one per row, so an arrow reaches its row's height on it, and takes the rule bars' width. */
export const PLAN_METRICS: Readonly<Record<FlowLevel, PlanMetrics>> = {
  full: { width: 340, line: 20, inset: 6, gap: 12 },
  compact: { width: 220, line: 22, inset: 0, gap: 4 },
  overview: { width: 36, line: 4, inset: 0, gap: 6 },
};

/** The condition rows a full card lists before it folds the rest behind „+N”, an editor design value. */
export const PLAN_ROWS_SHOWN = 6;

/** The most lines a full card gives the tasks under one heading, its standing tasks or a row, an editor
 *  design value: past it the last of them is „+N”, which reaches the tasks it hides. */
export const PLAN_TASK_LINES = 4;

/** Of `count` tasks under one heading, those listed on lines of their own; the rest share „+N”. */
export const tasksListed = (count: number): number => (count > PLAN_TASK_LINES ? PLAN_TASK_LINES - 1 : count);

/** Where one seat's plan card stands and what it lists. */
export interface PlanPlace {
  readonly seat: Seat;
  readonly rect: Rect;
  /** The full card lists its standing tasks under a heading of their own. */
  readonly standing: boolean;
  /** The rows the card lists, from its first. */
  readonly listed: number;
  /** The card has a fold line: its rows outnumber `PLAN_ROWS_SHOWN`, listed or not. */
  readonly folds: boolean;
  /** Per row, the height its arrows reach: its line's middle, or the fold's for a row it folds. */
  readonly rowY: ReadonlyMap<ConditionRef, number>;
  /** Per task of the full card, by its place in the plan's list, the middle of its line: its own, the
   *  „+N” it shares or the fold of its row. */
  readonly taskY: ReadonlyMap<number, number>;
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
  // The overview's bars are as wide as its rule bars.
  const metrics =
    grid.level === 'overview'
      ? { ...PLAN_METRICS.overview, width: grid.metrics.cardWidth }
      : PLAN_METRICS[grid.level];
  const left = columnLeft(grid, grid.columns.length);
  const top = grid.metrics.pad;
  let y = top;
  const places = cards.map((card) => {
    const place = placeCard(card, grid.level, metrics, { x: left, y }, unfolded.has(card.seat));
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
  level: FlowLevel,
  { width, line, inset }: PlanMetrics,
  at: { readonly x: number; readonly y: number },
  unfolded: boolean,
): PlanPlace {
  const rowY = new Map<ConditionRef, number>();
  const taskY = new Map<number, number>();
  const middleOf = (lineAt: number): number => at.y + inset + (lineAt + 1 / 2) * line;
  const unlisted = { standing: false, listed: 0, folds: false, rowY, taskY };
  if (level === 'compact') {
    for (const { ref } of card.rows) rowY.set(ref, middleOf(0));
    return { seat: card.seat, rect: { ...at, w: width, h: line }, ...unlisted };
  }
  if (level === 'overview') {
    // The bar's first line stands for the seat, each next one for a row.
    for (const [row, { ref }] of card.rows.entries()) rowY.set(ref, middleOf(1 + row));
    const h = (1 + card.rows.length) * line;
    return { seat: card.seat, rect: { ...at, w: width, h }, ...unlisted };
  }
  const standing = card.standingAt.length > 0;
  const folds = card.rows.length > PLAN_ROWS_SHOWN;
  const listed = folds && !unfolded ? PLAN_ROWS_SHOWN : card.rows.length;
  // The seat's line first.
  let next = 1;
  const listTasks = (tasks: readonly number[]): void => {
    const own = tasksListed(tasks.length);
    for (const [shown, task] of tasks.entries()) taskY.set(task, middleOf(next + Math.min(shown, own)));
    next += Math.min(tasks.length, PLAN_TASK_LINES);
  };
  if (standing) {
    next += 1;
    listTasks(card.standingAt);
  }
  for (const { ref, taskAt } of card.rows.slice(0, listed)) {
    rowY.set(ref, middleOf(next));
    next += 1;
    listTasks(taskAt);
  }
  for (const { ref, taskAt } of card.rows.slice(listed)) {
    rowY.set(ref, middleOf(next));
    for (const task of taskAt) taskY.set(task, middleOf(next));
  }
  const lines = next + Number(folds);
  return {
    seat: card.seat,
    rect: { ...at, w: width, h: 2 * inset + lines * line },
    standing,
    listed,
    folds,
    rowY,
    taskY,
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
