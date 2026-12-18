import { compareLabels, formatNumber, messages } from '@open-northland/i18n';
import { createTableGrid, type GridColumn, type TableGrid } from '@open-northland/ui/parts/table-grid';
import type { GridSort } from '@open-northland/ui/parts/table-grid-model';
import type { StatisticsNaming } from '../../tab.js';
import type { ArmyRow } from './army.js';
import { writeKitCell } from './kit.js';

export const DEFAULT_ARMY_SORT: GridSort = { column: 'alive', descending: true };

/** Design px of a count column, and of the kit column's least width. */
const COUNT_TRACK = '64px';
const KIT_TRACK = 'minmax(160px, 1fr)';

/** A row with its words: the kit's name. */
export interface ArmyLine {
  readonly row: ArmyRow;
  readonly name: string;
}

export interface ArmyTableDeps {
  readonly naming: StatisticsNaming;
  /** A row was pressed or Enter was pressed on it. */
  readonly onActivate: (line: ArmyLine, event: MouseEvent | KeyboardEvent) => void;
}

export function createArmyTable(deps: ArmyTableDeps): TableGrid<ArmyLine, string> {
  const copy = messages().hud.statisticsMilitary;
  const columns: GridColumn<ArmyLine>[] = [
    {
      id: 'kit',
      label: copy.columns.kit,
      tip: copy.tips.kit,
      track: KIT_TRACK,
      compare: (a, b) => compareLabels()(a.name, b.name),
      render: ({ row, name }, cell) => writeKitCell(deps.naming, cell, row, name),
    },
    {
      id: 'alive',
      label: copy.columns.alive,
      tip: copy.tips.alive,
      track: COUNT_TRACK,
      numeric: true,
      opensDescending: true,
      text: ({ row }) => formatNumber(row.alive.length),
      compare: (a, b) => a.row.alive.length - b.row.alive.length,
    },
    {
      id: 'lost',
      label: copy.columns.lost,
      tip: copy.tips.lost,
      track: COUNT_TRACK,
      numeric: true,
      opensDescending: true,
      text: ({ row }) => formatNumber(row.lost),
      compare: (a, b) => a.row.lost - b.row.lost,
    },
  ];
  return createTableGrid<ArmyLine, string>({
    label: copy.armyTable,
    columns,
    keyOf: (line) => line.row.key,
    sort: DEFAULT_ARMY_SORT,
    inactive: (line) => line.row.alive.length === 0,
    onActivate: deps.onActivate,
  });
}
