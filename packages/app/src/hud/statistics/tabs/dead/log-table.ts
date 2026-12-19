import { compareLabels, messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { setTip } from '@open-northland/ui/parts/dom';
import { createTableGrid, type GridColumn, type TableGrid } from '@open-northland/ui/parts/table-grid';
import type { GridSort } from '@open-northland/ui/parts/table-grid-model';
import { formatSimMinutes } from '../../../summary/model.js';
import { BUTTON_TRACK, roundButtonCell, showOnMapCell } from '../../round-cell.js';
import type { StatisticsTabDeps } from '../../tab.js';
import { writeCause } from './cause.js';
import { type DeathLine, type GroupLine, killerOf, type LogLine, leadOf, sharedKiller } from './log.js';
import { CAUSE_TRACK, TIME_TRACK } from './vacated-table.js';

export const DEFAULT_LOG_SORT: GridSort = { column: 'time', descending: true };

const NAME_TRACK = 'minmax(90px, 1fr)';

/** A log row with its words; a note's words stand in its "who" cell, which the stylesheet spreads over
 *  the row. */
export interface LogView {
  readonly line: LogLine;
  readonly who: string;
  readonly job: string;
  /** The words the row sorts by: its group's for a member, so the group keeps together. */
  readonly sortWho: string;
  readonly sortJob: string;
}

/** The row classes: a shut or an open group, a member under its group, the closing note. */
export const LOG_ROW_CLASS = {
  group: 'on-stats-dead__group',
  open: 'on-stats-dead__group-open',
  member: 'on-stats-dead__member',
  note: 'on-stats-dead__note',
} as const;

type Listed = DeathLine | GroupLine;
const listed = (view: LogView): Listed | null => (view.line.kind === 'note' ? null : view.line);

/** Compare two rows by what their leads hold, so a group's members keep under it whatever the sort. */
function byLead(value: (lead: Listed) => number | string) {
  return (a: LogView, b: LogView): number => {
    const la = listed(a);
    const lb = listed(b);
    if (la === null || lb === null) return 0;
    const va = value(leadOf(la));
    const vb = value(leadOf(lb));
    return typeof va === 'number' && typeof vb === 'number'
      ? va - vb
      : compareLabels()(String(va), String(vb));
  };
}

const tickOf = (line: Listed): number => (line.kind === 'group' ? line.tick : line.entry.tick);

export function createLogTable(
  seats: StatisticsTabDeps['seats'],
  onActivate: (view: LogView, event: MouseEvent | KeyboardEvent) => void,
  onExpand: (view: LogView) => void,
): TableGrid<LogView, string> {
  const copy = messages().hud.statisticsDead;
  const columns: GridColumn<LogView>[] = [
    {
      id: 'time',
      label: copy.columns.time,
      tip: copy.timeTip,
      track: TIME_TRACK,
      numeric: true,
      opensDescending: true,
      text: (view) => {
        const line = listed(view);
        return line === null ? '' : formatSimMinutes(tickOf(line));
      },
      compare: byLead((lead) => tickOf(lead)),
    },
    {
      id: 'who',
      label: copy.columns.who,
      track: NAME_TRACK,
      truncate: true,
      text: (view) => view.who,
      compare: (a, b) => compareLabels()(a.sortWho, b.sortWho),
    },
    {
      id: 'job',
      label: copy.columns.job,
      track: NAME_TRACK,
      truncate: true,
      text: (view) => view.job,
      compare: (a, b) => compareLabels()(a.sortJob, b.sortJob),
    },
    {
      id: 'cause',
      label: copy.columns.cause,
      track: CAUSE_TRACK,
      compare: byLead((lead) => (lead.kind === 'group' ? lead.cause : lead.entry.cause)),
      render: (view, cell) => {
        const line = listed(view);
        if (line === null) {
          cell.replaceChildren();
          return;
        }
        if (line.kind === 'group') writeCause(cell, line.cause, sharedKiller(line.entries), seats);
        else writeCause(cell, line.entry.cause, killerOf(line.entry), seats);
      },
    },
    {
      id: 'open',
      label: '',
      track: BUTTON_TRACK,
      render: ({ line }, cell) => roundButtonCell(cell, GLYPH.down, copy.groupTip, line.kind !== 'group'),
    },
    {
      id: 'go',
      label: '',
      track: BUTTON_TRACK,
      render: ({ line }, cell) => {
        const offMap = line.kind !== 'death' || line.entry.at === undefined;
        showOnMapCell(cell, copy.centre, offMap);
        if (line.kind === 'death' && offMap) setTip(cell, copy.offMap);
      },
    },
  ];
  return createTableGrid<LogView, string>({
    label: copy.logTable,
    columns,
    keyOf: (view) => view.line.key,
    sort: DEFAULT_LOG_SORT,
    sortsLive: true,
    empty: messages().hud.statisticsWindow.empty.dead,
    below: (view) => view.line.kind === 'note',
    inactive: (view) => view.line.kind === 'note',
    rowClass: ({ line }) => {
      if (line.kind === 'note') return LOG_ROW_CLASS.note;
      if (line.kind === 'group') return line.open ? LOG_ROW_CLASS.open : LOG_ROW_CLASS.group;
      return line.group === null ? null : LOG_ROW_CLASS.member;
    },
    onActivate,
    expanded: ({ line }) => (line.kind === 'group' ? line.open : null),
    onExpand,
  });
}
