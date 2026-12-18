import { currentLocale, formatMessage, formatNumber, messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { element, setClass, setTip, write } from '@open-northland/ui/parts/dom';
import { type GoodIconPainter, goodIconMarkup } from '@open-northland/ui/parts/good-slot';
import { createTableGrid, type GridColumn, type TableGrid } from '@open-northland/ui/parts/table-grid';
import type { GridSort } from '@open-northland/ui/parts/table-grid-model';
import { createSparkline, type Sparkline } from '../../chart/stat-chart.js';
import { formatBalance, formatRate, lastsDashTip, lastsText, NO_FIGURE } from './format.js';
import { compareLasts, type GoodRow, RUNS_OUT_MINUTES } from './rows.js';

/** Design px of a row's good icon. */
export const ROW_ICON_PX = 20;
/** The least stock span a trend line is scaled to, so a few units' wobble stays flat. */
const TREND_LEAST_SPAN = 10;
/**
 * Design px of the table's width under which the trend, then the made and used columns, are left out:
 * the widths of the columns kept, their gaps and the rows' padding. A selected good's panel shows those
 * figures anyway.
 */
const TREND_COLLAPSE_BELOW = 550;
const FLOW_COLLAPSE_BELOW = 478;

export const DEFAULT_GOODS_SORT: GridSort = { column: 'lasts', descending: false };

export interface GoodsTableDeps {
  readonly paintGood?: GoodIconPainter;
  readonly onActivate: (row: GoodRow) => void;
}

const byNumber =
  (value: (row: GoodRow) => number | null | undefined) =>
  (a: GoodRow, b: GoodRow): number =>
    (value(a) ?? Number.NEGATIVE_INFINITY) - (value(b) ?? Number.NEGATIVE_INFINITY) || 0;

export function createGoodsTable(deps: GoodsTableDeps): TableGrid<GoodRow, number> {
  const copy = messages().hud.statisticsEconomy;
  const sparks = new Map<number, Sparkline>();
  const columns: GridColumn<GoodRow>[] = [
    {
      id: 'icon',
      label: '',
      track: `${ROW_ICON_PX + 2}px`,
      render: (row, cell) => {
        if (cell.firstChild !== null || row.goodId === undefined) return;
        cell.innerHTML = goodIconMarkup(ROW_ICON_PX);
        const frame = cell.querySelector('.on-good__frame');
        if (frame instanceof HTMLElement) deps.paintGood?.(frame, row.goodId, ROW_ICON_PX);
      },
    },
    {
      id: 'name',
      label: copy.columns.good,
      track: 'minmax(120px, 1fr)',
      truncate: true,
      text: (row) => row.name,
      compare: (a, b) => a.name.localeCompare(b.name, currentLocale()),
    },
    {
      id: 'stock',
      label: copy.columns.stock,
      tip: copy.tips.stock,
      track: '48px',
      numeric: true,
      opensDescending: true,
      text: (row) => (row.stock === null ? NO_FIGURE : formatNumber(row.stock)),
      compare: byNumber((row) => row.stock),
    },
    {
      id: 'trend',
      label: copy.columns.trend,
      tip: copy.tips.trend,
      track: '64px',
      collapseBelow: TREND_COLLAPSE_BELOW,
      render: (row, cell) => {
        let spark = sparks.get(row.goodType);
        if (spark === undefined) {
          spark = createSparkline({ minSpan: TREND_LEAST_SPAN });
          sparks.set(row.goodType, spark);
        }
        if (spark.element.parentElement !== cell) cell.replaceChildren(spark.element);
        spark.update(row.trend);
      },
    },
    {
      id: 'produced',
      label: copy.columns.produced,
      tip: copy.tips.produced,
      track: '52px',
      numeric: true,
      opensDescending: true,
      collapseBelow: FLOW_COLLAPSE_BELOW,
      text: (row) => (row.flow === null ? NO_FIGURE : formatRate(row.flow.produced)),
      compare: byNumber((row) => row.flow?.produced),
    },
    {
      id: 'consumed',
      label: copy.columns.consumed,
      tip: copy.tips.consumed,
      track: '52px',
      numeric: true,
      opensDescending: true,
      collapseBelow: FLOW_COLLAPSE_BELOW,
      text: (row) => (row.flow === null ? NO_FIGURE : formatRate(row.flow.consumed)),
      compare: byNumber((row) => row.flow?.consumed),
    },
    {
      id: 'balance',
      label: copy.columns.balance,
      tip: copy.tips.balance,
      track: '56px',
      numeric: true,
      text: (row) => (row.flow === null ? NO_FIGURE : formatBalance(row.flow.balance)),
      compare: byNumber((row) => row.flow?.balance),
    },
    {
      id: 'lasts',
      label: copy.columns.lasts,
      tip: copy.tips.lasts,
      track: '64px',
      numeric: true,
      compare: compareLasts,
      render: (row, cell) => writeLasts(row, cell),
    },
  ];
  return createTableGrid<GoodRow, number>({
    label: copy.table,
    columns,
    keyOf: (row) => row.goodType,
    sort: DEFAULT_GOODS_SORT,
    inactive: (row) => row.inactive,
    onActivate: (row) => deps.onActivate(row),
  });
}

/** The "lasts for" cell: the time, with the warning glyph and weight for a good about to run out. */
export function writeLasts(row: GoodRow, cell: HTMLElement): void {
  const copy = messages().hud.statisticsEconomy;
  let value = cell.querySelector<HTMLElement>('.on-stats-lasts__value');
  let glyph = cell.querySelector<HTMLElement>('.on-stats-lasts__glyph');
  if (value === null || glyph === null) {
    glyph = element('span', 'on-stats-lasts__glyph', GLYPH.warning);
    value = element('span', 'on-stats-lasts__value');
    cell.replaceChildren(glyph, value);
  }
  write(value, lastsText(row.lasts, row.stock));
  glyph.hidden = row.alert !== 'out';
  setClass(cell, 'on-stats-lasts--out', row.alert === 'out');
  setClass(cell, 'on-stats-lasts--low', row.alert === 'low');
  setClass(cell, 'on-stats-lasts--none', row.lasts.kind !== 'falls');
  const tip =
    row.alert === 'out'
      ? formatMessage(copy.runsOut, { minutes: RUNS_OUT_MINUTES })
      : (lastsDashTip(row.lasts) ?? '');
  setTip(cell, tip);
}
