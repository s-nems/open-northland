import { describe, expect, it } from 'vitest';
import { summaryLayout } from '../../../../src/hud/statistics/result/layout.js';

const SMALL_SCREEN = { width: 1366, height: 768 };
const FULL_HD_AT_HUD_SCALE = { width: 1536, height: 864 };
const MOST_PLAYERS = 8;
const CHART_MIN_H = 150;
const CHART_MAX_H = 280;
/** Design px of the table's head and of a row. */
const TABLE_HEAD_H = 44;
const TABLE_ROW_H = 28;

describe('summary layout', () => {
  it('fits eight players and a chart of the result range on a 1366x768 screen', () => {
    const layout = summaryLayout(SMALL_SCREEN, MOST_PLAYERS);
    expect(layout.width).toBeLessThanOrEqual(SMALL_SCREEN.width);
    expect(layout.chartHeight).toBeGreaterThanOrEqual(CHART_MIN_H);
    expect(layout.tableMaxHeight).toBeGreaterThanOrEqual(TABLE_HEAD_H + MOST_PLAYERS * TABLE_ROW_H);
  });

  it('gives a few players a taller chart, never past its range', () => {
    const few = summaryLayout(FULL_HD_AT_HUD_SCALE, 2);
    const many = summaryLayout(FULL_HD_AT_HUD_SCALE, MOST_PLAYERS);
    expect(few.chartHeight).toBeGreaterThanOrEqual(many.chartHeight);
    expect(few.chartHeight).toBeLessThanOrEqual(CHART_MAX_H);
  });
});
