import { compareLabels, formatMessage, formatNumber, messages } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { element, setClass, setColourVar, setStyleVar, setTip, write } from '@open-northland/ui/parts/dom';
import { createTableGrid, type GridColumn, type TableGrid } from '@open-northland/ui/parts/table-grid';
import type { GridSort } from '@open-northland/ui/parts/table-grid-model';
import { formatSimMinutes } from '../../summary/model.js';
import { POINTS_PARTS, pointsShares, type ResultRow } from './model.js';

/** The table opens in finishing order. */
const DEFAULT_RESULT_SORT: GridSort = { column: 'rank', descending: false };

/** Design px of the columns: the result's glyph, the points with their bar, the peak and each count. A window
 *  too narrow for them all takes from the points, whose bar `result.css` then leaves out, and the counts. */
const RANK_TRACK = '28px';
const PLAYER_TRACK = 'minmax(180px, 1fr)';
const POINTS_TRACK = 'minmax(56px, 134px)';
const PEAK_TRACK = '92px';
const COUNT_TRACK = 'minmax(58px, 76px)';
/** The result's glyph by the player's verdict. */
const RESULT_GLYPH = { victory: GLYPH.crown, defeat: GLYPH.skull, undecided: GLYPH.banner } as const;

/** A row with what the summary knows of its player beyond the figures. */
export interface ResultLine {
  readonly row: ResultRow;
  readonly name: string;
  readonly colour: number;
  readonly dash: string;
  readonly own: boolean;
  /** The player has no verdict because the match goes on. */
  readonly plays: boolean;
  /** The own line is a seat the viewer watches, not one it plays. */
  readonly watched: boolean;
  readonly hidden: boolean;
}

/** The player's verdict as the table writes it beside the name. */
export function outcomeText({ row, plays }: Pick<ResultLine, 'row' | 'plays'>): string {
  const copy = messages().hud.matchSummary.outcome;
  if (row.outcome === 'victory') return copy.victory;
  if (row.outcome === 'undecided') return plays ? copy.undecided : '';
  return row.endTick === undefined
    ? copy.defeatUntimed
    : formatMessage(copy.defeat, { time: formatSimMinutes(row.endTick) });
}

export function peakText(row: ResultRow): string {
  if (row.peak === null) return '-';
  return formatMessage(messages().hud.matchSummary.peakAt, {
    points: formatNumber(row.peak.value),
    time: formatSimMinutes(row.peak.tick),
  });
}

export function partsTip(points: ResultRow['points']): string {
  if (points === null) return '';
  return formatMessage(messages().hud.matchSummary.partsTip, {
    military: formatNumber(points.military),
    economy: formatNumber(points.economy),
    settlement: formatNumber(points.settlement),
  });
}

/** The player's name as the table and the snapshot write it: the viewer's own, or the watched seat, marked
 *  in words too. */
export function lineName(line: Pick<ResultLine, 'name' | 'own' | 'watched'>): string {
  if (!line.own) return line.name;
  const copy = messages().hud.matchSummary;
  return formatMessage(line.watched ? copy.watched : copy.you, { name: line.name });
}

function playerCell(line: ResultLine, cell: HTMLElement): void {
  if (cell.firstChild === null) {
    const sample = element('span', 'on-result-table__sample');
    sample.setAttribute('aria-hidden', 'true');
    cell.append(
      sample,
      element('span', 'on-result-table__name'),
      element('span', 'on-result-table__verdict'),
    );
  }
  const [sample, name, verdict] = [...cell.children] as HTMLElement[];
  if (sample === undefined || name === undefined || verdict === undefined) return;
  setColourVar(sample, '--series', line.colour);
  setClass(sample, 'on-result-table__sample--dashed', line.dash !== '');
  write(name, lineName(line));
  write(verdict, outcomeText(line));
  setClass(verdict, 'on-result-table__verdict--lost', line.row.outcome === 'defeat');
  const copy = messages().hud.matchSummary;
  setTip(cell, `${lineName(line)}\n${line.hidden ? copy.lineHidden : copy.rowTip}`);
}

function resultCell(line: ResultLine, cell: HTMLElement): void {
  if (cell.dataset.outcome !== line.row.outcome) {
    cell.dataset.outcome = line.row.outcome;
    cell.innerHTML = RESULT_GLYPH[line.row.outcome];
    cell.classList.add('on-result-table__result');
  }
  setTip(cell, outcomeText(line));
}

