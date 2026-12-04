import type { PlanCard, PlanRow, RuleFlow } from '@open-northland/editor/rules';
import type { ConditionRef, RuleId } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { cardRect, columnLeft, flowGrid } from '../../../../../../src/editor/stages/rules/flow/layout.js';
import {
  PLAN_METRICS,
  PLAN_ROWS_SHOWN,
  planBand,
  planLinkColumns,
  planLinkEnds,
  planLinksIn,
  withBand,
} from '../../../../../../src/editor/stages/rules/flow/plans/band.js';
import { planLinks } from '../../../../../../src/editor/stages/rules/flow/plans/links.js';

const FULL = PLAN_METRICS.full;
const ROWS_PAST_FOLD = 4;

/** Two step columns: r1, then r2 and r3. */
const flow: RuleFlow = { steps: [['r1'], ['r2', 'r3']], never: [], links: [], cards: new Map() };

/** The condition of the row at `slot`, which the plan's list holds at the same place. */
const refAt = (slot: number): ConditionRef => `c${slot}`;
const row = (slot: number, raisedBy: readonly RuleId[] = []): PlanRow => ({
  ref: refAt(slot),
  condition: slot,
  tasks: { defend: 1 },
  raisedBy: raisedBy.map((rule) => ({ rule, skipped: false })),
});
const rows = (count: number): PlanRow[] => Array.from({ length: count }, (_, slot) => row(slot));

/** Seat 1 holds standing tasks and more rows than a card lists, the first raised by r3; seat 2 one
 *  row raised by r1 and no standing task. */
const cards: readonly PlanCard[] = [
  {
    seat: 1,
    standing: { defend: 2 },
    rows: [row(0, ['r3']), ...rows(PLAN_ROWS_SHOWN + ROWS_PAST_FOLD).slice(1)],
  },
  { seat: 2, standing: {}, rows: [row(0, ['r1'])] },
];

describe('the plan band', () => {
  it('stands right of the last column, lists its cards one under the other and grows the canvas', () => {
    const grid = flowGrid(flow, 'full');
    const band = planBand(grid, cards, new Set());
    if (band === null) throw new Error('no band');
    const [first, second] = band.places;
    expect(band.rect.x).toBe(columnLeft(grid, 2));
    // The seat, the standing tasks, the rows listed and the fold.
    expect(first?.rect.h).toBe(2 * FULL.inset + (2 + PLAN_ROWS_SHOWN + 1) * FULL.line);
    expect(first?.listed).toBe(PLAN_ROWS_SHOWN);
    expect(second?.rect).toEqual({
      x: band.rect.x,
      y: (first?.rect.y ?? 0) + (first?.rect.h ?? 0) + FULL.gap,
      w: FULL.width,
      h: 2 * FULL.inset + 2 * FULL.line,
    });
    expect(withBand(grid, band).width).toBe(band.rect.x + FULL.width + grid.metrics.pad);
    expect(planBand(grid, [], new Set())).toBeNull();
  });

  it('brings a folded row to the fold until the card is opened', () => {
    const grid = flowGrid(flow, 'full');
    const folded = planBand(grid, cards, new Set())?.places[0];
    const last = PLAN_ROWS_SHOWN + ROWS_PAST_FOLD - 1;
    const middle = (line: number): number => (folded?.rect.y ?? 0) + FULL.inset + (line + 1 / 2) * FULL.line;
    // Under the seat and the standing tasks.
    expect(folded?.rowY.get(refAt(0))).toBe(middle(2));
    expect(folded?.rowY.get(refAt(last))).toBe(middle(2 + PLAN_ROWS_SHOWN));
    const opened = planBand(grid, cards, new Set([1]))?.places[0];
    expect(opened?.listed).toBe(PLAN_ROWS_SHOWN + ROWS_PAST_FOLD);
    expect(opened?.rowY.get(refAt(last))).toBe(middle(2 + last));
  });

  it('keeps a compact card to one line and gives an overview bar a line per row', () => {
    const compact = planBand(flowGrid(flow, 'compact'), cards, new Set())?.places[0];
    expect(compact?.rect.h).toBe(PLAN_METRICS.compact.line);
    expect(new Set(compact?.rowY.values()).size).toBe(1);
    const overview = planBand(flowGrid(flow, 'overview'), cards, new Set())?.places[0];
    expect(overview?.rect.h).toBe((1 + PLAN_ROWS_SHOWN + ROWS_PAST_FOLD) * PLAN_METRICS.overview.line);
  });

  it("runs a row's arrow from its rule's card and finds it from any column it crosses or the band", () => {
    const grid = flowGrid(flow, 'full');
    const band = planBand(grid, cards, new Set());
    if (band === null) throw new Error('no band');
    const links = planLinks(cards);
    const [fromR3] = links.ofRow(1, refAt(0));
    if (fromR3 === undefined) throw new Error('no link');
    const source = cardRect(grid, { column: 1, row: 1 });
    expect(planLinkEnds(grid, band, fromR3)).toEqual({
      x1: source.x + source.w,
      y1: source.y + source.h / 2,
      x2: band.rect.x,
      y2: band.places[0]?.rowY.get(refAt(0)),
    });
    const filed = planLinkColumns(grid, links.all);
    // r1's link crosses both columns into the band; r3's leaves the second.
    expect(filed.map((column) => column.map((link) => link.from))).toEqual([
      ['r1'],
      ['r3', 'r1'],
      ['r3', 'r1'],
    ]);
    // A view of the first column alone, the band far out of it.
    const firstColumn = { firstColumn: 0, lastColumn: 0, firstRow: 0, lastRow: 1 };
    const view = { left: 0, top: 0, width: grid.metrics.cardWidth, height: grid.height };
    expect(planLinksIn(grid, band, filed, firstColumn, view).map(({ link }) => link.from)).toEqual(['r1']);
  });
});
