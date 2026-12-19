/** CSS px of the saved picture before {@link SNAPSHOT_PIXEL_RATIO}: its width and margin, the verdict
 *  head's two lines, the chart's caption and plot, the table's head and rows, the parts key and the
 *  credit line, and the gap between bands. */
export const SNAPSHOT_WIDTH = 1280;
const MARGIN = 32;
const TITLE_SIZE = 30;
const CAPTION_GAP = 26;
const BAND_GAP = 22;
const METRIC_LINE = 18;
const CHART_HEIGHT = 300;
const TABLE_HEAD_HEIGHT = 50;
const TABLE_ROW_HEIGHT = 30;
const KEY_LINE = 18;
const CREDIT_LINE = 16;
/** Device pixels per CSS px, so the text stays sharp when the picture is viewed larger. */
export const SNAPSHOT_PIXEL_RATIO = 2;
/** CSS px between two table columns. */
const COLUMN_GAP = 10;
/** CSS px from the table's edge, where its rules and the own row's band end, to the first and last
 *  column's words, as the summary window's rows pad their cells. */
const TABLE_EDGE_PAD = 8;

export interface SnapshotColumnSpec {
  readonly id: string;
  /** CSS px; null takes the width the fixed columns leave. */
  readonly width: number | null;
  readonly align: 'left' | 'right';
}

export interface SnapshotColumn extends SnapshotColumnSpec {
  readonly x: number;
  readonly width: number;
}

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Where everything of the saved summary stands, y values being text baselines unless a box. */
export interface SnapshotLayout {
  readonly width: number;
  readonly height: number;
  readonly margin: number;
  readonly titleY: number;
  readonly captionY: number;
  readonly metricY: number;
  readonly chart: Box;
  readonly table: Box;
  readonly headHeight: number;
  readonly rowHeight: number;
  /** The top of each row. */
  readonly rowTops: readonly number[];
  readonly columns: readonly SnapshotColumn[];
  readonly keyY: number;
  readonly creditY: number;
}

export function snapshotLayout(rows: number, columns: readonly SnapshotColumnSpec[]): SnapshotLayout {
  const inner = SNAPSHOT_WIDTH - 2 * MARGIN;
  const fixed = columns.reduce((sum, column) => sum + (column.width ?? 0), 0);
  const flexible = columns.filter((column) => column.width === null).length;
  const spare = inner - 2 * TABLE_EDGE_PAD - fixed - COLUMN_GAP * Math.max(0, columns.length - 1);
  const flexWidth = flexible === 0 ? 0 : Math.max(0, spare / flexible);
  let x = MARGIN + TABLE_EDGE_PAD;
  const placed = columns.map((column) => {
    const width = column.width ?? flexWidth;
    const at = { ...column, x, width };
    x += width + COLUMN_GAP;
    return at;
  });

  const titleY = MARGIN + TITLE_SIZE;
  const captionY = titleY + CAPTION_GAP;
  const metricY = captionY + BAND_GAP + METRIC_LINE;
  const chart = { x: MARGIN, y: metricY + BAND_GAP / 2, width: inner, height: CHART_HEIGHT };
  const tableTop = chart.y + chart.height + BAND_GAP;
  const tableHeight = TABLE_HEAD_HEIGHT + rows * TABLE_ROW_HEIGHT;
  const rowTops = Array.from(
    { length: rows },
    (_, row) => tableTop + TABLE_HEAD_HEIGHT + row * TABLE_ROW_HEIGHT,
  );
  const keyY = tableTop + tableHeight + BAND_GAP / 2 + KEY_LINE;
  const creditY = keyY + BAND_GAP + CREDIT_LINE;
  return {
    width: SNAPSHOT_WIDTH,
    height: creditY + MARGIN,
    margin: MARGIN,
    titleY,
    captionY,
    metricY,
    chart,
    table: { x: MARGIN, y: tableTop, width: inner, height: tableHeight },
    headHeight: TABLE_HEAD_HEIGHT,
    rowHeight: TABLE_ROW_HEIGHT,
    rowTops,
    columns: placed,
    keyY,
    creditY,
  };
}

/** `text` broken at spaces into lines no wider than `width` as `measure` gives it, at most `maxLines`:
 *  the words past them join the last line, which the painter cuts with an ellipsis. A single word wider
 *  than `width` keeps its own line. */
export function wrapWords(
  text: string,
  width: number,
  maxLines: number,
  measure: (text: string) => number,
): string[] {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const last = lines.at(-1);
    if (last !== undefined && (measure(`${last} ${word}`) <= width || lines.length >= maxLines)) {
      lines[lines.length - 1] = `${last} ${word}`;
    } else lines.push(word);
  }
  return lines;
}