function pointsCell(line: ResultLine, most: () => number, cell: HTMLElement): void {
  if (cell.firstChild === null) {
    const bar = element('span', 'on-result-bar');
    bar.setAttribute('aria-hidden', 'true');
    for (const part of POINTS_PARTS)
      bar.append(element('span', `on-result-bar__part on-result-bar__part--${part}`));
    cell.append(element('span', 'on-result-table__points'), bar);
  }
  const [figure, bar] = [...cell.children] as HTMLElement[];
  if (figure === undefined || bar === undefined) return;
  const { points } = line.row;
  write(figure, points === null ? '-' : formatNumber(points.total));
  const shares = points === null ? null : pointsShares(points);
  // The bar's length is the player's points against the most any player has; its parts split it.
  const top = most();
  setStyleVar(bar, '--length', String(points === null || top <= 0 ? 0 : points.total / top));
  for (const [index, part] of POINTS_PARTS.entries()) {
    const segment = bar.children[index];
    if (segment instanceof HTMLElement) setStyleVar(segment, '--share', String(shares?.[part] ?? 0));
  }
  setTip(cell, partsTip(points));
}

const count = (
  id: keyof ReturnType<typeof messages>['hud']['matchSummary']['columnsShort'],
  value: (row: ResultRow) => number,
): GridColumn<ResultLine> => ({
  id,
  label: messages().hud.matchSummary.columnsShort[id],
  tip: messages().hud.matchSummary.columns[id],
  track: COUNT_TRACK,
  numeric: true,
  opensDescending: true,
  text: (line) => formatNumber(value(line.row)),
  compare: (a, b) => value(a.row) - value(b.row),
});

export function createResultTable(
  onActivate: (line: ResultLine) => void,
  onHover: (line: ResultLine | null) => void,
): TableGrid<ResultLine, number> {
  const copy = messages().hud.matchSummary;
  let most = 0;
  const columns: GridColumn<ResultLine>[] = [
    {
      id: 'rank',
      label: copy.columns.rank,
      tip: copy.columns.rankTip,
      icon: GLYPH.crown,
      track: RANK_TRACK,
      render: resultCell,
      compare: (a, b) => a.row.rank - b.row.rank,
    },
    {
      id: 'player',
      label: copy.columns.player,
      track: PLAYER_TRACK,
      render: playerCell,
      compare: (a, b) => compareLabels()(a.name, b.name),
    },
    {
      id: 'points',
      label: copy.columns.points,
      tip: copy.columns.pointsTip,
      track: POINTS_TRACK,
      numeric: true,
      opensDescending: true,
      render: (line, cell) => pointsCell(line, () => most, cell),
      compare: (a, b) => (a.row.points?.total ?? 0) - (b.row.points?.total ?? 0),
    },
    {
      id: 'peak',
      label: copy.columns.peak,
      tip: copy.columns.peakTip,
      track: PEAK_TRACK,
      numeric: true,
      opensDescending: true,
      text: (line) => peakText(line.row),
      compare: (a, b) => (a.row.peak?.value ?? 0) - (b.row.peak?.value ?? 0),
    },
    count('populationMax', (row) => row.populationMax),
    count('born', (row) => row.born),
    count('fallen', (row) => row.fallen),
    count('killed', (row) => row.killed),
    count('built', (row) => row.built),
    count('razed', (row) => row.razed),
  ];
  const grid = createTableGrid<ResultLine, number>({
    label: copy.tableLabel,
    columns,
    keyOf: (line) => line.row.seat,
    sort: DEFAULT_RESULT_SORT,
    sortsLive: true,
    // One class per state: the grid adds a single token.
    rowClass: (line) =>
      line.own
        ? line.hidden
          ? 'on-result-table__row--own-off'
          : 'on-result-table__row--own'
        : line.hidden
          ? 'on-result-table__row--off'
          : null,
    onActivate: (line) => onActivate(line),
    onHover,
  });
  return {
    ...grid,
    update(lines) {
      most = Math.max(0, ...lines.map((line) => line.row.points?.total ?? 0));
      grid.update(lines);
    },
  };
}
