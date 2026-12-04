import { type FlowLink, type FlowLinkKind, flowRoutes, type RuleFlow } from '@open-northland/editor/rules';
import type { RuleId } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  arrowEnds,
  backSlots,
  capMarks,
  cardRect,
  FLOW_METRICS,
  flowGrid,
  gridPointScroll,
  linkColumns,
  linksIn,
  placeAt,
  revealScroll,
  rulesIn,
  visibleRange,
} from '../../../../../src/editor/stages/rules/flow/layout.js';

const FULL = FLOW_METRICS.full;
const COLUMN = FULL.cardWidth + FULL.columnGap;
const ROW = FULL.cardHeight + FULL.rowGap;

const ids = (from: number, count: number): RuleId[] =>
  Array.from({ length: count }, (_, at) => `r${from + at}` as const);

function link(from: RuleId, to: RuleId, kind: FlowLinkKind = 'on', marks: Partial<FlowLink> = {}): FlowLink {
  return { from, to, kind, skipped: false, back: false, bundledAtFrom: false, bundledAtTo: false, ...marks };
}

/** A flow of three step columns of 2, 40 and 1 rules and a never column of 40; only steps, never and
 *  links matter to the layout. */
function flowOf(links: readonly FlowLink[] = []): RuleFlow {
  return { steps: [ids(1, 2), ids(3, 40), ids(43, 1)], never: ids(44, 40), links, cards: new Map() };
}

