import type { PlaneSize } from '@open-northland/ui/layout/plane-size';

/** Design px of the summary window's frame and of each band in it, top to bottom, as `result.css` draws
 *  them: the screen margin the system dialog keeps, the body's padding, the verdict head, the metric
 *  switch, the table's head and rows with the parts key under it, the actions, and the gap between
 *  bands. */
const SCREEN_MARGIN = 16;
const BODY_PAD_X = 24;
const BODY_PAD_Y = 18;
const HEAD_H = 58;
const TOOLBAR_H = 30;
const TABLE_HEAD_H = 34;
const TABLE_ROW_H = 28;
const KEY_H = 18;
const ACTIONS_H = 40;
const BAND_GAP = 10;
const BANDS = 6;
/** The window's widest; the chart's height range and the rows the table always shows. */
const MAX_WIDTH = 1180;
const CHART_MIN_H = 150;
const CHART_MAX_H = 280;
const TABLE_MIN_ROWS = 2;

export interface SummaryLayout {
  /** The window's width. */
  readonly width: number;
  readonly chartWidth: number;
  readonly chartHeight: number;
  /** The table's tallest before it scrolls. */
  readonly tableMaxHeight: number;
}

/** The summary window's size on a screen of `screen` design px with `rows` players: the chart takes
 *  what the table leaves, within its range, and the table scrolls past what the chart leaves. */
export function summaryLayout(screen: PlaneSize, rows: number): SummaryLayout {
  const width = Math.min(MAX_WIDTH, Math.max(0, screen.width - 2 * SCREEN_MARGIN));
  const chartWidth = Math.max(0, width - 2 * BODY_PAD_X);
  const chrome =
    2 * SCREEN_MARGIN + 2 * BODY_PAD_Y + HEAD_H + TOOLBAR_H + KEY_H + ACTIONS_H + BANDS * BAND_GAP;
  const room = screen.height - chrome;
  const table = TABLE_HEAD_H + rows * TABLE_ROW_H;
  const chartHeight = Math.min(CHART_MAX_H, Math.max(CHART_MIN_H, room - table));
  const tableMaxHeight = Math.max(TABLE_HEAD_H + TABLE_MIN_ROWS * TABLE_ROW_H, room - chartHeight);
  return { width, chartWidth, chartHeight, tableMaxHeight };
}
