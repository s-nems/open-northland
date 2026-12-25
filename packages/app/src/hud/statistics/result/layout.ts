/** Design px of the statistics' bands, top to bottom, as `result.css` draws them: the metric switch, the table's
 *  head and rows, the parts key, and the gap between two bands. */
const TOOLBAR_H = 30;
const TABLE_HEAD_H = 44;
const TABLE_ROW_H = 28;
const KEY_H = 18;
const BAND_GAP = 10;
/** The chart's height range, and the rows the table always shows. */
const CHART_MIN_H = 80;
const CHART_MAX_H = 280;
const TABLE_MIN_ROWS = 2;
/** The width that holds every column of the table with the bars of the points' parts. */
const BARS_MIN_W = 1000;

export interface SummaryLayout {
  readonly chartHeight: number;
  /** The table's tallest before it scrolls. */
  readonly tableMaxHeight: number;
  /** Whether the points have their bars beside them. */
  readonly barsShown: boolean;
  /** Whether the key to the bars has room under the table; the bars tell the parts in their tooltips too. */
  readonly keyShown: boolean;
  /** All the bands together. */
  readonly height: number;
}

/** The statistics of `rows` players in a box of design px: the chart takes what the table leaves, within its
 *  range, and the table scrolls past what the chart leaves. */
export function summaryLayout(
  { width, height }: { readonly width: number; readonly height: number },
  rows: number,
): SummaryLayout {
  const table = TABLE_HEAD_H + rows * TABLE_ROW_H;
  const bare = height - TOOLBAR_H - 2 * BAND_GAP;
  const barsShown = width >= BARS_MIN_W;
  const keyShown = barsShown && bare - KEY_H - BAND_GAP >= table + CHART_MIN_H;
  const room = keyShown ? bare - KEY_H - BAND_GAP : bare;
  const chartHeight = Math.min(CHART_MAX_H, Math.max(CHART_MIN_H, room - table));
  const tableMaxHeight = Math.max(TABLE_HEAD_H + TABLE_MIN_ROWS * TABLE_ROW_H, room - chartHeight);
  return {
    chartHeight,
    tableMaxHeight,
    barsShown,
    keyShown,
    height: height - room + chartHeight + Math.min(table, tableMaxHeight),
  };
}
