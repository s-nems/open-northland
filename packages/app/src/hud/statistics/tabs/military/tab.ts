import { formatNumber, messages } from '@open-northland/i18n';
import { element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { gestureOf } from '../../../dom/residents-window.js';
import type { StatChartData } from '../../chart/stat-chart.js';
import { createFittedChart, SHEET_CHART_W } from '../../fitted-chart.js';
import { createRangePicker } from '../../range-picker.js';
import type { SeatPerson } from '../../seat-people.js';
import { sectionHead } from '../../section-head.js';
import {
  LIVE_READ_TICKS,
  type StatisticsTab,
  type StatisticsTabFactory,
  type StatisticsUpdate,
} from '../../tab.js';
import { type ArmySummary, armyRows, armySummary, noArmy } from './army.js';
import { type ArmyLine, createArmyTable } from './army-table.js';
import { ALL_OPPONENTS, hadFights, killRows, type OpponentFilter, opponentsOf, razedTypes } from './kills.js';
import { createKillsTable, type KillLine } from './kills-table.js';
import { kitName } from './kit.js';
import { createOpponentPicker } from './opponent-filter.js';
import './military.css';

/** Design px of the fights chart's height. */
const FIGHTS_CHART_H = 130;

/** The history totals the fights chart draws, each a cumulative counter it draws the growth of per bar:
 *  up the enemy soldiers killed, down the seat's own soldiers who died. */
export const FIGHT_TOTALS = { kills: 'enemySoldiersKilled', losses: 'soldiersDied' } as const;

/** The fights chart's data: kills up, deaths down, and the end of the seat's peace when it has one. */
export function fightsChartData(update: StatisticsUpdate, peaceEnd: number | null): StatChartData {
  const copy = messages().hud.statisticsMilitary;
  const { history } = update.stats;
  return {
    ticks: history.ticks,
    series: [
      { id: 'kills', label: copy.fightKills, values: history.totals[FIGHT_TOTALS.kills] },
      { id: 'losses', label: copy.fightLosses, values: history.totals[FIGHT_TOTALS.losses], down: true },
    ],
    nowTick: update.nowTick,
    rangeMinutes: update.shown,
    ...(peaceEnd === null ? {} : { markers: [{ tick: peaceEnd, kind: 'peace', label: copy.peaceEnd }] }),
  };
}

/** The military section: the summary of the seat's war, its army by kit, the fights over time and the
 *  enemies it killed. */
export const createMilitaryTab: StatisticsTabFactory = (deps): StatisticsTab => {
  const copy = messages().hud.statisticsMilitary;
  const windowCopy = messages().hud.statisticsWindow;
  const root = element('div', 'on-stats-tab on-stats-mil');

  const summary = element('p', 'on-stats-mil__summary');
  const figures = Object.fromEntries(
    (['now', 'trained', 'lost', 'killed', 'razed'] as const).map((id) => {
      const node = element('span', 'on-stats-mil__figure');
      const caption = element('span', 'on-stats-mil__label');
      write(caption, copy.figures[id]);
      const value = element('b', '');
      node.append(caption, value);
      setTip(node, copy.figureTips[id]);
      summary.append(node);
      return [id, value];
    }),
  ) as Record<keyof ArmySummary, HTMLElement>;

  const body = element('div', 'on-stats-mil__body');

  const army = sectionHead(copy.army);
  const noArmyNote = element('p', 'on-stats-empty');
  write(noArmyNote, copy.noArmy);
  const armyTable = createArmyTable({
    naming: deps.naming,
    onActivate: (line: ArmyLine, event) => {
      if (line.row.alive.length === 0) return;
      deps.cue('confirm');
      deps.select(line.row.alive, !(event instanceof MouseEvent) || gestureOf(event) === 'show');
    },
  });

  const fightsHead = element('div', 'on-stats-section-head');
  const fightsTitle = element('h4', 'on-stats-title');
  write(fightsTitle, copy.fights);
  const range = createRangePicker(deps.pickRange);
  fightsHead.append(fightsTitle, range.element);
  const noFightsNote = element('p', 'on-stats-empty');
  write(noFightsNote, copy.noFights);
  const chart = createFittedChart(
    { kind: 'bars', label: copy.fights, empty: windowCopy.chartWaiting },
    SHEET_CHART_W,
    FIGHTS_CHART_H,
  );

  const kills = sectionHead(copy.kills);
  let filter: OpponentFilter = ALL_OPPONENTS;
  const opponents = createOpponentPicker(deps.seats, (next) => {
    deps.cue('confirm');
    filter = next;
    killsTable.thaw();
    drawKills();
  });
  const killsTable = createKillsTable(deps.naming);
  killsTable.element.classList.add('on-stats-mil__kills');
  const razed = element('p', 'on-stats-mil__razed');

  body.append(
    army.node,
    noArmyNote,
    armyTable.element,
    fightsHead,
    noFightsNote,
    chart.element,
    kills.node,
    opponents.element,
    killsTable.element,
    razed,
  );
  root.append(summary, body);

  let latest: StatisticsUpdate | null = null;
  let people: readonly SeatPerson[] = [];
  let liveAt = -1;

  const drawArmy = (): void => {
    if (latest === null) return;
    const { combat } = latest.stats;
    const rows = armyRows(people, combat.losses);
    const figuresNow = armySummary(rows, combat);
    for (const [id, value] of Object.entries(figuresNow) as [keyof ArmySummary, number][]) {
      write(figures[id], formatNumber(value));
    }
    write(army.count, formatNumber(figuresNow.now));
    const none = noArmy(figuresNow);
    setHidden(noArmyNote, !none);
    setHidden(armyTable.element, none || rows.length === 0);
    const lines: ArmyLine[] = rows.map((row) => ({ row, name: kitName(deps.naming, row.kind, row) }));
    armyTable.update(lines);
  };

  const drawKills = (): void => {
    if (latest === null) return;
    const { combat } = latest.stats;
    const fought = hadFights(combat);
    const all = opponentsOf(combat);
    if (filter !== ALL_OPPONENTS && !all.some((opponent) => opponent.owner === filter))
      filter = ALL_OPPONENTS;
    const rows = killRows(combat, filter);
    const total = killRows(combat, ALL_OPPONENTS).reduce((sum, row) => sum + row.killed, 0);
    write(kills.count, formatNumber(total));
    setHidden(opponents.element, all.length === 0);
    opponents.update(all, filter);
    setHidden(killsTable.element, rows.length === 0);
    const lines: KillLine[] = rows.map((row) => ({ row, name: kitName(deps.naming, row.kind, row) }));
    killsTable.update(lines);
    const types = razedTypes(combat, filter);
    setHidden(razed, types.length === 0);
    write(
      razed,
      [
        copy.razed,
        types
          .map(({ type, count }) => `${deps.naming.buildingLabel(type) ?? `#${type}`} ${formatNumber(count)}`)
          .join(' · '),
      ].join(' '),
    );
    setHidden(noFightsNote, fought);
    setHidden(chart.element, !fought);
  };

  const readLive = (): void => {
    liveAt = deps.tick();
    people = deps.people();
    drawArmy();
  };

  const fitChart = (): void => {
    chart.fit(Math.round(body.clientWidth), FIGHTS_CHART_H);
  };
  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fitChart);
  resize?.observe(body);

  return {
    element: root,
    update(update) {
      latest = update;
      range.update(update.shown, update.nowTick);
      chart.update(fightsChartData(update, deps.peaceEnd()));
      drawArmy();
      drawKills();
    },
    show() {
      armyTable.thaw();
      killsTable.thaw();
      readLive();
    },
    refresh() {
      const tick = deps.tick();
      if (tick - liveAt >= LIVE_READ_TICKS || tick < liveAt) readLive();
    },
    onKey(event) {
      if (event.key === 'Escape' || event.target instanceof HTMLButtonElement) return false;
      const active = document.activeElement;
      const table = active !== null && killsTable.element.contains(active) ? killsTable : armyTable;
      return table.onKey(event);
    },
    dispose() {
      resize?.disconnect();
      chart.dispose();
      root.remove();
    },
  };
};
