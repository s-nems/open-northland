import type { UiCue } from '@open-northland/audio';
import { formatMessage, formatNumber, messages } from '@open-northland/i18n';
import { diag } from '@open-northland/platform/log';
import type { HudModel } from '@open-northland/render';
import type { DeathLogEntry, HalfCellNode, PlayerBuildingsView } from '@open-northland/sim';
import { GLYPH } from '@open-northland/ui/icons';
import type { ScreenSize } from '@open-northland/ui/layout/nav-beam';
import { SELECTION_PANEL_W } from '@open-northland/ui/layout/regions';
import { button, element, setHidden, setTip, write } from '@open-northland/ui/parts/dom';
import { selectTextTab, type TextTab, textTab, textTabStrip } from '@open-northland/ui/parts/text-tabs';
import { attachTipLayer, type TipChip } from '@open-northland/ui/parts/tip-layer';
import { centralWindowPlacer, createHudWindow } from '@open-northland/ui/window';
import { gestureOf } from '../dom/residents-window.js';
import type { ToolWindow } from '../tool-panel/window-shell.js';
import type { StatisticsBuildings } from './buildings.js';
import { createFilterChips } from './chips.js';
import { createStatisticsHeader, homesOf, livePeople } from './header.js';
import {
  DEFAULT_STATISTICS_RANGE,
  maySeeStatistics,
  readSeatStatistics,
  type SeatStatistics,
  type StatisticsHost,
  type StatisticsRange,
  type StatisticsViewer,
  samplesTaken,
  shownRange,
} from './reads.js';
import type { SeatPerson, StatisticsPeople } from './seat-people.js';
import {
  type SeatBuildings,
  STATISTICS_TABS,
  type StatisticsNaming,
  type StatisticsTab,
  type StatisticsTabFactory,
  type StatisticsTabId,
  type StatisticsUpdate,
} from './tab.js';
import { createBuildingsTab } from './tabs/buildings/tab.js';
import { createDeadTab } from './tabs/dead/tab.js';
import { createEconomyTab } from './tabs/economy/tab.js';
import { createMilitaryTab } from './tabs/military/tab.js';
import { createPeopleTab } from './tabs/people/tab.js';
import './statistics.css';

/** Design px of the window's widest and narrowest width, and the height every tab shares, cut to the
 *  region's. */
const STATISTICS_WINDOW_MAX_W = 992;
const STATISTICS_WINDOW_MIN_W = 720;
const STATISTICS_WINDOW_H = 900;
/** Design px of the window's top: higher than other central windows, still clear of the top bar, so
 *  its tables keep more rows on a short screen. */
const STATISTICS_WINDOW_TOP = 66;

/** The window's one width for a screen: centred, it leaves the selection panel's strip free on either
 *  side, so what a row selects shows beside it; a narrow screen keeps a usable width over that strip. */
export function statisticsWindowWidth(screen: ScreenSize): number {
  const clear = screen.width - 2 * SELECTION_PANEL_W;
  return Math.min(STATISTICS_WINDOW_MAX_W, screen.width, Math.max(STATISTICS_WINDOW_MIN_W, clear));
}
/** Ms between two reads a death asks for, so a battle's deaths do not read every frame. */
const DEATH_READ_GAP_MS = 1000;
/** Ms a failed read waits before it is asked again, so a host that keeps failing is not asked every frame. */
const READ_RETRY_MS = 1000;
/** Ms between two live checks of the shown tab: its reads are paced in game ticks, which a fast game
 *  passes every frame. */
const TAB_REFRESH_MS = 250;
/** Px of the strip left of the open window under which what a row shows on the map is centred on the
 *  screen instead of in that strip. */
const LEAST_FREE_STRIP_PX = 120;

const TAB_FACTORIES: Readonly<Record<StatisticsTabId, StatisticsTabFactory>> = {
  economy: createEconomyTab,
  buildings: createBuildingsTab,
  people: createPeopleTab,
  military: createMilitaryTab,
  dead: createDeadTab,
};

