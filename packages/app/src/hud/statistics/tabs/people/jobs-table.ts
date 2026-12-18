import { compareLabels, formatMessage, formatNumber, messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { element, setClass, setStyleVar, setTip, write } from '@open-northland/ui/parts/dom';
import { createTableGrid, type GridColumn, type TableGrid } from '@open-northland/ui/parts/table-grid';
import type { GridSort } from '@open-northland/ui/parts/table-grid-model';
import { type JobRow, vacantOf } from './jobs.js';

export const DEFAULT_JOBS_SORT: GridSort = { column: 'vacant', descending: true };

/** The cell a press lands on that does more than the row: the free posts cycle through their buildings. */
export const VACANT_CELL = 'on-stats-vacant';

export interface JobsTableDeps {
  /** A row was pressed or Enter was pressed on it; `vacant` when the press was on its free posts. */
  readonly onActivate: (row: JobRow, event: MouseEvent | KeyboardEvent, vacant: boolean) => void;
}

const fillOf = (row: JobRow): number =>
  row.posts === null || row.posts.total === 0
    ? Number.NEGATIVE_INFINITY
    : row.posts.staffed / row.posts.total;

/** The posts cell: a meter of the filled posts and "filled / offered" beside it. */
function writePosts(row: JobRow, cell: HTMLElement): void {
  let bar = cell.querySelector<HTMLElement>('.on-stats-posts__bar');
  let figure = cell.querySelector<HTMLElement>('.on-stats-posts__figure');
  if (bar === null || figure === null) {
    bar = element('span', 'on-stats-posts__bar');
    figure = element('span', 'on-stats-posts__figure');
    cell.replaceChildren(bar, figure);
  }
  const { posts } = row;
  bar.hidden = posts === null;
  write(figure, posts === null ? '' : `${formatNumber(posts.staffed)} / ${formatNumber(posts.total)}`);
  const share = posts === null || posts.total === 0 ? 0 : posts.staffed / posts.total;
  setStyleVar(bar, '--fill', `${Math.round(share * 100)}%`);
}

function writeVacant(row: JobRow, cell: HTMLElement): void {
  const copy = messages().hud.statisticsPeople;
  const vacant = vacantOf(row);
  let glyph = cell.querySelector<HTMLElement>('.on-stats-vacant__glyph');
  let value = cell.querySelector<HTMLElement>('.on-stats-vacant__value');
  if (glyph === null || value === null) {
    glyph = element('span', 'on-stats-vacant__glyph', GLYPH.warning);
    value = element('span', 'on-stats-vacant__value');
    cell.replaceChildren(glyph, value);
  }
  glyph.hidden = vacant === 0;
  write(value, row.posts === null ? '' : formatNumber(vacant));
  setClass(cell, VACANT_CELL, vacant > 0);
  setTip(cell, vacant > 0 ? formatMessage(copy.vacantTip, { count: row.posts?.vacantAt.length ?? 0 }) : '');
}

export function createJobsTable(deps: JobsTableDeps): TableGrid<JobRow, number> {
  const copy = messages().hud.statisticsPeople;
  const columns: GridColumn<JobRow>[] = [
    {
      id: 'job',
      label: copy.columns.job,
      tip: copy.tips.job,
      track: 'minmax(110px, 1fr)',
      truncate: true,
      text: (row) => row.name,
      compare: (a, b) => compareLabels()(a.name, b.name),
    },
    {
      id: 'people',
      label: copy.columns.people,
      tip: copy.tips.people,
      track: '48px',
      numeric: true,
      opensDescending: true,
      text: (row) => formatNumber(row.people.length),
      compare: (a, b) => a.people.length - b.people.length,
    },
    {
      id: 'posts',
      label: copy.columns.posts,
      tip: copy.tips.posts,
      track: 'minmax(150px, 1fr)',
      opensDescending: true,
      compare: (a, b) => fillOf(a) - fillOf(b) || 0,
      render: writePosts,
    },
    {
      id: 'vacant',
      label: copy.columns.vacant,
      tip: copy.tips.vacant,
      track: '52px',
      numeric: true,
      opensDescending: true,
      compare: (a, b) => vacantOf(a) - vacantOf(b),
      render: writeVacant,
    },
  ];
  return createTableGrid<JobRow, number>({
    label: copy.jobsTable,
    columns,
    keyOf: (row) => row.key,
    sort: DEFAULT_JOBS_SORT,
    below: (row) => row.posts === null,
    onActivate: (row, event) => {
      const vacant = event.target instanceof Element && event.target.closest(`.${VACANT_CELL}`) !== null;
      deps.onActivate(row, event, vacant);
    },
  });
}
