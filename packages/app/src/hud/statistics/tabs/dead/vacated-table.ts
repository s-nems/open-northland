import { compareLabels, messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { createTableGrid, type GridColumn, type TableGrid } from '@open-northland/ui/parts/table-grid';
import type { GridSort } from '@open-northland/ui/parts/table-grid-model';
import { formatSimMinutes } from '../../../summary/model.js';
import { BUTTON_TRACK, roundButtonCell } from '../../round-cell.js';
import type { StatisticsTabDeps } from '../../tab.js';
import { writeCause } from './cause.js';
import { killerOf } from './log.js';
import type { VacatedPost } from './vacated.js';

export const DEFAULT_VACATED_SORT: GridSort = { column: 'time', descending: true };

/** Design px of the columns the spec fixes: the time, the cause's glyph and word. */
export const TIME_TRACK = '44px';
export const CAUSE_TRACK = '96px';
const NAME_TRACK = 'minmax(80px, 1fr)';

/** A vacated post with its words. */
export interface VacatedLine {
  readonly post: VacatedPost;
  readonly job: string;
  readonly building: string;
  /** The newest of its dead, and how many more after him. */
  readonly who: string;
}

const newest = (line: VacatedLine) => line.post.dead[0];

export function createVacatedTable(
  seats: StatisticsTabDeps['seats'],
  onActivate: (line: VacatedLine) => void,
): TableGrid<VacatedLine, string> {
  const copy = messages().hud.statisticsDead;
  const columns: GridColumn<VacatedLine>[] = [
    {
      id: 'job',
      label: copy.columns.job,
      track: NAME_TRACK,
      truncate: true,
      text: (line) => line.job,
      compare: (a, b) => compareLabels()(a.job, b.job),
    },
    {
      id: 'building',
      label: copy.columns.building,
      track: NAME_TRACK,
      truncate: true,
      text: (line) => line.building,
      compare: (a, b) => compareLabels()(a.building, b.building),
    },
    {
      id: 'who',
      label: copy.columns.who,
      track: NAME_TRACK,
      truncate: true,
      text: (line) => line.who,
      compare: (a, b) => compareLabels()(a.who, b.who),
    },
    {
      id: 'time',
      label: copy.columns.time,
      tip: copy.timeTip,
      track: TIME_TRACK,
      numeric: true,
      opensDescending: true,
      text: (line) => formatSimMinutes(newest(line)?.tick ?? 0),
      compare: (a, b) => (newest(a)?.tick ?? 0) - (newest(b)?.tick ?? 0),
    },
    {
      id: 'cause',
      label: copy.columns.cause,
      track: CAUSE_TRACK,
      render: (line, cell) => {
        const entry = newest(line);
        if (entry !== undefined) writeCause(cell, entry.cause, killerOf(entry), seats);
      },
    },
    {
      id: 'open',
      label: '',
      track: BUTTON_TRACK,
      render: (_line, cell) => roundButtonCell(cell, GLYPH.house, copy.openBuilding),
    },
  ];
  return createTableGrid<VacatedLine, string>({
    label: copy.vacatedTable,
    columns,
    keyOf: (line) => line.post.key,
    sort: DEFAULT_VACATED_SORT,
    sortsLive: true,
    empty: copy.noVacated,
    onActivate: (line) => onActivate(line),
  });
}
