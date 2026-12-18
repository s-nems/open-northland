import type { ContentSet } from '@open-northland/data';
import { compareLabels, formatNumber, messages } from '@open-northland/i18n';
import { IDLE_JOB, TICKS_PER_SECOND } from '@open-northland/sim';
import { button, element, onPress, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { gestureOf } from '../../../dom/residents-window.js';
import { createStatChart, type StatChart } from '../../chart/stat-chart.js';
import { createRangePicker } from '../../range-picker.js';
import type { SeatPerson } from '../../seat-people.js';
import type { StatisticsTab, StatisticsTabFactory, StatisticsUpdate } from '../../tab.js';
import { type GearRow, gearRows } from './equipment.js';
import { createGearTable, type GearLine, whoText } from './equipment-table.js';
import { type JobRow, jobRows, nextVacancy, type PeopleIndex, peopleIndex } from './jobs.js';
import { createJobsTable } from './jobs-table.js';
import { grownOver, HOUSED_LINE, homeless, POPULATION_LAYERS } from './summary.js';
import './people.css';

/** Ticks between two reads of the seat's people and posts while the tab is shown. */
const LIVE_READ_TICKS = TICKS_PER_SECOND;
/** Design px of the population chart's height: its share of the tab's, within the bounds every in-game
 *  chart keeps, in steps so a resize redraws it seldom. */
const CHART_SHARE = 0.34;
const CHART_MIN_H = 120;
const CHART_MAX_H = 260;
const CHART_STEP_H = 10;
/** The chart's size before the tab is laid out: the sheet's inner width in the narrow window. */
const CHART_DEFAULT_W = 632;
const CHART_DEFAULT_H = 160;

const indexes = new WeakMap<ContentSet, PeopleIndex>();
function indexOf(content: ContentSet): PeopleIndex {
  let index = indexes.get(content);
  if (index === undefined) {
    index = peopleIndex(content);
    indexes.set(content, index);
  }
  return index;
}

/** The chart height a tab of `tabHeight` design px gives its population chart. */
export function chartHeightFor(tabHeight: number): number {
  const wanted = Math.round((tabHeight * CHART_SHARE) / CHART_STEP_H) * CHART_STEP_H;
  return Math.min(CHART_MAX_H, Math.max(CHART_MIN_H, wanted));
}

/** The people section: the population over time, births and deaths, the trades with their posts, and
 *  what the people carry. */
export const createPeopleTab: StatisticsTabFactory = (deps): StatisticsTab => {
  const copy = messages().hud.statisticsPeople;
  const windowCopy = messages().hud.statisticsWindow;
  const index = indexOf(deps.content);
  const root = element('div', 'on-stats-tab on-stats-people');

  const head = element('div', 'on-stats-people__head');
  const title = element('h4', 'on-stats-people__title');
  write(title, copy.populationChart);
  const range = createRangePicker(deps.pickRange);
  head.append(title, range.element);
  const chartHost = element('div', 'on-stats-people__chart');

  const summary = element('p', 'on-stats-people__summary');
  const figure = (
    label: string,
    pressable: boolean,
  ): { readonly node: HTMLElement; readonly value: HTMLElement } => {
    const node = pressable ? button('on-stats-people__figure') : element('span', 'on-stats-people__figure');
    const caption = element('span', 'on-stats-people__label');
    write(caption, label);
    const value = element('b', '');
    node.append(caption, value);
    return { node, value };
  };
  const born = figure(copy.born, false);
  const died = figure(copy.died, true);
  const homes = figure(copy.homeless, true);
  setTip(born.node, copy.bornTip);
  setTip(died.node, copy.diedTip);
  setTip(homes.node, copy.homelessTip);
  summary.append(born.node, died.node, homes.node);

  const lower = element('div', 'on-stats-people__lower');
  const gearTitle = element('h4', 'on-stats-people__title on-stats-people__gear-title');
  write(gearTitle, copy.gear);
  const empty = element('p', 'on-stats-empty');
  write(empty, windowCopy.empty.people);
  empty.hidden = true;
  root.append(head, chartHost, summary, lower, empty);

  let latest: StatisticsUpdate | null = null;
  let people: readonly SeatPerson[] | null = null;
  let jobs: readonly JobRow[] = [];
  let homelessIds: readonly number[] = [];
  let liveAt = -1;
  /** The building each trade's free posts last showed, so the next press shows the one after it. */
  const lastVacancy = new Map<number, number>();

  const pick = (ids: readonly number[], event: MouseEvent | KeyboardEvent): void => {
    if (ids.length === 0) return;
    deps.cue('confirm');
    const show = !(event instanceof MouseEvent) || gestureOf(event) === 'show';
    deps.select(ids, show);
  };

  const jobsTable = createJobsTable({
    onActivate: (row, event, vacant) => {
      if (!vacant) {
        pick(row.people, event);
        return;
      }
      const next = nextVacancy(row, lastVacancy.get(row.key) ?? null);
      if (next === null) return;
      lastVacancy.set(row.key, next);
      deps.cue('confirm');
      deps.select([next], true);
    },
  });
  const gearTable = createGearTable({
    naming: deps.naming,
    onActivate: (line, event, lacking) => pick(lacking ? line.row.lacking : line.row.holders, event),
  });
  lower.append(jobsTable.element, gearTitle, gearTable.element);

  onPress(died.node, () => deps.showTab('dead'));
  onPress(homes.node, (event) => pick(homelessIds, event));

  const tradeName = (key: number): string =>
    key === IDLE_JOB ? windowCopy.idle : (deps.naming.jobLabel(key) ?? `#${key}`);
  const itemName = (row: GearRow): string => {
    if (row.slot !== 'misc') return copy.slots[row.slot];
    const good = row.goods[0]?.goodType;
    return good === undefined
      ? ''
      : (deps.naming.goodLabel(good) ?? deps.naming.goodIdOf(good) ?? `#${good}`);
  };

  let chartSize = { width: CHART_DEFAULT_W, height: CHART_DEFAULT_H };
  const makeChart = (): StatChart =>
    createStatChart({
      kind: 'stack',
      label: copy.populationChart,
      width: chartSize.width,
      height: chartSize.height,
      empty: windowCopy.chartWaiting,
    });
  let chart = makeChart();
  chartHost.append(chart.element);

  const drawChart = (): void => {
    if (latest === null) return;
    const { history } = latest.stats;
    chart.update({
      ticks: history.ticks,
      series: [
        ...POPULATION_LAYERS.map((layer) => ({
          id: layer,
          label: copy.layers[layer],
          values: history.totals[layer],
        })),
        {
          id: HOUSED_LINE,
          label: copy.layers.housed,
          values: history.totals[HOUSED_LINE],
          reference: true,
          step: true,
        },
      ],
      nowTick: latest.nowTick,
      rangeMinutes: latest.shown,
    });
  };

  const drawSummary = (): void => {
    if (latest !== null) {
      write(born.value, formatNumber(grownOver(latest.stats, 'settlersBorn')));
      write(died.value, formatNumber(grownOver(latest.stats, 'humansDied')));
    }
    write(homes.value, formatNumber(homelessIds.length));
    setHidden(homes.node, people === null);
  };

  const drawGear = (): void => {
    if (people === null || latest === null) return;
    const stock = latest.stats.history.stock;
    const rows = gearRows(deps.content, index, people, (good) => (stock.get(good)?.at(-1) ?? 0) > 0);
    const lines: GearLine[] = rows.map((row) => ({
      row,
      name: itemName(row),
      who: whoText(row, tradeName),
    }));
    setHidden(gearTitle, lines.length === 0);
    setHidden(gearTable.element, lines.length === 0);
    gearTable.update(lines);
  };

  /** Read the seat's people and posts afresh: one walk over the people and the posted buildings. */
  const readLive = (): void => {
    liveAt = deps.tick();
    people = deps.people();
    const staffing = deps.buildings.staffing(index.postedTypes);
    jobs = jobRows(index, people, staffing, tradeName, compareLabels());
    homelessIds = homeless(people);
    const nobody = people.length === 0;
    setHidden(empty, !nobody);
    for (const part of [head, chartHost, summary, lower]) setHidden(part, nobody);
    setHidden(jobsTable.element, jobs.length === 0);
    jobsTable.update(jobs);
    drawGear();
    drawSummary();
  };

  const fitChart = (): void => {
    const width = Math.round(root.clientWidth);
    if (width <= 0) return;
    const next = { width, height: chartHeightFor(root.clientHeight) };
    if (next.width === chartSize.width && next.height === chartSize.height) return;
    chartSize = next;
    const fresh = makeChart();
    chart.element.replaceWith(fresh.element);
    chart.dispose();
    chart = fresh;
    drawChart();
  };
  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fitChart);
  resize?.observe(root);

  return {
    element: root,
    update(update) {
      latest = update;
      range.update(update.shown, update.nowTick);
      drawChart();
      drawSummary();
      drawGear();
    },
    show() {
      jobsTable.thaw();
      gearTable.thaw();
      readLive();
    },
    refresh() {
      const tick = deps.tick();
      if (tick - liveAt >= LIVE_READ_TICKS || tick < liveAt) readLive();
    },
    onKey(event) {
      if (event.key === 'Escape' || event.target instanceof HTMLButtonElement) return false;
      const active = document.activeElement;
      const table = active !== null && gearTable.element.contains(active) ? gearTable : jobsTable;
      return table.onKey(event);
    },
    dispose() {
      resize?.disconnect();
      chart.dispose();
      root.remove();
    },
  };
};