describe('the flow grid', () => {
  it('lays the step columns, then the never column, at one card size per level', () => {
    const grid = flowGrid(flowOf(), 'full');
    expect(grid.columns.map((column) => column.kind)).toEqual(['start', 'step', 'step', 'never']);
    expect(grid.places.get('r44')).toEqual({ column: 3, row: 0 });
    expect(grid.rows).toBe(40);
    expect(grid.width).toBe(2 * FULL.pad + 4 * COLUMN - FULL.columnGap);
    expect(grid.height).toBe(2 * FULL.pad + 40 * ROW - FULL.rowGap);
    expect(cardRect(grid, { column: 2, row: 5 })).toEqual({
      x: FULL.pad + 2 * COLUMN,
      y: FULL.pad + 5 * ROW,
      w: FULL.cardWidth,
      h: FULL.cardHeight,
    });
    // Without a rule that never comes into play there is no never column.
    expect(flowGrid({ ...flowOf(), never: [] }, 'full').columns).toHaveLength(3);
    // A part of a flow whose first column is not the script's names no start.
    expect(flowGrid(flowOf(), 'full', false).columns[0]?.kind).toBe('step');
  });

  it('gives a script without rules its room round the grid alone, never a negative size', () => {
    const empty = flowGrid({ steps: [], never: [], links: [], cards: new Map() }, 'compact');
    const { pad } = FLOW_METRICS.compact;
    expect([empty.width, empty.height]).toEqual([2 * pad, 2 * pad]);
  });

  it('shrinks from full cards to rows, and lays the overview bars where the rows stand', () => {
    const [full, compact, overview] = (['full', 'compact', 'overview'] as const).map((level) =>
      flowGrid(flowOf(), level),
    );
    expect(compact?.height).toBeLessThan(full?.height ?? 0);
    expect(overview?.width).toBe(compact?.width);
    expect(overview?.height).toBe(compact?.height);
  });

  it('builds only the columns and rows a scroll box shows, with its margin', () => {
    const grid = flowGrid(flowOf(), 'full');
    const box = { left: FULL.pad + COLUMN, top: FULL.pad + 10 * ROW, width: COLUMN, height: 3 * ROW };
    const range = visibleRange(grid, box, 0);
    expect(range).toEqual({ firstColumn: 1, lastColumn: 2, firstRow: 10, lastRow: 13 });
    // Column 2 holds one rule, so only column 1 has cards in rows 10 to 13.
    expect(rulesIn(grid, range)).toEqual(['r13', 'r14', 'r15', 'r16']);
    expect(visibleRange(grid, box, ROW)).toMatchObject({ firstColumn: 0, firstRow: 9, lastRow: 14 });
    // Scrolled past the end, the range stays inside the grid.
    expect(
      visibleRange(grid, { left: 99 * COLUMN, top: 99 * ROW, width: COLUMN, height: ROW }, 0),
    ).toMatchObject({ lastColumn: 3, lastRow: 39 });
  });

  it('finds the card under a point, a bar with the gap under it, nothing between columns', () => {
    const grid = flowGrid(flowOf(), 'overview');
    const bar = cardRect(grid, { column: 1, row: 7 });
    expect(placeAt(grid, bar.x + 1, bar.y)).toEqual({ column: 1, row: 7 });
    expect(placeAt(grid, bar.x + 1, bar.y + bar.h)).toEqual({ column: 1, row: 7 });
    expect(placeAt(grid, bar.x + bar.w + 1, bar.y)).toBeNull();
    // Column 2 holds one rule.
    expect(placeAt(grid, cardRect(grid, { column: 2, row: 0 }).x, bar.y)).toBeNull();
  });

  it("draws an arrow from its source's right edge to its target's left edge", () => {
    expect(arrowEnds(flowGrid(flowOf(), 'full'), { column: 0, row: 1 }, { column: 1, row: 0 })).toEqual({
      x1: FULL.pad + FULL.cardWidth,
      y1: FULL.pad + ROW + FULL.cardHeight / 2,
      x2: FULL.pad + COLUMN,
      y2: FULL.pad + FULL.cardHeight / 2,
    });
  });

  it('finds the curves and arcs that cross a range, never a stub, a bundled or a hidden link', () => {
    const across = link('r1', 'r44');
    const low = link('r3', 'r43');
    const lowest = link('r42', 'r83');
    const arc = link('r3', 'r5');
    const links = [
      across,
      low,
      lowest,
      arc,
      link('r2', 'r4', 'on', { bundledAtFrom: true }),
      link('r43', 'r3', 'on', { back: true }),
      link('r1', 'r3', 'off'),
    ];
    const flow = flowOf(links);
    // Rows 0 to 1 of column 2 only: r1 to r44 runs across it, r42 to r83 far below it.
    const range = { firstColumn: 2, lastColumn: 2, firstRow: 0, lastRow: 1 };
    // The overview curves every forward link.
    const overview = flowGrid(flow, 'overview');
    const filed = linkColumns(overview, links, flowRoutes(flow, overview.metrics.curve, false));
    expect(linksIn(overview, filed, range)).toEqual([across, low]);
    expect(linksIn(overview, filed, { ...range, firstRow: 38, lastRow: 39 })).toEqual([lowest]);
    // Cards draw a link past the next column as stubs; r3 to r5 is an arc beside column 1.
    const full = flowGrid(flow, 'full');
    const routes = flowRoutes(flow, full.metrics.curve, false);
    const fullFiled = linkColumns(full, links, routes);
    expect(linksIn(full, fullFiled, range)).toEqual([low]);
    expect(linksIn(full, fullFiled, { ...range, firstColumn: 1, lastColumn: 1 })).toEqual([low, arc]);
  });

  it('scrolls a card into view only when it is not wholly in it', () => {
    const grid = flowGrid(flowOf(), 'full');
    const box = { left: 0, top: 0, width: 600, height: 400 };
    expect(revealScroll(cardRect(grid, { column: 0, row: 0 }), box)).toBeNull();
    const far = cardRect(grid, { column: 3, row: 20 });
    expect(revealScroll(far, box)).toEqual({
      left: far.x + far.w / 2 - box.width / 2,
      top: far.y + far.h / 2 - box.height / 2,
    });
  });

  it('keeps the card under the pointer under it as the level changes', () => {
    const full = flowGrid(flowOf(), 'full');
    const size = { width: 800, height: 500 };
    const point = { x: 550, y: 1020 };
    const at = { x: 250, y: 120 };
    const under = placeAt(full, point.x, point.y);
    expect(under).not.toBeNull();
    // The same grid scrolls back to where the point stood under `at`.
    const back = gridPointScroll(full, full, point, at, size);
    expect([back.left, back.top].map(Math.round)).toEqual([point.x - at.x, point.y - at.y]);
    const compact = flowGrid(flowOf(), 'compact');
    const there = gridPointScroll(full, compact, point, at, size);
    expect(placeAt(compact, there.left + at.x, there.top + at.y)).toEqual(under);
    // A grid smaller than the view stands unscrolled.
    expect(gridPointScroll(full, compact, point, at, { width: 5000, height: 5000 })).toEqual({
      left: 0,
      top: 0,
    });
  });

  it('stacks stubs above and below the arrow port, nearest it first, never over it, and folds the rest', () => {
    const slots = backSlots(FULL);
    const port = FULL.cardHeight / 2;
    expect(slots.length).toBeGreaterThanOrEqual(3);
    const off = (top: number) => Math.abs(top + FULL.mark.height / 2 - port);
    expect(slots.map(off)).toEqual(slots.map(off).sort((a, b) => a - b));
    for (const top of slots)
      expect(top + FULL.mark.height <= port - FULL.mark.clear || top >= port + FULL.mark.clear).toBe(true);
    // A one-line card has no room on its edge: its marks fold into one in its line.
    expect(backSlots(FLOW_METRICS.compact)).toEqual([]);
    expect(capMarks(['a', 'b'], 4)).toEqual({ shown: ['a', 'b'], folded: [] });
    expect(capMarks(['a', 'b', 'c', 'd', 'e'], 4)).toEqual({ shown: ['a', 'b', 'c'], folded: ['d', 'e'] });
    expect(capMarks(['a', 'b'], 0)).toEqual({ shown: [], folded: ['a', 'b'] });
  });
});
