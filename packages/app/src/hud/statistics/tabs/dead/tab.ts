import { formatMessage, formatNumber, messages } from '@open-northland/i18n';
import { components } from '@open-northland/sim';
import { element, setHidden } from '@open-northland/ui/parts/dom';
import { createSegmented } from '@open-northland/ui/parts/segmented';
import type { StatChartData } from '../../chart/stat-chart.js';
import { createChartSection } from '../../chart-section.js';
import { createFilterChips, type FilterChip } from '../../chips.js';
import {
  LIVE_READ_TICKS,
  NEVER_READ,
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

/** The births and deaths chart's share of the tab's height: a strip, so the table under it keeps its rows. */
const CHART_SHARE = 0.22;

/** The two tables the tab switches between, each taking the room under the chart. */
type DeadView = 'vacated' | 'log';
const DEAD_VIEWS: readonly DeadView[] = ['vacated', 'log'];

/** The births and deaths chart's data: births up, deaths down, each counter's growth per bar. */
export function birthsChartData(update: StatisticsUpdate): StatChartData {
  const copy = messages().hud.statisticsDead;
  const { history } = update.stats;
  return {
    ticks: history.ticks,
    series: [
      { id: 'born', label: copy.born, values: history.totals.settlersBorn, tone: 'gain' },
      { id: 'died', label: copy.died, values: history.totals.humansDied, down: true },
    ],
    nowTick: update.nowTick,
    rangeMinutes: update.shown,
  };
}

/** The dead section: births and deaths over time, then one of two tables under a switch: the posts the
 *  dead left free, or every death the log keeps, newest first. */
export const createDeadTab: StatisticsTabFactory = (deps): StatisticsTab => {
  const copy = messages().hud.statisticsDead;
  const windowCopy = messages().hud.statisticsWindow;
  const index = peopleIndexOf(deps.content);
  const root = element('div', 'on-stats-tab on-stats-dead');

  const births = createChartSection({
    title: copy.births,
    chart: { kind: 'bars', flat: windowCopy.chartFlat },
    share: CHART_SHARE,
    pickRange: deps.pickRange,
  });

  let view: DeadView = 'log';
  /** The player chose a table; until then the tab opens on the free posts while there are any. */
  let chosen = false;
  /** The tab came into view and picks its table from the posts of the first read made since. */
  let opening = true;
  /** The read the tab held when it came into view, older than what the window reads next. */
  let heldAtShow: StatisticsUpdate | null = null;
  const viewRow = element('div', 'on-stats-section-head');
  const views = createSegmented<DeadView>(DEAD_VIEWS, copy.viewsLabel, (next) => {
    deps.cue('confirm');
    chosen = true;
    showView(next);
  });
  views.element.classList.add('on-segmented--auto', 'on-stats-switch');

  let filter: CauseFilter = ALL_CAUSES;
  const causes = createFilterChips<CauseFilter>(copy.causesLabel, (next) => {
    deps.cue('confirm');
    filter = next;
    drawLog();
  });
  viewRow.append(views.element);

  const vacatedTable = createVacatedTable(deps.seats, (line: VacatedLine) => {
    deps.cue('confirm');
    deps.select([line.post.building], true);
  });
  vacatedTable.element.classList.add('on-stats-dead__table');

  /** The group rows the player opened, by key. */
  const open = new Set<string>();
  const toggleGroup = (key: string): void => {
    deps.cue('confirm');
    if (!open.delete(key)) open.add(key);
    drawLog();
  };
  const logTable = createLogTable(
    deps.seats,
    ({ line }) => {
      if (line.kind === 'note') return;
      if (line.kind === 'group') {
        toggleGroup(line.key);
        return;
      }
      const at = line.entry.at;
      if (at === undefined) return;
      deps.cue('confirm');
      deps.centreOn(at);
    },
    ({ line }) => toggleGroup(line.key),
  );
  logTable.element.classList.add('on-stats-dead__table');

  root.append(births.head, births.chart, viewRow, causes.element, vacatedTable.element, logTable.element);

  let latest: StatisticsUpdate | null = null;
  let liveAt = NEVER_READ;

  const jobName = (jobType: number | null): string =>
    jobType === null ? '' : (deps.naming.jobLabel(jobType) ?? `#${jobType}`);

  /** The free posts and the dead as last counted, for the switch's words. */
  let vacant = 0;
  let deadCount = 0;
  const drawViews = (): void => {
    setHidden(causes.element, view !== 'log' || deadCount === 0);
    views.update(
      {
        vacated: {
          label: formatMessage(copy.viewVacated, { count: formatNumber(vacant) }),
          tooltip: copy.vacatedTip,
        },
        log: { label: formatMessage(copy.viewLog, { count: formatNumber(deadCount) }) },
      },
      view,
    );
  };
  const showView = (next: DeadView): void => {
    view = next;
    setHidden(vacatedTable.element, view !== 'vacated');
    setHidden(logTable.element, view !== 'log');
    drawViews();
  };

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
    vacant = posts.reduce((sum, post) => sum + post.dead.length, 0);
    vacatedTable.update(lines);
    if (opening && !chosen) showView(vacant > 0 ? 'vacated' : 'log');
    drawViews();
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
    deadCount = deathTotal(totals);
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
    const lines = logLines(deaths, filter, open, logTruncated(totals, deaths)).map((line) =>
      viewOf(line, groupWords),
    );
    logTable.update(lines);
    drawViews();
  };

  const drawAll = (): void => {
    drawVacated();
    drawLog();
  };

  showView(view);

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
      if (update !== heldAtShow) opening = false;
    },
    show() {
      vacatedTable.thaw();
      logTable.thaw();
      liveAt = deps.tick();
      opening = true;
      heldAtShow = latest;
      drawVacated();
    },
    refresh() {
      const tick = deps.tick();
      if (tick - liveAt < LIVE_READ_TICKS && tick >= liveAt) return;
      liveAt = tick;
      drawVacated();
    },
    alert: () => vacant,
    onKey: (event) => (view === 'vacated' ? vacatedTable : logTable).onKey(event),
    dispose() {
      resize?.disconnect();
      births.dispose();
      root.remove();
    },
  };
};
