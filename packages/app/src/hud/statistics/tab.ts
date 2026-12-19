import type { UiCue } from '@open-northland/audio';
import type { ContentSet } from '@open-northland/data';
import {
  type DeathLogEntry,
  type HalfCellNode,
  type PlayerBuildingsView,
  TICKS_PER_SECOND,
} from '@open-northland/sim';
import type { GoodIconPainter } from '@open-northland/ui/parts/good-slot';
import type { BuildingStaffing, LiveBuilding } from './buildings.js';
import type { SeatStatistics, StatisticsRange } from './reads.js';
import type { SeatPerson } from './seat-people.js';

/** Ticks between two reads of the seat's live people and posts while a tab shows them. */
export const LIVE_READ_TICKS = TICKS_PER_SECOND;
/** The tick of a live read not made yet, so the next refresh reads. */
export const NEVER_READ = Number.NEGATIVE_INFINITY;

/** The window's sections in tab order; keys 1 to 5 pick them. */
export const STATISTICS_TABS = ['economy', 'buildings', 'people', 'military', 'dead'] as const;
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

/** The shown seat's buildings of some types, off the latest snapshot; none while the window may not
 *  show that seat. */
export interface SeatBuildings {
  states(types: readonly number[]): readonly LiveBuilding[];
  counts(types: readonly number[]): ReadonlyMap<number, number>;
  staffing(types: readonly number[]): readonly BuildingStaffing[];
  version(): number;
}

/** What every tab is built with: the names, and the window's controls a tab may move. */
export interface StatisticsTabDeps {
  readonly naming: StatisticsNaming;
  readonly content: ContentSet;
  readonly buildings: SeatBuildings;
  /** The game tick of the latest snapshot. */
  readonly tick: () => number;
  /** The shown seat's people in a job, off the tick's HUD model. */
  readonly peopleIn: (jobType: number) => number;
  /** The shown seat's goods held now by type, off the tick's HUD model. */
  readonly liveStock: () => ReadonlyMap<number, number>;
  /** The shown seat's people, read afresh on every call: one walk over them, so a tab asks only while it
   *  shows them. None while the window may not show that seat. */
  readonly people: () => readonly SeatPerson[];
  /** The shown seat's buildings with what each made, read afresh: one walk over its own buildings, so a
   *  tab asks only while it shows them. Null while the window may not show that seat. */
  readonly buildingsReport: () => Promise<PlayerBuildingsView | null>;
  /** Show another tab, such as the dead from a count of them. */
  readonly showTab: (id: StatisticsTabId) => void;
  /** Pick the range every tab shows; the window reads again and updates the tabs. */
  readonly pickRange: (range: StatisticsRange) => void;
  /** Select people or a building as the residents window does: `show` replaces the selection and shows a
   *  single one on the map; without it they join the selection. The window stays open either way. */
  readonly select: (ids: readonly number[], show: boolean) => void;
  /** Other seats as the HUD names and colours them, the colour 0xRRGGBB. */
  readonly seats: {
    readonly name: (player: number) => string;
    readonly colour: (player: number) => number;
  };
  /** The tick the shown seat's lobby peace ended or ends at; null without one. */
  readonly peaceEnd: () => number | null;
  /** Centre the camera on a half-cell node, such as a place of death; the window stays open. */
  readonly centreOn: (at: HalfCellNode) => void;
  /** A dead person's name off his record. */
  readonly deadName: (entry: DeathLogEntry) => string;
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
  /** Once a frame while the tab is shown: live figures the reads do not carry. */
  refresh?(): void;
  /** The window turned to another seat: drop what was read live of the last one. `show` follows with the
   *  new seat's first figures, whether or not the game moves. */
  forget?(): void;
  /** How many problems the tab's caption counts with a warning, such as posts the dead left free; read
   *  once a frame, so it answers from what the tab last drew. */
  alert?(): number;
  /** A key pressed in the window that the window does not take itself (arrows, Enter); true when the
   *  tab took it. Escape always closes the window. */
  onKey?(event: KeyboardEvent): boolean;
  dispose(): void;
}

export type StatisticsTabFactory = (deps: StatisticsTabDeps) => StatisticsTab;
