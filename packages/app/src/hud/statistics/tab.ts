import type { UiCue } from '@open-northland/audio';
import type { GoodIconPainter } from '@open-northland/ui/parts/good-slot';
import type { SeatStatistics, StatisticsRange } from './reads.js';

/** The window's sections in tab order; keys 1 to 4 pick them. */
export const STATISTICS_TABS = ['economy', 'people', 'military', 'dead'] as const;
export type StatisticsTabId = (typeof STATISTICS_TABS)[number];

/** The names a tab writes: content ids to the reader's words. Undefined for an id no catalog names. */
export interface StatisticsNaming {
  readonly jobLabel: (jobType: number) => string | undefined;
  readonly goodLabel: (goodType: number) => string | undefined;
  readonly buildingLabel: (buildingType: number) => string | undefined;
  /** A good type's content id, which good icons are painted by. */
  readonly goodIdOf: (goodType: number) => string | undefined;
  /** Paints a good's icon; absent, a tab shows names alone. */
  readonly paintGood?: GoodIconPainter;
}

/** What every tab is built with: the names, and the window's controls a tab may move. */
export interface StatisticsTabDeps {
  readonly naming: StatisticsNaming;
  /** Pick the range every tab shows; the window reads again and updates the tabs. */
  readonly pickRange: (range: StatisticsRange) => void;
  /** Lay the window out again after a change only the tab knows, such as a good panel opening. */
  readonly relayout: () => void;
  /** Select people as the residents window does: `show` replaces the selection, shows a single one on
   *  the map and closes the window; without it the people join the selection and the window stays. */
  readonly select: (ids: readonly number[], show: boolean) => void;
  readonly cue: (cue: UiCue) => void;
}

/** One read's figures, handed to every tab. */
export interface StatisticsUpdate {
  readonly stats: SeatStatistics;
  /** The range the player chose; `shown` is the one in effect while the game is shorter. */
  readonly range: StatisticsRange;
  readonly shown: StatisticsRange;
  /** The game tick the read was made at. */
  readonly nowTick: number;
}

/** One section of the statistics window. The window owns the frame, the header and the reads; a tab
 *  draws only from the update it is handed. */
export interface StatisticsTab {
  readonly element: HTMLElement;
  update(update: StatisticsUpdate): void;
  /** The tab came into view, on a tab switch or the window opening: frozen row orders sort afresh. An
   *  update follows at once. */
  show?(): void;
  /** The tab wants the wide layout now (a good's panel beside the list). */
  wantsWide?(): boolean;
  /** A key pressed in the window that the window does not take itself (arrows, Enter, Escape); true
   *  when the tab took it. Escape the tab does not take closes the window. */
  onKey?(event: KeyboardEvent): boolean;
  dispose(): void;
}

export type StatisticsTabFactory = (deps: StatisticsTabDeps) => StatisticsTab;
