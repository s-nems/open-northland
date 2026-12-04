import type { PlanCard, PlanRow, RuleFlow } from '@open-northland/editor/rules';
import type { ConditionRef, RuleId } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { cardRect, columnLeft, flowGrid } from '../../../../../../src/editor/stages/rules/flow/layout.js';
import {
  PLAN_METRICS,
  PLAN_ROWS_SHOWN,
  PLAN_TASK_LINES,
  planBand,
  planLinkColumns,
  planLinkEnds,
  planLinksIn,
  withBand,
} from '../../../../../../src/editor/stages/rules/flow/plans/band.js';
import { planLinks } from '../../../../../../src/editor/stages/rules/flow/plans/links.js';

const FULL = PLAN_METRICS.full;
const ROWS_PAST_FOLD = 4;
/** The tasks of seat 1's first row: two more than its lines hold, so „+N” stands for three. */
const MANY_TASKS = PLAN_TASK_LINES + 2;
/** Where a row's tasks start in the plan's list, apart for each row. */
const ROW_TASKS = 100;

/** Two step columns: r1, then r2 and r3. */
const flow: RuleFlow = { steps: [['r1'], ['r2', 'r3']], never: [], links: [], cards: new Map() };

/** The condition of the row at `slot`, which the plan's list holds at the same place. */
const refAt = (slot: number): ConditionRef => `c${slot}`;
/** The task places of the row at `slot`: `count` of them. */
const tasksOf = (slot: number, count: number): number[] =>
  Array.from({ length: count }, (_, task) => ROW_TASKS * (slot + 1) + task);
const row = (slot: number, raisedBy: readonly RuleId[] = [], count = 1): PlanRow => ({
  ref: refAt(slot),
  condition: slot,
  tasks: { defend: count },
  taskAt: tasksOf(slot, count),
  raisedBy: raisedBy.map((rule) => ({ rule, skipped: false })),
});
const rows = (count: number): PlanRow[] => Array.from({ length: count }, (_, slot) => row(slot));

/** Seat 1 holds two standing tasks and more rows than a card lists, the first raised by r3 and holding
 *  more tasks than its lines; seat 2 one row raised by r1 and no standing task. */
const cards: readonly PlanCard[] = [
  {
    seat: 1,
    standing: { defend: 2 },
    standingAt: [0, 1],
    rows: [row(0, ['r3'], MANY_TASKS), ...rows(PLAN_ROWS_SHOWN + ROWS_PAST_FOLD).slice(1)],
  },
  { seat: 2, standing: {}, standingAt: [], rows: [row(0, ['r1'])] },
];
/** The lines of seat 1's card above its rows: the seat, the standing heading and its two tasks. */
const ABOVE_ROWS = 4;
/** The lines of seat 1's first row: itself and its task lines, the last „+N”. */
const FIRST_ROW_LINES = 1 + PLAN_TASK_LINES;
/** The lines of every other row: itself and its task. */
const ROW_LINES = 2;

describe('the plan band', () => {
  it('stands right of the last column, lists its cards one under the other and grows the canvas', () => {
    const grid = flowGrid(flow, 'full');
    const band = planBand(grid, cards, new Set());
    if (band === null) throw new Error('no band');
    const [first, second] = band.places;
    expect(band.rect.x).toBe(columnLeft(grid, 2));
    // The seat, the standing tasks, the rows listed with their tasks and the fold.
    const lines = ABOVE_ROWS + FIRST_ROW_LINES + (PLAN_ROWS_SHOWN - 1) * ROW_LINES + 1;
    expect(first?.rect.h).toBe(2 * FULL.inset + lines * FULL.line);
    expect(first?.listed).toBe(PLAN_ROWS_SHOWN);
    expect(second?.rect).toEqual({
      x: band.rect.x,
      y: (first?.rect.y ?? 0) + (first?.rect.h ?? 0) + FULL.gap,
      w: FULL.width,
      h: 2 * FULL.inset + (1 + ROW_LINES) * FULL.line,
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
    expect(folded?.rowY.get(refAt(0))).toBe(middle(ABOVE_ROWS));
    const fold = middle(ABOVE_ROWS + FIRST_ROW_LINES + (PLAN_ROWS_SHOWN - 1) * ROW_LINES);
    expect(folded?.rowY.get(refAt(last))).toBe(fold);
    expect(folded?.taskY.get(tasksOf(last, 1)[0] ?? -1)).toBe(fold);
    const opened = planBand(grid, cards, new Set([1]))?.places[0];
    expect(opened?.listed).toBe(PLAN_ROWS_SHOWN + ROWS_PAST_FOLD);
    expect(opened?.rowY.get(refAt(last))).toBe(middle(ABOVE_ROWS + FIRST_ROW_LINES + (last - 1) * ROW_LINES));
  });

  it('gives each task a line of its own under its heading, those past the cap the „+N” line', () => {
    const place = planBand(flowGrid(flow, 'full'), cards, new Set())?.places[0];
    const middle = (line: number): number => (place?.rect.y ?? 0) + FULL.inset + (line + 1 / 2) * FULL.line;
    // The standing tasks under their heading, under the seat.
    expect([0, 1].map((task) => place?.taskY.get(task))).toEqual([middle(2), middle(3)]);
    // The first row's tasks under it: the lines it lists, then „+N” for the rest.
    const [listed, hidden] = [PLAN_TASK_LINES - 1, MANY_TASKS - (PLAN_TASK_LINES - 1)];
    expect(tasksOf(0, MANY_TASKS).map((task) => place?.taskY.get(task))).toEqual([
      ...Array.from({ length: listed }, (_, line) => middle(ABOVE_ROWS + 1 + line)),
      ...Array.from({ length: hidden }, () => middle(ABOVE_ROWS + 1 + listed)),
    ]);
    // A heading with as many tasks as its lines lists them all.
    const full = planBand(
      flowGrid(flow, 'full'),
      [{ seat: 1, standing: {}, standingAt: [], rows: [row(0, [], PLAN_TASK_LINES)] }],
      new Set(),
    )?.places[0];
    expect(new Set(full?.taskY.values()).size).toBe(PLAN_TASK_LINES);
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
