import { compareLabels, formatNumber, messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { createTableGrid, type GridColumn, type TableGrid } from '@open-northland/ui/parts/table-grid';
import type { GridSort } from '@open-northland/ui/parts/table-grid-model';
import { BUTTON_TRACK, roundButtonCell } from '../../round-cell.js';
import type { StatisticsNaming } from '../../tab.js';
import type { KillRow } from './kills.js';
import { kitLineName, writeKitCell } from './kit.js';
import { type KitLine, kitLineExpanded, kitRowClass, lineKit } from './kit-groups.js';

export const DEFAULT_KILLS_SORT: GridSort = { column: 'killed', descending: true };

const COUNT_TRACK = '64px';
const VICTIM_TRACK = 'minmax(160px, 1fr)';

interface KillFigures {
  readonly name: string;
  readonly killed: number;
}

/** A line of the folded kills table: its own figures and its group's, which it sorts by. */
export interface KillLine {
  readonly line: KitLine<KillRow>;
  readonly own: KillFigures;
  readonly group: KillFigures;
}

export function killLines(naming: StatisticsNaming, lines: readonly KitLine<KillRow>[]): KillLine[] {
  const groups = new Map<string, KillFigures>();
  return lines.map((line) => {
    if (line.line === 'group') {
      const killed = line.group.members.reduce((sum, row) => sum + row.killed, 0);
      const figures = { name: kitLineName(naming, line), killed };
      groups.set(line.group.key, figures);
      return { line, own: figures, group: figures };
    }
    const own = { name: kitLineName(naming, line), killed: line.row.killed };
    return { line, own, group: groups.get(line.group.key) ?? own };
  });
}

/** Who the seat's units killed, folded by weapon. Civilians are listed muted under the fighters; a group
 *  that opens does so on its press, and nothing else leads anywhere. */
export function createKillsTable(
  naming: StatisticsNaming,
  onActivate: (line: KillLine) => void,
): TableGrid<KillLine, string> {
  const copy = messages().hud.statisticsMilitary;
  const columns: GridColumn<KillLine>[] = [
    {
      id: 'victim',
      label: copy.columns.victim,
      tip: copy.tips.victim,
      track: VICTIM_TRACK,
      compare: (a, b) => compareLabels()(a.group.name, b.group.name),
      render: ({ line, own }, cell) => writeKitCell(naming, cell, lineKit(line), own.name),
    },
    {
      id: 'killed',
      label: copy.columns.killed,
      tip: copy.tips.killed,
      track: COUNT_TRACK,
      numeric: true,
      opensDescending: true,
      text: ({ own }) => formatNumber(own.killed),
      compare: (a, b) => a.group.killed - b.group.killed,
    },
    {
      id: 'open',
      label: '',
      track: BUTTON_TRACK,
      render: ({ line }, cell) =>
        roundButtonCell(cell, GLYPH.down, copy.openGroup, line.line !== 'group' || !line.opens),
    },
  ];
  return createTableGrid<KillLine, string>({
    label: copy.killsTable,
    columns,
    keyOf: ({ line }) => line.key,
    sort: DEFAULT_KILLS_SORT,
    under: ({ line }) => (line.line === 'member' ? line.group.key : null),
    inactive: ({ line }) => line.group.kind === 'civilian',
    rowClass: ({ line }) => kitRowClass(line),
    onActivate,
    expanded: ({ line }) => kitLineExpanded(line),
    onExpand: onActivate,
  });
}
