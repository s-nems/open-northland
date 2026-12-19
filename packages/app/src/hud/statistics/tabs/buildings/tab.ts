import type { ContentSet } from '@open-northland/data';
import { formatMessage, formatNumber, messages } from '@open-northland/i18n';
import { diag } from '@open-northland/platform/log';
import type { PlayerBuildingsView } from '@open-northland/sim';
import { element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { gestureOf } from '../../../dom/residents-window.js';
import { createRangePicker } from '../../range-picker.js';
import { sectionHead } from '../../section-head.js';
import {
  LIVE_READ_TICKS,
  NEVER_READ,
  type StatisticsNaming,
  type StatisticsTab,
  type StatisticsTabFactory,
  type StatisticsUpdate,
} from '../../tab.js';
import { type BuildingGroup, buildingGroups, buildingLines, groupOpens } from './report.js';
import { type BuildingView, createBuildingsTable } from './table.js';
import './buildings.css';

/** The level a building type stands at in its upgrade chain, from one, by the types that upgrade into it. */
function chainLevels(content: Pick<ContentSet, 'buildings'>): ReadonlyMap<number, number> {
  const below = new Map<number, number>();
  for (const building of content.buildings) {
    if (building.upgradeTarget !== undefined) below.set(building.upgradeTarget, building.typeId);
  }
  const levels = new Map<number, number>();
  for (const building of content.buildings) {
    let level = 1;
    const seen = new Set<number>([building.typeId]);
    for (let at = below.get(building.typeId); at !== undefined && !seen.has(at); at = below.get(at)) {
      seen.add(at);
      level += 1;
    }
    levels.set(building.typeId, level);
  }
  return levels;
}

/** Each group's name: the type's own, with its level where another listed type shares the name. */
function groupNames(
  groups: readonly BuildingGroup[],
  naming: StatisticsNaming,
  levels: ReadonlyMap<number, number>,
): ReadonlyMap<number, string> {
  const copy = messages().hud.statisticsBuildings;
  const label = (type: number): string => naming.buildingLabel(type) ?? `#${type}`;
  const uses = new Map<string, number>();
  for (const group of groups) uses.set(label(group.type), (uses.get(label(group.type)) ?? 0) + 1);
  return new Map(
    groups.map((group) => {
      const name = label(group.type);
      const level = levels.get(group.type);
      const shared = (uses.get(name) ?? 0) > 1 && level !== undefined;
      return [group.type, shared ? formatMessage(copy.level, { name, level: formatNumber(level) }) : name];
    }),
  );
}

/** The buildings section: every building of the seat by type, with how many stand and go up, their
 *  staff and what they made over the range; a type opens onto its buildings, each against the best. */
export const createBuildingsTab: StatisticsTabFactory = (deps): StatisticsTab => {
  const copy = messages().hud.statisticsBuildings;
  const levels = chainLevels(deps.content);
  const root = element('div', 'on-stats-tab on-stats-bldg');

  const head = element('div', 'on-stats-section-head');
  const title = sectionHead(copy.title);
  const figures = element('div', 'on-stats-section-head__figures');
  const figure = (label: string, tip: string): HTMLElement => {
    const node = element('span', 'on-stats-figure');
    const caption = element('span', 'on-stats-figure__label');
    write(caption, label);
    const value = element('b', '');
    node.append(caption, value);
    setTip(node, tip);
    figures.append(node);
    return value;
  };
  const sitesFigure = figure(copy.sites, copy.sitesTip);
  const warnFigure = figure(copy.toCheck, copy.toCheckTip);
  const range = createRangePicker(deps.pickRange);
  head.append(title.node, figures, range.element);

  /** The types the player opened, by type. */
  const open = new Set<number>();
  const toggle = (type: number): void => {
    deps.cue('confirm');
    if (!open.delete(type)) open.add(type);
    draw();
  };
  const select = (id: number, event: MouseEvent | KeyboardEvent): void => {
    deps.cue('confirm');
    deps.select([id], !(event instanceof MouseEvent) || gestureOf(event) === 'show');
  };

  const table = createBuildingsTable({
    naming: deps.naming,
    onActivate: ({ line }, event) => {
      if (line.line === 'member') {
        select(line.member.id, event);
        return;
      }
      if (groupOpens(line.group)) {
        toggle(line.group.type);
        return;
      }
      const [only] = line.group.members;
      if (line.group.members.length === 1 && only !== undefined) select(only.id, event);
    },
    onExpand: ({ line }) => toggle(line.group.type),
  });
  table.element.classList.add('on-stats-bldg__table');
  root.append(head, table.element);

  let latest: StatisticsUpdate | null = null;
  let view: PlayerBuildingsView | null = null;
  let liveAt = NEVER_READ;
  let reading = false;
  /** Bumped when the seat changes, so a read in flight for the last seat is dropped. */
  let seatEpoch = 0;

  const draw = (): void => {
    if (latest === null) return;
    range.update(latest.shown, latest.nowTick);
    const groups = view === null ? [] : buildingGroups(view, latest.shown, deps.content);
    const names = groupNames(groups, deps.naming, levels);
    const views: BuildingView[] = buildingLines(groups, open).map((line) => {
      const groupName = names.get(line.group.type) ?? '';
      const name =
        line.line === 'member'
          ? formatMessage(copy.member, { number: formatNumber(line.ordinal) })
          : groupName;
      return { line, name, groupName };
    });
    table.update(views);
    const standing = groups.reduce((sum, group) => sum + group.standing, 0);
    const sites = groups.reduce((sum, group) => sum + group.sites + group.upgrading, 0);
    const marked = groups.reduce(
      (sum, group) => sum + [...group.warnings.values()].reduce((all, count) => all + count, 0),
      0,
    );
    write(title.count, formatNumber(standing));
    write(sitesFigure, formatNumber(sites));
    write(warnFigure, formatNumber(marked));
    setHidden(warnFigure.parentElement ?? warnFigure, marked === 0);
  };

  /** Read the seat's buildings afresh: one walk over its own buildings, answered a frame or more later. */
  const readLive = (): void => {
    liveAt = deps.tick();
    if (reading) return;
    reading = true;
    const epoch = seatEpoch;
    deps
      .buildingsReport()
      .then((next) => {
        if (epoch !== seatEpoch) return;
        view = next;
        draw();
      })
      .catch((error: unknown) => diag.warn('hud', `statistics buildings read: ${String(error)}`))
      .finally(() => {
        reading = false;
        if (epoch !== seatEpoch) liveAt = NEVER_READ;
      });
  };

  return {
    element: root,
    update(update) {
      latest = update;
      draw();
    },
    show() {
      table.thaw();
      readLive();
    },
    refresh() {
      const tick = deps.tick();
      if (tick - liveAt >= LIVE_READ_TICKS || tick < liveAt) readLive();
    },
    forget() {
      seatEpoch += 1;
      view = null;
      liveAt = NEVER_READ;
    },
    onKey: (event) => table.onKey(event),
    dispose() {
      root.remove();
    },
  };
};
