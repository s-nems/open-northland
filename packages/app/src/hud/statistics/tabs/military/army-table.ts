import { compareLabels, formatMessage, formatNumber, messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { createTableGrid, type GridColumn, type TableGrid } from '@open-northland/ui/parts/table-grid';
import type { GridSort } from '@open-northland/ui/parts/table-grid-model';
import { writeMeter } from '../../meter.js';
import { PERCENT } from '../../percent.js';
import { BUTTON_TRACK, roundButtonCell } from '../../round-cell.js';
import type { StatisticsNaming } from '../../tab.js';
import { NO_FIGURE } from '../economy/format.js';
import type { ArmyRow } from './army.js';
import { kitLineName, writeKitCell } from './kit.js';
import { type KitLine, kitLineExpanded, kitRowClass, lineKit } from './kit-groups.js';

export const DEFAULT_ARMY_SORT: GridSort = { column: 'alive', descending: true };

/** Design px of a count column, the experience column, and the kit column's least width. */
const COUNT_TRACK = '64px';
const FIGHT_TRACK = '112px';
const KIT_TRACK = 'minmax(160px, 1fr)';

/** What a line counts: a group sums its armours. */
export interface ArmyFigures {
  readonly name: string;
  /** The fighters alive now, ascending by id. */
  readonly alive: readonly number[];
  readonly lost: number;
  /** The alive fighters' mean fight experience, a whole percent, or null with nobody alive. */
  readonly fight: number | null;
}

/** A line of the folded army table: its own figures, and its group's, which it sorts by so the armours
 *  keep under their weapon whatever the sort. A group line's two are the same. */
export interface ArmyLine {
  readonly line: KitLine<ArmyRow>;
  readonly own: ArmyFigures;
  readonly group: ArmyFigures;
}

function figuresOf(name: string, rows: readonly ArmyRow[]): ArmyFigures {
  const alive = rows.flatMap((row) => row.alive).sort((a, b) => a - b);
  const fightSum = rows.reduce((sum, row) => sum + row.fightSum, 0);
  return {
    name,
    alive,
    lost: rows.reduce((sum, row) => sum + row.lost, 0),
    fight: alive.length === 0 ? null : Math.round(fightSum / alive.length),
  };
}

/** The table's lines with their figures, each group's figures shared by its armours. */
export function armyLines(naming: StatisticsNaming, lines: readonly KitLine<ArmyRow>[]): ArmyLine[] {
  const groups = new Map<string, ArmyFigures>();
  return lines.map((line) => {
    if (line.line === 'group') {
      const figures = figuresOf(kitLineName(naming, line), line.group.members);
      groups.set(line.group.key, figures);
      return { line, own: figures, group: figures };
    }
    const own = figuresOf(kitLineName(naming, line), [line.row]);
    return { line, own, group: groups.get(line.group.key) ?? own };
  });
}

export interface ArmyTableDeps {
  readonly naming: StatisticsNaming;
  /** A row was pressed or Enter was pressed on it. */
  readonly onActivate: (line: ArmyLine, event: MouseEvent | KeyboardEvent) => void;
  /** A group line's armours were opened or shut from the keyboard. */
  readonly onExpand: (line: ArmyLine) => void;
}

/** The experience cell: a meter to the full fight experience and the percent beside it. */
function writeFight(fight: number | null, cell: HTMLElement): void {
  if (fight === null) {
    writeMeter(cell, null, NO_FIGURE);
    return;
  }
  writeMeter(
    cell,
    fight / PERCENT,
    formatMessage(messages().hud.statisticsMilitary.fightPct, { percent: formatNumber(fight) }),
  );
}

export function createArmyTable(deps: ArmyTableDeps): TableGrid<ArmyLine, string> {
  const copy = messages().hud.statisticsMilitary;
  const columns: GridColumn<ArmyLine>[] = [
    {
      id: 'kit',
      label: copy.columns.kit,
      tip: copy.tips.kit,
      track: KIT_TRACK,
      compare: (a, b) => compareLabels()(a.group.name, b.group.name),
      render: ({ line, own }, cell) => writeKitCell(deps.naming, cell, lineKit(line), own.name),
    },
    {
      id: 'alive',
      label: copy.columns.alive,
      tip: copy.tips.alive,
      track: COUNT_TRACK,
      numeric: true,
      opensDescending: true,
      text: ({ own }) => formatNumber(own.alive.length),
      compare: (a, b) => a.group.alive.length - b.group.alive.length,
    },
    {
      id: 'lost',
      label: copy.columns.lost,
      tip: copy.tips.lost,
      track: COUNT_TRACK,
      numeric: true,
      opensDescending: true,
      text: ({ own }) => formatNumber(own.lost),
      compare: (a, b) => a.group.lost - b.group.lost,
    },
    {
      id: 'fight',
      label: copy.columns.fight,
      tip: copy.tips.fight,
      track: FIGHT_TRACK,
      opensDescending: true,
      render: ({ own }, cell) => writeFight(own.fight, cell),
      compare: (a, b) => (a.group.fight ?? -1) - (b.group.fight ?? -1),
    },
    {
      id: 'open',
      label: '',
      track: BUTTON_TRACK,
      render: ({ line }, cell) =>
        roundButtonCell(cell, GLYPH.down, copy.openGroup, line.line !== 'group' || !line.opens),
    },
  ];
  return createTableGrid<ArmyLine, string>({
    label: copy.armyTable,
    columns,
    keyOf: ({ line }) => line.key,
    sort: DEFAULT_ARMY_SORT,
    under: ({ line }) => (line.line === 'member' ? line.group.key : null),
    empty: copy.noArmy,
    inactive: ({ group }) => group.alive.length === 0,
    rowClass: ({ line, own }) => kitRowClass(line, own.alive.length === 0),
    onActivate: deps.onActivate,
    expanded: ({ line }) => kitLineExpanded(line),
    onExpand: deps.onExpand,
  });
}
