import { compareLabels, formatMessage, formatNumber, messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { element, setClass, setTip, write } from '@open-northland/ui/parts/dom';
import { goodIconMarkup } from '@open-northland/ui/parts/good-slot';
import { createTableGrid, type GridColumn, type TableGrid } from '@open-northland/ui/parts/table-grid';
import type { GridSort } from '@open-northland/ui/parts/table-grid-model';
import type { StatisticsNaming } from '../../tab.js';
import { NO_FIGURE } from '../economy/format.js';
import { type GearRow, namedHolders } from './equipment.js';

/** Design px of an item's icon and of its column, as the goods table sets them; the icon shows a slot's
 *  first good and its tooltip names them all. */
const GEAR_ICON_PX = 20;
const GEAR_ICON_TRACK = '22px';
/** A column of no width between the right-aligned counts and the left-aligned holders, so the grid's
 *  gap is doubled there and the two heads do not read as one phrase. */
const SPLIT_TRACK = '0px';
/** Design px of the table's width under which the "who has it" column is left out. */
const WHO_COLLAPSE_BELOW = 470;

export const DEFAULT_GEAR_SORT: GridSort = { column: 'has', descending: true };

/** The cell a press lands on that selects the people lacking the item instead of its holders. */
export const LACKS_CELL = 'on-stats-lacks';

/** A row with its words: the item's name and its holders' trades. */
export interface GearLine {
  readonly row: GearRow;
  readonly name: string;
  readonly who: string;
}

export interface GearTableDeps {
  readonly naming: StatisticsNaming;
  /** A row was pressed or Enter was pressed on it; `lacking` when the press was on the lacking count. */
  readonly onActivate: (line: GearLine, event: MouseEvent | KeyboardEvent, lacking: boolean) => void;
}

/** "Soldier 9 · Woodcutter 3 · others 2": the trades holding the item, the most first. */
export function whoText(row: GearRow, tradeName: (key: number) => string): string {
  const { named, others } = namedHolders(row.byTrade);
  const parts = named.map((trade) => `${tradeName(trade.key)} ${formatNumber(trade.count)}`);
  if (others > 0) {
    parts.push(formatMessage(messages().hud.statisticsPeople.others, { count: formatNumber(others) }));
  }
  return parts.join(' · ');
}

export function createGearTable(deps: GearTableDeps): TableGrid<GearLine, string> {
  const copy = messages().hud.statisticsPeople;
  const { naming } = deps;
  const columns: GridColumn<GearLine>[] = [
    {
      id: 'icon',
      label: '',
      track: GEAR_ICON_TRACK,
      render: ({ row }, cell) => {
        const first = row.goods[0];
        const shown = first === undefined ? '' : String(first.goodType);
        if (cell.dataset.goods !== shown) {
          cell.dataset.goods = shown;
          const holder = element('span', 'on-stats-icon', goodIconMarkup(GEAR_ICON_PX));
          const frame = holder.querySelector('.on-good__frame');
          const id = first === undefined ? undefined : naming.goodIdOf(first.goodType);
          if (id !== undefined && frame instanceof HTMLElement) naming.paintGood?.(frame, id, GEAR_ICON_PX);
          cell.replaceChildren(...(first === undefined ? [] : [holder]));
        }
        const names = row.goods.map((good) => {
          const name = naming.goodLabel(good.goodType) ?? naming.goodIdOf(good.goodType) ?? '';
          return `${name} ${formatNumber(good.holders)}`;
        });
        setTip(cell, names.join('\n'));
      },
    },
    {
      id: 'name',
      label: copy.columns.item,
      track: 'minmax(96px, 1fr)',
      truncate: true,
      text: (line) => line.name,
      compare: (a, b) => compareLabels()(a.name, b.name),
    },
    {
      id: 'has',
      label: copy.columns.has,
      tip: copy.tips.has,
      track: '44px',
      numeric: true,
      opensDescending: true,
      text: (line) => formatNumber(line.row.holders.length),
      compare: (a, b) => a.row.holders.length - b.row.holders.length,
    },
    {
      id: 'lacks',
      label: copy.columns.lacks,
      tip: copy.tips.lacks,
      track: '52px',
      numeric: true,
      opensDescending: true,
      compare: (a, b) => a.row.lacking.length - b.row.lacking.length,
      render: ({ row }, cell) => {
        const lacking = row.lacking.length;
        write(cell, formatNumber(lacking));
        setClass(cell, LACKS_CELL, lacking > 0);
        setTip(cell, lacking > 0 ? copy.lacksTip : '');
      },
    },
    { id: 'split', label: '', track: SPLIT_TRACK },
    {
      id: 'who',
      label: copy.columns.who,
      tip: copy.tips.who,
      track: 'minmax(120px, 1.6fr)',
      truncate: true,
      collapseBelow: WHO_COLLAPSE_BELOW,
      text: (line) => (line.who === '' ? NO_FIGURE : line.who),
    },
    {
      id: 'select',
      label: '',
      track: '22px',
      render: ({ row }, cell) => {
        if (cell.firstChild === null) {
          const round = element('span', 'on-round on-stats-gear__select', GLYPH.crosshair);
          round.setAttribute('aria-hidden', 'true');
          cell.append(round);
        }
        const nobody = row.holders.length === 0;
        cell.firstElementChild?.toggleAttribute('hidden', nobody);
        setTip(cell, nobody ? '' : copy.selectHolders);
      },
    },
  ];
  return createTableGrid<GearLine, string>({
    label: copy.gearTable,
    columns,
    keyOf: (line) => line.row.key,
    sort: DEFAULT_GEAR_SORT,
    inactive: (line) => line.row.slot === 'misc' && line.row.holders.length === 0,
    onActivate: (line, event) => {
      const lacking = event.target instanceof Element && event.target.closest(`.${LACKS_CELL}`) !== null;
      deps.onActivate(line, event, lacking);
    },
  });
}
