import type { FlowLink, RuleFlow } from '@open-northland/editor/rules';
import type { RuleId } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  cardRect,
  FLOW_METRICS,
  flowGrid,
  placeAt,
  rulesIn,
  visibleRange,
} from '../../../../src/stages/rules/flow/layout.js';

const FULL = FLOW_METRICS.full;
const COLUMN = FULL.cardWidth + FULL.columnGap;
const ROW = FULL.cardHeight + FULL.rowGap;

const ids = (from: number, count: number): RuleId[] =>
  Array.from({ length: count }, (_, at) => `r${from + at}` as const);

/** A flow of three step columns of 2, 40 and 1 rules and a never column of 40; only steps, never and
 *  links matter to the layout. */
function flowOf(links: readonly FlowLink[] = []): RuleFlow {
  return { steps: [ids(1, 2), ids(3, 40), ids(43, 1)], never: ids(44, 40), links, cards: new Map() };
}

describe('the flow grid', () => {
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
});