/** What the window reads the session through. */
export interface StatisticsSeam {
  readonly host: StatisticsHost;
  readonly viewer: () => StatisticsViewer;
  /** The game tick of the latest snapshot. */
  readonly tick: () => number;
  /** Whose statistics these are, while the viewer does not play that seat (a spectator, a replay);
   *  null while it does. */
  readonly watchedName: () => string | null;
  /** The seat's grown men without a trade, read when the idle figure is pressed. */
  readonly idle: () => readonly number[];
  /** The unit controls' selection. */
  readonly selection: () => ReadonlySet<number>;
  /** Select `ids`: `show` replaces the selection and shows a single one on the map, at `at` on the screen
   *  (client px) or else centred; without it they join the selection. */
  readonly onSelect: (ids: readonly number[], show: boolean, at: ScreenPoint | null) => void;
  /** Any seat's buildings; the window asks only for the seat it may show. */
  readonly buildings: StatisticsBuildings;
  /** Any seat's people; the window asks only for the seat it may show. */
  readonly people: StatisticsPeople;
  /** A seat's name as the HUD writes it: the player's nick, the map's seat name, or the numbered seat. */
  readonly seatName: (player: number) => string;
  /** A seat's colour, 0xRRGGBB. */
  readonly seatColour: (player: number) => number;
  /** The tick `seat`'s lobby peace ended or ends at; null for a seat outside one. */
  readonly peaceEnd: (seat: number) => number | null;
  /** Move the camera so a half-cell node lies at `on` on the screen (client px), or centre it. */
  readonly centreOn: (at: HalfCellNode, on: ScreenPoint | null) => void;
  /** A dead person's name off his record. */
  readonly deadName: (entry: DeathLogEntry) => string;
  /** The match result, every player's summary in it, once it has been shown; absent in a game that
   *  keeps none. */
  readonly result?: { readonly shown: () => boolean; readonly open: () => void };
  /** A spectator's seats to watch, and the switch to one; absent for a viewer who plays a seat. */
  readonly watchable?: { readonly seats: () => readonly number[]; readonly watch: (seat: number) => void };
}

/** A point on the screen in client px. */
export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

export interface StatisticsWindowDeps {
  readonly plane: HTMLElement;
  /** The head's painted icon markup. */
  readonly art: string;
  readonly naming: StatisticsNaming;
  readonly seam: StatisticsSeam;
  /** The chip the window's tooltips show in. */
  readonly tooltip: TipChip;
  readonly cue: (cue: UiCue) => void;
  /** A tab's factory in place of the shipped one. */
  readonly tabs?: Partial<Record<StatisticsTabId, StatisticsTabFactory>>;
}

/** The statistics window: five sections of one seat's statistics over a header of live figures. */
export interface StatisticsWindow extends ToolWindow {
  /** The tick's figures: the header's people, drawn only while the window is open. */
  update(model: HudModel): void;
  /** Once a frame: place an open window and read again when a new sample, tab or range asks for it. */
  refresh(): void;
  onDismiss(listener: () => void): void;
  dispose(): void;
}

/** Key `1` picks the first tab. */
const FIRST_TAB_KEY = 1;

