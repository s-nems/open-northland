import { formatMessage, formatNumber, messages } from '@open-northland/i18n';
import { components } from '@open-northland/sim';
import { element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import type { StatChartData } from '../../chart/stat-chart.js';
import { createFilterChips, type FilterChip } from '../../chips.js';
import { createFittedChart, SHEET_CHART_W } from '../../fitted-chart.js';
import { createRangePicker } from '../../range-picker.js';
import { sectionHead } from '../../section-head.js';
import {
  LIVE_READ_TICKS,
  type StatisticsTab,
  type StatisticsTabFactory,
  type StatisticsUpdate,
} from '../../tab.js';
import { peopleIndexOf } from '../people/jobs.js';
import { CAUSE_GLYPHS } from './cause.js';
import {
  ALL_CAUSES,
  type CauseFilter,
  deathTotal,
  type LogLine,
  leadOf,
  logLines,
  logTruncated,
} from './log.js';
import { createLogTable, type LogView } from './log-table.js';
import { vacatedPosts } from './vacated.js';
import { createVacatedTable, type VacatedLine } from './vacated-table.js';
import './dead.css';

/** Design px of the births and deaths chart's height: its share of the tab's within bounds, in steps
 *  so a resize redraws it seldom. A short window keeps the chart low so the log keeps its rows. */
const CHART_SHARE = 0.22;
const CHART_MIN_H = 96;
const CHART_MAX_H = 160;
const CHART_STEP_H = 8;
const CHART_DEFAULT_H = 96;

export function birthsChartHeight(tabHeight: number): number {
  const wanted = Math.round((tabHeight * CHART_SHARE) / CHART_STEP_H) * CHART_STEP_H;
  return Math.min(CHART_MAX_H, Math.max(CHART_MIN_H, wanted));
}

/** The births and deaths chart's data: births up, deaths down, each counter's growth per bar. */
export function birthsChartData(update: StatisticsUpdate): StatChartData {
  const copy = messages().hud.statisticsDead;
  const { history } = update.stats;
  return {
    ticks: history.ticks,
    series: [
      { id: 'born', label: copy.born, values: history.totals.settlersBorn },
      { id: 'died', label: copy.died, values: history.totals.humansDied, down: true },
    ],
    nowTick: update.nowTick,
    rangeMinutes: update.shown,
  };
}

/** The dead section: the posts the dead left free, births and deaths over time, and every death the
 *  log keeps, newest first. */
export const createDeadTab: StatisticsTabFactory = (deps): StatisticsTab => {
  const copy = messages().hud.statisticsDead;
  const windowCopy = messages().hud.statisticsWindow;
  const index = peopleIndexOf(deps.content);
  const root = element('div', 'on-stats-tab on-stats-dead');

  const nobody = element('p', 'on-stats-empty');
  write(nobody, windowCopy.empty.dead);

  const vacatedHead = sectionHead(copy.vacated);
  setTip(vacatedHead.node, copy.vacatedTip);
  const staffed = element('span', 'on-stats-title__note');
  write(staffed, copy.allStaffed);
  vacatedHead.node.append(staffed);
  const vacatedTable = createVacatedTable(deps.seats, (line: VacatedLine) => {
    deps.cue('confirm');
    deps.select([line.post.building], true);
  });
  vacatedTable.element.classList.add('on-stats-dead__vacated');

  const chartHead = element('div', 'on-stats-section-head');
  const chartTitle = element('h4', 'on-stats-title');
  write(chartTitle, copy.births);
  const range = createRangePicker(deps.pickRange);
  chartHead.append(chartTitle, range.element);
  const chart = createFittedChart(
    { kind: 'bars', label: copy.births, empty: windowCopy.chartWaiting },
    SHEET_CHART_W,
    CHART_DEFAULT_H,
  );

  const logHead = sectionHead(copy.log);
  const logRow = element('div', 'on-stats-section-head');
  let filter: CauseFilter = ALL_CAUSES;
  const causes = createFilterChips<CauseFilter>(copy.causesLabel, (next) => {
    deps.cue('confirm');
    filter = next;
    drawLog();
  });
  /** The group rows the player opened, by key. */
  const open = new Set<string>();
  const logTable = createLogTable(deps.seats, ({ line }) => {
    if (line.kind === 'note') return;
    if (line.kind === 'group') {
      deps.cue('confirm');
      if (!open.delete(line.key)) open.add(line.key);
      drawLog();
      return;
    }
    const at = line.entry.at;
    if (at === undefined) return;
    deps.cue('confirm');
    deps.centreOn(at);
  });
  logTable.element.classList.add('on-stats-dead__log');
  logRow.append(logHead.node, causes.element);

  root.append(
    nobody,
    vacatedHead.node,
    vacatedTable.element,
    chartHead,
    chart.element,
    logRow,
    logTable.element,
  );

  let latest: StatisticsUpdate | null = null;
  let liveAt = -1;

  const jobName = (jobType: number | null): string =>
    jobType === null ? '' : (deps.naming.jobLabel(jobType) ?? `#${jobType}`);

  const drawVacated = (): void => {
    if (latest === null) return;
    const { deaths } = latest.stats;
    const staffing = deps.buildings.staffing(index.postedTypes);
    const posts = vacatedPosts(index, deaths, staffing);
    const lines: VacatedLine[] = posts.map((post) => {
      const [first, ...rest] = post.dead;
      const name = first === undefined ? '' : deps.deadName(first);
      return {
        post,
        job: jobName(post.trade),
        building: deps.naming.buildingLabel(post.buildingType) ?? `#${post.buildingType}`,
        who: rest.length === 0 ? name : formatMessage(copy.more, { name, count: formatNumber(rest.length) }),
      };
    });
    const vacant = posts.reduce((sum, post) => sum + post.dead.length, 0);
    write(vacatedHead.count, formatNumber(vacant));
    // Absent until someone with a workplace has died.
    const none = deaths.every((entry) => entry.workplace === undefined);
    for (const part of [vacatedHead.node, vacatedTable.element]) setHidden(part, none);
    if (none) return;
    setHidden(staffed, posts.length > 0);
    setHidden(vacatedHead.count, posts.length === 0);
    setHidden(vacatedTable.element, posts.length === 0);
    vacatedTable.update(lines);
  };

  const viewOf = (line: LogLine, groupWords: Map<string, LogView>): LogView => {
    if (line.kind === 'note') return { line, who: copy.truncated, job: '', sortWho: '', sortJob: '' };
    if (line.kind === 'group') {
      const who = formatMessage(copy.group, { count: formatNumber(line.entries.length) });
      const jobs = new Set(line.entries.map((entry) => entry.jobType));
      const [only] = jobs;
      const job = jobs.size === 1 && only !== undefined ? jobName(only) : '';
      const view = { line, who, job, sortWho: who, sortJob: job };
      groupWords.set(line.key, view);
      return view;
    }
    const who = deps.deadName(line.entry);
    const job = jobName(line.entry.jobType);
    const lead = leadOf(line);
    const group = lead === line ? undefined : groupWords.get(lead.key);
    return { line, who, job, sortWho: group?.sortWho ?? who, sortJob: group?.sortJob ?? job };
  };

  const drawLog = (): void => {
    if (latest === null) return;
    const { deaths, combat } = latest.stats;
    const totals = combat.deaths;
    write(logHead.count, formatNumber(deathTotal(totals)));
    const chips: FilterChip<CauseFilter>[] = [
      { key: ALL_CAUSES, label: copy.allCauses, count: deathTotal(totals) },
      ...components.DEATH_CAUSES.filter((cause) => totals[cause] > 0).map((cause) => ({
        key: cause,
        label: copy.causes[cause],
        count: totals[cause],
        glyph: CAUSE_GLYPHS[cause],
      })),
    ];
    if (filter !== ALL_CAUSES && totals[filter] === 0) filter = ALL_CAUSES;
    causes.update(chips, filter);
    const groupWords = new Map<string, LogView>();
    const views = logLines(deaths, filter, open, logTruncated(totals, deaths)).map((line) =>
      viewOf(line, groupWords),
    );
    logTable.update(views);
  };

  const drawAll = (): void => {
    if (latest === null) return;
    const none = latest.stats.deaths.length === 0 && deathTotal(latest.stats.combat.deaths) === 0;
    setHidden(nobody, !none);
    for (const part of [logRow, logTable.element]) setHidden(part, none);
    drawVacated();
    drawLog();
  };

  const fitChart = (): void => {
    chart.fit(Math.round(root.clientWidth), birthsChartHeight(root.clientHeight));
  };
  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fitChart);
  resize?.observe(root);

  return {
    element: root,
    update(update) {
      latest = update;
      range.update(update.shown, update.nowTick);
      chart.update(birthsChartData(update));
      drawAll();
    },
    show() {
      vacatedTable.thaw();
      logTable.thaw();
      liveAt = deps.tick();
      drawVacated();
    },
    refresh() {
      const tick = deps.tick();
      if (tick - liveAt < LIVE_READ_TICKS && tick >= liveAt) return;
      liveAt = tick;
      drawVacated();
    },
    onKey(event) {
      if (event.key === 'Escape' || event.target instanceof HTMLButtonElement) return false;
      const active = document.activeElement;
      const table = active !== null && vacatedTable.element.contains(active) ? vacatedTable : logTable;
      return table.onKey(event);
    },
    dispose() {
      resize?.disconnect();
      chart.dispose();
      root.remove();
    },
  };
};
