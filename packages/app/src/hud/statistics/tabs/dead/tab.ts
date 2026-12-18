import { formatMessage, formatNumber, messages } from '@open-northland/i18n';
import { components } from '@open-northland/sim';
import { element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import type { StatChartData } from '../../chart/stat-chart.js';
import { createChartSection } from '../../chart-section.js';
import { createFilterChips, type FilterChip } from '../../chips.js';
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

/** The births and deaths chart's share of the tab's height: low, so the log keeps its rows. */
const CHART_SHARE = 0.22;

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

  const births = createChartSection({
    title: copy.births,
    chart: { kind: 'bars', empty: windowCopy.chartWaiting, flat: windowCopy.chartFlat },
    share: CHART_SHARE,
    pickRange: deps.pickRange,
  });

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
    births.head,
    births.chart,
    logRow,
    logTable.element,
  );

  let latest: StatisticsUpdate | null = null;
  let liveAt = -1;
  /** The rows of posts the dead left free, as last drawn. */
  let vacatedRows = 0;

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
    vacatedRows = posts.length;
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
    const { stats } = latest;
    const none = stats.deaths.length === 0 && deathTotal(stats.combat.deaths) === 0;
    setHidden(nobody, !none);
    for (const part of [logRow, logTable.element]) setHidden(part, none);
    // Nothing died and nothing was born: the tab's one sentence says it all.
    births.hide(none && stats.ledger.settlersBorn === 0);
    drawVacated();
    drawLog();
  };

  const fitChart = (): void => {
    births.fit(root.clientWidth, root.clientHeight);
  };
  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fitChart);
  resize?.observe(root);

  return {
    element: root,
    update(update) {
      latest = update;
      births.update(birthsChartData(update), update.shown, update.nowTick);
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
    alert: () => vacatedRows,
    onKey(event) {
      if (event.key === 'Escape') return false;
      const active = document.activeElement;
      const table = active !== null && vacatedTable.element.contains(active) ? vacatedTable : logTable;
      return table.onKey(event);
    },
    dispose() {
      resize?.disconnect();
      births.dispose();
      root.remove();
    },
  };
};
