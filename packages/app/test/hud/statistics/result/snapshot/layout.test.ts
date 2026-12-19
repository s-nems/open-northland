import { describe, expect, it } from 'vitest';
import {
  SNAPSHOT_WIDTH,
  snapshotLayout,
  wrapWords,
} from '../../../../../src/hud/statistics/result/snapshot/layout.js';

const COLUMNS = [
  { id: 'rank', width: 30, align: 'right' as const },
  { id: 'player', width: null, align: 'left' as const },
  { id: 'points', width: 150, align: 'right' as const },
];

describe('snapshot layout', () => {
  it('fills the table with the columns, the player taking what the others leave, clear of its edges', () => {
    const layout = snapshotLayout(3, COLUMNS);
    const { table } = layout;
    const last = layout.columns.at(-1);
    expect([table.x, table.x + table.width]).toEqual([layout.margin, SNAPSHOT_WIDTH - layout.margin]);
    const leftPad = (layout.columns[0]?.x ?? 0) - table.x;
    const rightPad = table.x + table.width - ((last?.x ?? 0) + (last?.width ?? 0));
    expect(leftPad).toBeGreaterThan(0);
    expect(rightPad).toBeCloseTo(leftPad);
    expect(layout.columns[1]?.width).toBeGreaterThan(0);
  });

  it('stacks the head, chart, table and key without overlap, one row step apart', () => {
    const layout = snapshotLayout(4, COLUMNS);
    expect(layout.chart.y).toBeGreaterThan(layout.metricY);
    expect(layout.table.y).toBeGreaterThanOrEqual(layout.chart.y + layout.chart.height);
    expect(layout.rowTops).toHaveLength(4);
    expect((layout.rowTops[1] ?? 0) - (layout.rowTops[0] ?? 0)).toBe(layout.rowHeight);
    expect(layout.keyY).toBeGreaterThan(layout.table.y + layout.table.height);
    expect(layout.height).toBeGreaterThan(layout.creditY);
  });

  it('breaks a long head into lines that fit, the rest joining the last', () => {
    const measure = (text: string): number => text.length;
    expect(wrapWords('Enemy buildings razed', 10, 2, measure)).toEqual(['Enemy', 'buildings razed']);
    expect(wrapWords('Born', 10, 2, measure)).toEqual(['Born']);
    expect(wrapWords('a b c', 3, 2, measure)).toEqual(['a b', 'c']);
  });
});
