import { formatNumber, messages } from '@open-northland/i18n';
import { element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { gestureOf } from '../../../dom/residents-window.js';
import type { StatChartData } from '../../chart/stat-chart.js';
import { createChartSection } from '../../chart-section.js';
import { ROUND_CELL_CLASS } from '../../round-cell.js';
import { createScrollColumn } from '../../scroll-column.js';
import type { SeatPerson } from '../../seat-people.js';
import { sectionHead } from '../../section-head.js';
import {
  LIVE_READ_TICKS,
  type StatisticsTab,
  type StatisticsTabFactory,
  type StatisticsUpdate,
} from '../../tab.js';
import { type ArmySummary, armyRows, armySummary, noArmy } from './army.js';
import { type ArmyLine, armyLines, createArmyTable } from './army-table.js';
import { ALL_OPPONENTS, hadFights, killRows, type OpponentFilter, opponentsOf, razedTypes } from './kills.js';
import { createKillsTable, killLines } from './kills-table.js';
import { kitGroups, kitLines } from './kit-groups.js';
import { createOpponentPicker } from './opponent-filter.js';
import './military.css';

/** The fights chart's share of the tab's height. */
const FIGHTS_CHART_SHARE = 0.26;
/** The summary line's figures; the soldiers now stand in the window's head. */
const SUMMARY_FIGURES = ['trained', 'lost', 'killed', 'razed'] as const;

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

/** The military section: the summary of the seat's war, the fights over time, its army by weapon and
 *  armour with their fight experience, and the enemies it killed. */
export const createMilitaryTab: StatisticsTabFactory = (deps): StatisticsTab => {
  const copy = messages().hud.statisticsMilitary;
  const root = element('div', 'on-stats-tab on-stats-mil');

  const summary = element('p', 'on-stats-figures');
  const figures = Object.fromEntries(
    SUMMARY_FIGURES.map((id) => {
      const node = element('span', 'on-stats-figure');
      const caption = element('span', 'on-stats-figure__label');
      write(caption, copy.figures[id]);
      const value = element('b', '');
      node.append(caption, value);
      setTip(node, copy.figureTips[id]);
      summary.append(node);
      return [id, value];
    }),
  ) as Record<(typeof SUMMARY_FIGURES)[number], HTMLElement>;

  const column = createScrollColumn('on-stats-mil__body');
  const body = column.element;

  /** The weapon groups the player opened in either table, by key. */
  const open = new Set<string>();
  const toggle = (key: string): void => {
    deps.cue('confirm');
    if (!open.delete(key)) open.add(key);
    drawArmy();
    drawKills();
  };

  const army = sectionHead(copy.army);
  const noArmyNote = element('p', 'on-stats-empty');
  write(noArmyNote, copy.noArmy);
  const armyTable = createArmyTable({
    naming: deps.naming,
    onActivate: ({ line, own }: ArmyLine, event) => {
      const onButton =
        event.target instanceof Element && event.target.closest(`.${ROUND_CELL_CLASS}`) !== null;
      if (line.line === 'group' && line.opens && onButton) {
        toggle(line.key);
        return;
      }
      if (own.alive.length === 0) return;
      deps.cue('confirm');
      deps.select(own.alive, !(event instanceof MouseEvent) || gestureOf(event) === 'show');
    },
  });

  const fights = createChartSection({
    title: copy.fights,
    chart: { kind: 'bars', flat: copy.noFightsInRange },
    share: FIGHTS_CHART_SHARE,
    pickRange: deps.pickRange,
  });
  const noFightsNote = element('p', 'on-stats-empty');
  write(noFightsNote, copy.noFights);

  const kills = sectionHead(copy.kills);
  let filter: OpponentFilter = ALL_OPPONENTS;
  const opponents = createOpponentPicker(deps.seats, (next) => {
    deps.cue('confirm');
    filter = next;
    killsTable.thaw();
    drawKills();
  });
  const killsTable = createKillsTable(deps.naming, ({ line }) => {
    if (line.line === 'group' && line.opens) toggle(line.key);
  });
  killsTable.element.classList.add('on-stats-mil__kills');
  const razed = element('p', 'on-stats-mil__razed');

  body.append(army.node, armyTable.element, kills.node, opponents.element, killsTable.element, razed);
  root.append(summary, fights.head, noFightsNote, fights.chart, noArmyNote, body);

  let latest: StatisticsUpdate | null = null;
  let people: readonly SeatPerson[] = [];
  let liveAt = -1;

  const drawArmy = (): void => {
    if (latest === null) return;
    const { combat } = latest.stats;
    const rows = armyRows(people, combat.losses);
    const figuresNow: ArmySummary = armySummary(rows, combat, latest.stats.ledger);
    for (const id of SUMMARY_FIGURES) write(figures[id], formatNumber(figuresNow[id]));
    write(army.count, formatNumber(figuresNow.now));
    const none = noArmy(figuresNow);
    setHidden(noArmyNote, !none);
    setHidden(army.node, none);
    setHidden(armyTable.element, none || rows.length === 0);
    armyTable.update(armyLines(deps.naming, kitLines(kitGroups(rows), open)));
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
    // A section with nothing under it is left out, its zero count with it.
    setHidden(kills.node, all.length === 0);
    setHidden(opponents.element, all.length === 0);
    opponents.update(all, filter);
    setHidden(killsTable.element, rows.length === 0);
    killsTable.update(killLines(deps.naming, kitLines(kitGroups(rows), open)));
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
    fights.hide(!fought);
  };

  const readLive = (): void => {
    liveAt = deps.tick();
    people = deps.people();
    drawArmy();
  };

  const fitChart = (): void => {
    fights.fit(root.clientWidth, root.clientHeight);
    column.fit();
  };
  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fitChart);
  resize?.observe(root);

  return {
    element: root,
    update(update) {
      latest = update;
      fights.update(fightsChartData(update, deps.peaceEnd()), update.shown, update.nowTick);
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
      const active = document.activeElement;
      const table = active !== null && killsTable.element.contains(active) ? killsTable : armyTable;
      return table.onKey(event);
    },
    dispose() {
      resize?.disconnect();
      fights.dispose();
      root.remove();
    },
  };
};
