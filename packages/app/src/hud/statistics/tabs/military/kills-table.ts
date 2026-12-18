import { compareLabels, formatNumber, messages } from '@open-northland/i18n';
import { createTableGrid, type GridColumn, type TableGrid } from '@open-northland/ui/parts/table-grid';
import type { GridSort } from '@open-northland/ui/parts/table-grid-model';
import type { StatisticsNaming } from '../../tab.js';
import type { KillRow } from './kills.js';
import { writeKitCell } from './kit.js';

export const DEFAULT_KILLS_SORT: GridSort = { column: 'killed', descending: true };

const COUNT_TRACK = '64px';
const VICTIM_TRACK = 'minmax(160px, 1fr)';

/** A row with its words: the victim's kind and kit. */
export interface KillLine {
  readonly row: KillRow;
  readonly name: string;
}

/** Who the seat's units killed. Civilians are listed muted under the fighters; a row does nothing. */
export function createKillsTable(naming: StatisticsNaming): TableGrid<KillLine, string> {
  const copy = messages().hud.statisticsMilitary;
  const columns: GridColumn<KillLine>[] = [
    {
      id: 'victim',
      label: copy.columns.victim,
      tip: copy.tips.victim,
      track: VICTIM_TRACK,
      compare: (a, b) => compareLabels()(a.name, b.name),
      render: ({ row, name }, cell) => writeKitCell(naming, cell, row, name),
    },
    {
      id: 'killed',
      label: copy.columns.killed,
      tip: copy.tips.killed,
      track: COUNT_TRACK,
      numeric: true,
      opensDescending: true,
      text: ({ row }) => formatNumber(row.killed),
      compare: (a, b) => a.row.killed - b.row.killed,
    },
  ];
  return createTableGrid<KillLine, string>({
    label: copy.killsTable,
    columns,
    keyOf: (line) => line.row.key,
    sort: DEFAULT_KILLS_SORT,
    inactive: (line) => line.row.kind === 'civilian',
  });
}
