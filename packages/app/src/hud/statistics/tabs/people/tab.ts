import { compareLabels, formatMessage, formatNumber, messages } from '@open-northland/i18n';
import { IDLE_JOB } from '@open-northland/sim';
import { button, element, onPress, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { createSegmented } from '@open-northland/ui/parts/segmented';
import { gestureOf } from '../../../dom/residents-window.js';
import { createChartSection } from '../../chart-section.js';
import { createScrollColumn } from '../../scroll-column.js';
import type { SeatPerson } from '../../seat-people.js';
import {
  LIVE_READ_TICKS,
  NEVER_READ,
  type StatisticsTab,
  type StatisticsTabFactory,
  type StatisticsUpdate,
} from '../../tab.js';
import { type GearRow, gearRows } from './equipment.js';
import { createGearTable, type GearLine, whoText } from './equipment-table.js';
import { type JobRow, jobRows, nextVacancy, peopleIndexOf } from './jobs.js';
import { createJobsTable } from './jobs-table.js';
import {
  BORN_LINE,
  composition,
  DIED_LINE,
  grownOver,
  HOUSED_LINE,
  homeless,
  POPULATION_LAYERS,
} from './summary.js';
import './people.css';

/** The population chart's share of the tab's height. */
const CHART_SHARE = 0.34;

/** The two tables the tab switches between under the chart. */
type PeopleView = 'jobs' | 'gear';
const PEOPLE_VIEWS: readonly PeopleView[] = ['jobs', 'gear'];

/** The people section: who lives in the settlement now, the population over time with its births and
 *  deaths beside its title, then one of two tables under a switch: the trades with their posts, or what
 *  the people carry. */
export const createPeopleTab: StatisticsTabFactory = (deps): StatisticsTab => {
  const copy = messages().hud.statisticsPeople;
  const windowCopy = messages().hud.statisticsWindow;
  const index = peopleIndexOf(deps.content);
  const root = element('div', 'on-stats-tab on-stats-people');

  const section = createChartSection({
    title: copy.populationChart,
    chart: { kind: 'stack', flat: windowCopy.chartFlat },
    share: CHART_SHARE,
    pickRange: deps.pickRange,
  });

  const summary = section.figures;
  const figure = (
    label: string,
    pressable: boolean,
  ): { readonly node: HTMLElement; readonly value: HTMLElement } => {
    const node = pressable ? button('on-stats-figure') : element('span', 'on-stats-figure');
    const caption = element('span', 'on-stats-figure__label');
    write(caption, label);
    const value = element('b', '');
    node.append(caption, value);
    return { node, value };
  };
  const who = element('p', 'on-stats-figures');
  const men = figure(copy.men, true);
  const women = figure(copy.women, true);
  const children = figure(copy.children, true);
  const fighters = figure(copy.fighters, true);
  const homes = figure(copy.homeless, true);
  setTip(men.node, copy.menTip);
  setTip(women.node, copy.womenTip);
  setTip(fighters.node, copy.fightersTip);
  setTip(homes.node, copy.homelessTip);
  who.append(men.node, women.node, children.node, fighters.node, homes.node);

  const born = figure(copy.born, false);
  const died = figure(copy.died, true);
  setTip(born.node, copy.bornTip);
  setTip(died.node, copy.diedTip);
  summary.append(born.node, died.node);

  let view: PeopleView = 'jobs';
  const viewRow = element('div', 'on-stats-section-head');
  const views = createSegmented<PeopleView>(PEOPLE_VIEWS, copy.viewsLabel, (next) => {
    deps.cue('confirm');
    view = next;
    showView();
  });
  views.element.classList.add('on-segmented--auto', 'on-stats-switch');
  viewRow.append(views.element);
  const lower = createScrollColumn('on-stats-people__lower');
  const empty = element('p', 'on-stats-empty');
  write(empty, windowCopy.empty.people);
  empty.hidden = true;
  root.append(who, section.head, section.chart, viewRow, lower.element, empty);

  let latest: StatisticsUpdate | null = null;
  let people: readonly SeatPerson[] | null = null;
  let jobs: readonly JobRow[] = [];
  let homelessIds: readonly number[] = [];
  let livingNow = composition([]);
  let liveAt = NEVER_READ;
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
  lower.element.append(jobsTable.element, gearTable.element);

  /** The gear rows as last drawn, for the switch's words. */
  let gearCount = 0;
  const showView = (): void => {
    views.update(
      {
        jobs: { label: copy.jobsTable },
        gear: { label: copy.gear, enabled: gearCount > 0, tooltip: gearCount > 0 ? '' : copy.gearNone },
      },
      view,
    );
    setHidden(jobsTable.element, view !== 'jobs' || jobs.length === 0);
    setHidden(gearTable.element, view !== 'gear');
  };

  onPress(died.node, () => deps.showTab('dead'));
  onPress(homes.node, (event) => pick(homelessIds, event));
  onPress(men.node, (event) => pick(livingNow.men, event));
  onPress(women.node, (event) => pick(livingNow.women, event));
  onPress(children.node, (event) => pick(livingNow.children, event));
  onPress(fighters.node, (event) => pick(livingNow.fighters, event));

  const tradeName = (key: number): string =>
    key === IDLE_JOB ? windowCopy.idle : (deps.naming.jobLabel(key) ?? `#${key}`);
  const itemName = (row: GearRow): string => {
    if (row.slot !== 'misc') return copy.slots[row.slot];
    const good = row.goods[0]?.goodType;
    return good === undefined
      ? ''
      : (deps.naming.goodLabel(good) ?? deps.naming.goodIdOf(good) ?? `#${good}`);
  };

  const drawChart = (): void => {
    if (latest === null) return;
    const { history } = latest.stats;
    section.update(
      {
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
          {
            id: BORN_LINE,
            label: copy.layers.bornTotal,
            values: history.totals[BORN_LINE],
            reference: true,
            tone: 'gain',
            startsOff: true,
          },
          {
            id: DIED_LINE,
            label: copy.layers.diedTotal,
            values: history.totals[DIED_LINE],
            reference: true,
            tone: 'loss',
            startsOff: true,
          },
        ],
        nowTick: latest.nowTick,
        rangeMinutes: latest.shown,
      },
      latest.shown,
      latest.nowTick,
    );
  };

  const drawSummary = (): void => {
    if (latest !== null) {
      write(born.value, formatNumber(grownOver(latest.stats, 'settlersBorn')));
      write(died.value, formatNumber(grownOver(latest.stats, 'humansDied')));
    }
    write(homes.value, formatNumber(homelessIds.length));
    setHidden(homes.node, people === null);
    write(men.value, formatNumber(livingNow.men.length));
    write(women.value, formatNumber(livingNow.women.length));
    write(children.value, formatNumber(livingNow.children.length));
    write(fighters.value, formatNumber(livingNow.fighters.length));
    const girls = livingNow.girls;
    setTip(
      children.node,
      formatMessage(copy.childrenTip, {
        boys: formatNumber(livingNow.children.length - girls),
        girls: formatNumber(girls),
      }),
    );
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
    gearCount = lines.length;
    if (gearCount === 0) view = 'jobs';
    gearTable.update(lines);
    showView();
  };

  /** Read the seat's people and posts afresh: one walk over the people and the posted buildings. */
  const readLive = (): void => {
    liveAt = deps.tick();
    people = deps.people();
    const staffing = deps.buildings.staffing(index.postedTypes);
    jobs = jobRows(index, people, staffing, tradeName, compareLabels());
    homelessIds = homeless(people);
    livingNow = composition(people);
    const nobody = people.length === 0;
    setHidden(empty, !nobody);
    setHidden(who, nobody);
    section.hide(nobody);
    setHidden(viewRow, nobody);
    setHidden(lower.element, nobody);
    jobsTable.update(jobs);
    drawGear();
    showView();
    drawSummary();
  };

  const fitChart = (): void => {
    section.fit(root.clientWidth, root.clientHeight);
    lower.fit();
  };
  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fitChart);
  resize?.observe(root);

  return {
    element: root,
    update(update) {
      latest = update;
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
    forget() {
      people = null;
      jobs = [];
      homelessIds = [];
      livingNow = composition([]);
      lastVacancy.clear();
      liveAt = NEVER_READ;
    },
    onKey(event) {
      return (view === 'gear' ? gearTable : jobsTable).onKey(event);
    },
    dispose() {
      resize?.disconnect();
      section.dispose();
      root.remove();
    },
  };
};