export function createStatisticsWindow(deps: StatisticsWindowDeps): StatisticsWindow {
  const copy = messages().hud.statisticsWindow;
  const { seam } = deps;
  const window = createHudWindow(deps.plane, {
    title: messages().hud.statistics,
    subtitle: '',
    art: deps.art,
    closeLabel: messages().hud.shell.close,
    width: STATISTICS_WINDOW_MAX_W,
    compact: true,
  });
  window.element.classList.add('on-window--statistics');
  window.element.tabIndex = -1;
  window.body.classList.add('on-window__body--column');
  const subtitle = window.element.querySelector<HTMLElement>('.on-window__subtitle');
  const tips = attachTipLayer(window.element, deps.tooltip);

  let tabId: StatisticsTabId = 'economy';
  let range: StatisticsRange = DEFAULT_STATISTICS_RANGE;
  let latest: SeatStatistics | null = null;
  let latestUpdate: StatisticsUpdate | null = null;

  const strip = textTabStrip();
  strip.setAttribute('aria-label', copy.tabsLabel);
  const tabButtons = new Map<StatisticsTabId, TextTab>();
  for (const [index, id] of STATISTICS_TABS.entries()) {
    const tab = textTab(copy.tabs[id]);
    setTip(tab.button, formatMessage(copy.tabKey, { key: index + FIRST_TAB_KEY }));
    tab.button.addEventListener('click', () => {
      deps.cue('confirm');
      showTab(id);
    });
    tabButtons.set(id, tab);
    strip.append(tab.button);
  }

  const header = createStatisticsHeader({
    onIdle: (event) => {
      const ids = seam.idle();
      if (ids.length === 0) {
        deps.cue('fail');
        return;
      }
      deps.cue('confirm');
      if (gestureOf(event) === 'show') seam.onSelect(ids, true, mapFocus());
      else seam.onSelect([...new Set([...seam.selection(), ...ids])], false, null);
    },
    onSoldiers: () => {
      deps.cue('confirm');
      showTab('military');
    },
    onHomes: () => {
      deps.cue('confirm');
      showTab('people');
    },
  });

  const titleBar = window.element.querySelector('.on-window__head');
  titleBar?.insertBefore(header.element, titleBar.querySelector('.on-window__close'));

  const summary = button('on-stats-result', GLYPH.banner);
  const summaryWords = element('span', '');
  write(summaryWords, copy.summary);
  summary.append(summaryWords);
  setTip(summary, copy.summaryTip);
  summary.hidden = true;
  summary.addEventListener('click', () => {
    deps.cue('confirm');
    seam.result?.open();
  });
  strip.append(summary);

  const sheet = element('div', 'on-parchment on-stats-sheet');
  const loading = element('p', 'on-stats-empty on-stats-loading');
  write(loading, copy.loading);
  const seatPicker = createFilterChips<number>(copy.pickSeatLabel, (seat) => {
    deps.cue('confirm');
    seam.watchable?.watch(seat);
  });
  seatPicker.element.classList.add('on-stats-seats');
  setHidden(seatPicker.element, true);
  sheet.append(loading, seatPicker.element);
  window.body.append(strip, sheet);

  const placeWindow = centralWindowPlacer(window, deps.plane, statisticsWindowWidth, {
    centred: true,
    height: STATISTICS_WINDOW_H,
    top: STATISTICS_WINDOW_TOP,
  });

  let tabRefreshedAt = Number.NEGATIVE_INFINITY;

  /** Where on the screen what a row shows on the map should land: the middle of the strip left of the
   *  window, clear of the selection panel on the right; null centres it, the strip being too narrow. */
  const mapFocus = (): ScreenPoint | null => {
    if (!window.isOpen()) return null;
    const box = window.element.getBoundingClientRect();
    const plane = deps.plane.getBoundingClientRect();
    const strip = box.left - plane.left;
    if (strip < LEAST_FREE_STRIP_PX) return null;
    return { x: plane.left + strip / 2, y: plane.top + plane.height / 2 };
  };

  /** The seat the latest read is of, while the viewer may still see it. */
  const shownSeat = (): number | null => {
    const seat = latest?.seat;
    return seat !== undefined && maySeeStatistics(seam.viewer(), seat) ? seat : null;
  };
  const NO_COUNTS: ReadonlyMap<number, number> = new Map();
  /** The live stock by good, made once per HUD model. */
  let stockOf: { readonly model: HudModel; readonly stock: ReadonlyMap<number, number> } | null = null;
  const NO_PEOPLE: readonly SeatPerson[] = [];
  const buildings: SeatBuildings = {
    states: (types) => {
      const seat = shownSeat();
      return seat === null ? [] : seam.buildings.states(seat, types);
    },
    counts: (types) => {
      const seat = shownSeat();
      return seat === null ? NO_COUNTS : seam.buildings.counts(seat, types);
    },
    staffing: (types) => {
      const seat = shownSeat();
      return seat === null ? [] : seam.buildings.staffing(seat, types);
    },
    version: () => seam.buildings.version(),
  };

  const tabDeps = {
    naming: deps.naming,
    content: seam.host.content,
    buildings,
    tick: seam.tick,
    liveStock: (): ReadonlyMap<number, number> => {
      const model = headerModel ?? lastModel;
      if (model === null || shownSeat() === null) return NO_COUNTS;
      if (stockOf?.model !== model) {
        stockOf = { model, stock: new Map(model.stocks.map((s) => [s.goodType, s.amount])) };
      }
      return stockOf.stock;
    },
    peopleIn: (jobType: number): number => {
      if (headerModel === null || shownSeat() === null) return 0;
      return headerModel.jobs.reduce((sum, job) => (job.jobType === jobType ? sum + job.count : sum), 0);
    },
    people: (): readonly SeatPerson[] => {
      const seat = shownSeat();
      return seat === null ? NO_PEOPLE : seam.people.people(seat);
    },
    buildingsReport: async (): Promise<PlayerBuildingsView | null> => {
      const seat = shownSeat();
      if (seat === null) return null;
      const view = await seam.host.playerBuildings(seat);
      // The viewer may have switched seats while the read was in flight.
      return shownSeat() === view.player ? view : null;
    },
    showTab: (id: StatisticsTabId) => {
      deps.cue('confirm');
      showTab(id);
    },
    pickRange: (next: StatisticsRange) => {
      deps.cue('confirm');
      range = next;
    },
    select: (ids: readonly number[], show: boolean) => {
      seam.onSelect(show ? ids : [...new Set([...seam.selection(), ...ids])], show, mapFocus());
    },
    seats: { name: seam.seatName, colour: seam.seatColour },
    peaceEnd: (): number | null => {
      const seat = shownSeat();
      return seat === null ? null : seam.peaceEnd(seat);
    },
    centreOn: (at: HalfCellNode) => seam.centreOn(at, mapFocus()),
    deadName: seam.deadName,
    cue: deps.cue,
  };
  const build = (id: StatisticsTabId): StatisticsTab => (deps.tabs?.[id] ?? TAB_FACTORIES[id])(tabDeps);
  const tabs: Readonly<Record<StatisticsTabId, StatisticsTab>> = {
    economy: build('economy'),
    buildings: build('buildings'),
    people: build('people'),
    military: build('military'),
    dead: build('dead'),
  };
  for (const id of STATISTICS_TABS) {
    tabs[id].element.hidden = true;
    sheet.append(tabs[id].element);
  }

  let headerPeople = { population: 0, idle: 0, soldiers: 0 };
  let headerModel: HudModel | null = null;
  /** The tick's model, kept while the window is shut so it opens on live figures. */
  let lastModel: HudModel | null = null;
  /** Bumped on every open and tab switch, each of which reads afresh. */
  let generation = 0;
  /** The read the shown figures answer, or the one in flight. */
  let readKey = '';
  let reading = false;
  /** The seat the window shows; a spectator switching seats reads the new one afresh. */
  let shownViewerSeat: number | null | undefined;
  /** Falls of the population seen while open, each likely a death; and the count the last read saw. */
  let falls = 0;
  let fallsRead = 0;
  let lastReadAt = Number.NEGATIVE_INFINITY;
  /** The time (`performance.now`) a failed read may be asked again from. */
  let retryFrom = Number.NEGATIVE_INFINITY;

  /** Keys reach the window, not the map, while its shown table holds the focus. */
  const focusShown = (): void => {
    const grid = [...tabs[tabId].element.querySelectorAll<HTMLElement>('.on-grid')].find(
      (node) => node.offsetParent !== null,
    );
    (grid ?? window.element).focus({ preventScroll: true });
  };

  const showTab = (id: StatisticsTabId): void => {
    tabId = id;
    for (const [other, tab] of tabButtons) selectTextTab(tab, other === id);
    for (const other of STATISTICS_TABS) setHidden(tabs[other].element, other !== id || latest === null);
    tabs[id].show?.();
    if (latestUpdate !== null) tabs[id].update(latestUpdate);
    generation += 1;
    placeWindow();
    focusShown();
  };

  /** The dead tab's caption counts the posts the dead left free, with the warning glyph. */
  const writeAlerts = (): void => {
    for (const id of STATISTICS_TABS) {
      const tab = tabButtons.get(id);
      const count = tabs[id].alert?.() ?? 0;
      if (tab === undefined || tab.count.dataset.count === String(count)) continue;
      tab.count.dataset.count = String(count);
      tab.count.innerHTML = count > 0 ? GLYPH.warning : '';
      if (count > 0) tab.count.append(formatNumber(count));
      tab.count.classList.toggle('on-stats-alert', count > 0);
      setTip(
        tab.button,
        count > 0
          ? `${formatMessage(copy.tabKey, { key: STATISTICS_TABS.indexOf(id) + FIRST_TAB_KEY })}\n${formatMessage(copy.vacatedAlert, { count })}`
          : formatMessage(copy.tabKey, { key: STATISTICS_TABS.indexOf(id) + FIRST_TAB_KEY }),
      );
    }
  };

  const apply = (update: StatisticsUpdate): void => {
    const first = latest === null;
    latest = update.stats;
    latestUpdate = update;
    setHidden(loading, true);
    setHidden(seatPicker.element, true);
    if (first) {
      setHidden(tabs[tabId].element, false);
      // The seat's live figures are readable only now, and a paused game would not ask again.
      tabs[tabId].show?.();
    }
    for (const id of STATISTICS_TABS) tabs[id].update(update);
    header.update({ ...headerPeople, homes: homesOf(update.stats) });
    writeSubtitle();
    writeAlerts();
    placeWindow();
    if (first && document.activeElement === window.element) focusShown();
  };

  /** Forget the shown seat's figures: the viewer switched to another seat, or to none. */
  const forgetSeat = (seat: number | null): void => {
    shownViewerSeat = seat;
    latest = null;
    latestUpdate = null;
    readKey = '';
    generation += 1;
    for (const id of STATISTICS_TABS) {
      setHidden(tabs[id].element, true);
      tabs[id].forget?.();
    }
    write(loading, seat === null ? copy.pickSeat : copy.loading);
    setHidden(loading, false);
    writeSeatPicker();
    setHidden(header.element, seat === null);
    writeSubtitle();
  };

  /** A spectator watching no seat picks one here, as in the top bar's list. */
  const writeSeatPicker = (): void => {
    const seats = shownViewerSeat === null ? (seam.watchable?.seats() ?? []) : [];
    setHidden(seatPicker.element, seats.length === 0);
    if (seats.length === 0) return;
    seatPicker.update(
      seats.map((seat) => ({ key: seat, label: seam.seatName(seat), colour: seam.seatColour(seat) })),
      -1,
    );
  };

  /** The read the window wants now, or null for a seat it may not read. */
  const wanted = (): {
    readonly key: string;
    readonly seat: number;
    readonly shown: StatisticsRange;
    readonly tick: number;
  } | null => {
    const viewer = seam.viewer();
    if (viewer.seat === null) return null;
    const tick = seam.tick();
    const shown = shownRange(range, tick);
    // A death shows within a second instead of waiting for the next sample.
    const deaths =
      falls !== fallsRead && performance.now() - lastReadAt >= DEATH_READ_GAP_MS ? falls : fallsRead;
    return {
      key: `${viewer.seat}|${range}|${shown}|${samplesTaken(tick)}|${generation}|${deaths}`,
      seat: viewer.seat,
      shown,
      tick,
    };
  };

  const readIfWanted = (): void => {
    if (reading || !window.isOpen() || performance.now() < retryFrom) return;
    const want = wanted();
    if (want === null || want.key === readKey) return;
    reading = true;
    readKey = want.key;
    fallsRead = falls;
    lastReadAt = performance.now();
    const chosen = range;
    readSeatStatistics(seam.host, seam.viewer(), want.seat, want.shown, want.tick)
      .then((stats) => {
        if (stats === null || stats.seat !== shownViewerSeat) {
          // Nothing was drawn for this key, so the next frame asks again.
          readKey = '';
          return;
        }
        apply({ stats, range: chosen, shown: want.shown, nowTick: want.tick });
      })
      .catch((error: unknown) => {
        diag.warn('hud', `statistics read: ${String(error)}`);
        readKey = '';
        retryFrom = performance.now() + READ_RETRY_MS;
      })
      .finally(() => {
        reading = false;
      });
  };

  const writeSubtitle = (): void => {
    if (subtitle === null) return;
    const name = seam.watchedName();
    write(subtitle, name === null ? '' : formatMessage(copy.watching, { name }));
    setHidden(subtitle, name === null);
  };

  const writeLive = (model: HudModel): void => {
    headerModel = model;
    headerPeople = livePeople(model);
    header.update({ ...headerPeople, homes: latest === null ? null : homesOf(latest) });
  };

  /** Follow the viewer's seat: a spectator switching seats, or to none, reads afresh. */
  const followSeat = (): void => {
    const seat = seam.viewer().seat;
    if (seat !== shownViewerSeat) forgetSeat(seat);
  };

  const open = (): void => {
    window.open();
    followSeat();
    writeSubtitle();
    if (lastModel !== null) writeLive(lastModel);
    setHidden(summary, seam.result?.shown() !== true);
    showTab(tabId);
    readIfWanted();
  };

  window.element.addEventListener('keydown', (event) => {
    if (event.target instanceof HTMLInputElement || event.ctrlKey || event.metaKey || event.altKey) return;
    // A focused button presses itself.
    if (event.target instanceof HTMLButtonElement && (event.key === 'Enter' || event.key === ' ')) return;
    const index = Number(event.key) - FIRST_TAB_KEY;
    const picked = Number.isInteger(index) ? STATISTICS_TABS[index] : undefined;
    if (picked !== undefined) {
      showTab(picked);
    } else if (event.key === 'Escape' || tabs[tabId].onKey?.(event) !== true) return;
    event.preventDefault();
    event.stopPropagation();
  });

  const close = (): void => {
    tips.hide();
    window.close();
  };

  return {
    isOpen: window.isOpen,
    toggle: () => (window.isOpen() ? close() : open()),
    close,
    update: (model) => {
      lastModel = model;
      if (!window.isOpen() || model === headerModel) return;
      if (headerModel !== null && model.population < headerModel.population) falls += 1;
      writeLive(model);
    },
    refresh: () => {
      if (!window.isOpen()) return;
      followSeat();
      placeWindow();
      if (latest !== null) {
        const now = performance.now();
        if (now - tabRefreshedAt >= TAB_REFRESH_MS) {
          tabRefreshedAt = now;
          tabs[tabId].refresh?.();
        }
        writeAlerts();
      }
      setHidden(summary, seam.result?.shown() !== true);
      tips.refresh();
      readIfWanted();
    },
    onDismiss: window.onDismiss,
    dispose: () => {
      tips.dispose();
      for (const id of STATISTICS_TABS) tabs[id].dispose();
      window.dispose();
    },
  };
}
