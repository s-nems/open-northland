import { PLACED_SCALE_FULL_PCT, UNTAGGED_GROUP_NUMBER } from '@open-northland/data';
import {
  type Component,
  type DeepReadonly,
  defineComponent,
  type Entity,
  type World,
} from '../../ecs/world.js';
import { defineWorldSingleton } from '../../ecs/world-singleton.js';

/**
 * The mission object id a placed or scripted entity carries (`sethouse`/`sethuman`/`setanimal`/
 * `setvehicle` id column). An id names a group, never one entity: a script addresses every entity
 * stamped with the same value. A unit never given an id carries no component and answers to id
 * {@link UNTAGGED_GROUP_NUMBER}.
 */
export const MissionObjectId = defineComponent<{ id: number }>('MissionObjectId', 'players');

/** Stamps nothing for 0, the value the placement columns and the script both write for "no id". */
export function stampMissionId(world: World, e: Entity, id: number | undefined): void {
  if (id !== undefined && id !== UNTAGGED_GROUP_NUMBER) world.add(e, MissionObjectId, { id });
}

/** Renumber an entity a script addresses; 0 clears the id. An id already held is left alone: scripts
 *  renumber the same group every pass, and a re-add rebuilds the object index and re-clones it. */
export function restampMissionId(world: World, e: Entity, id: number): void {
  if (id === UNTAGGED_GROUP_NUMBER) world.remove(e, MissionObjectId);
  else if (world.tryGet(e, MissionObjectId)?.id !== id) world.add(e, MissionObjectId, { id });
}

/**
 * The name a map gave one human, as the id of a string in the map's own table: a `[misc_humannames]`
 * row at build or a `SetHumanName` result later. The app resolves it in the player's language; a
 * human without one shows its generated name.
 */
export const ScriptedName = defineComponent<{ stringId: number }>('ScriptedName', 'settlers');

export function nameHuman(world: World, e: Entity, stringId: number): void {
  if (world.has(e, ScriptedName)) world.mut(e, ScriptedName).stringId = stringId;
  else world.add(e, ScriptedName, { stringId });
}

/**
 * The palette recipes a map's `[misc_humangraphics]` rows laid over one human at build, lower-cased
 * `randompalette.ini` names in file order. The sim never reads them; the app composes them into the
 * human's palettes. Original behavior: the rows apply once, at map load, to every human then carrying
 * the row's mission object id, so a human a script spawns later with that id keeps its own look.
 */
export const ScriptedLook = defineComponent<{ recipes: string[] }>('ScriptedLook', 'settlers');

/** Bounds on a {@link ScriptedLook} a spawn payload may carry; the corpus stacks at most ten recipes on
 *  one human, and the longest `randompalette.ini` name has 38 characters. */
export const SCRIPTED_LOOK_MAX_RECIPES = 32;
export const SCRIPTED_LOOK_RECIPE_MAX_CHARS = 64;

/**
 * How large one unit draws, in percent of its look's own size, scaled about its feet. Absent means 100:
 * {@link setVisualScale} never stores the full size, so an unscaled unit carries nothing. The sim never
 * reads it; the renderer sizes the unit's sprites, glow, outline and picking box by it.
 */
export const VisualScale = defineComponent<{ pct: number }>('VisualScale', 'settlers');

/** Give `e` a drawn size of `pct` percent; the full size (`PLACED_SCALE_FULL_PCT`) drops the component. */
export function setVisualScale(world: World, e: Entity, pct: number): void {
  if (pct === PLACED_SCALE_FULL_PCT) {
    if (world.has(e, VisualScale)) world.remove(e, VisualScale);
  } else if (world.tryGet(e, VisualScale)?.pct !== pct) world.add(e, VisualScale, { pct });
}

/**
 * One mission's live state, indexed by the mission's position in the map's script - the same index
 * every `ActivateMission`, `DeactivateMission`, `CheckMission`, `IsMissionDone`, `IfMissionIsActive`
 * and `SetVisible` argument names. The mission's goals and results are content, not state, so only
 * what a pass changes lives here.
 */
export interface MissionRecord {
  active: boolean;
  visible: boolean;
  /** {@link missionClock} at the last inactive-to-active transition, the epoch `TimeGone` counts from;
   *  1 for a mission active when the script loaded, 0 until first activated. */
  activationClock: number;
  /** Per goal, whether it held at the last check. Rewritten by every check, never latched. */
  goalsHeld: boolean[];
  /** Goal indices whose last check was unavailable; omitted when every answer was known. */
  unknownGoals?: number[] | undefined;
  /** Per goal, the seconds a `RandomTimeGone` drew for the current activation; 0 while undrawn. */
  randomSeconds: number[];
  /** Per goal, the tally a casualty goal counting since activation counts from: its seat's tally at the
   *  mission's last activation, 0 for every other goal. Omitted for a mission without such a goal, or
   *  never switched on, which counts from the start. */
  tallyBaselines?: number[] | undefined;
  /** Whether the last check established success; false also covers an unavailable verdict. */
  evaluated: boolean;
  /** Execution history excludes goal-only probes and survives later failed checks. */
  firstFiredTick?: number;
  lastFiredTick?: number;
  fireCount?: number;
}

interface MissionStateValue {
  /** The tick the mission system first ran the script on, which counts as the script's load. */
  loadTick: number;
  missions: MissionRecord[];
  /** Each of the script's counters by its index, a 32-bit signed value. */
  counters: number[];
  /** The places the script moved, ascending by place; absent until it moves one. */
  movedPlaces?: MovedPlace[] | undefined;
}

/** Where the script last moved place `place`, by its index in the script's places. */
export interface MovedPlace {
  place: number;
  hx: number;
  hy: number;
}

/** The component's name, by which a save names its section. */
export const MISSION_STATE = 'MissionState';

const missionState = defineWorldSingleton<MissionStateValue>(
  MISSION_STATE,
  'players',
  () => ({
    loadTick: 0,
    missions: [],
    counters: [],
  }),
  { simOnly: true },
);

/** The per-mission state of the world's script, materialized on the mission system's first tick and
 *  saved and hashed from there on. Absent for every world that runs no script. */
const MissionState: Component<MissionStateValue> = missionState.component;

/** The script clock at load: missions active from the start carry it as their activation. */
export const MISSION_LOAD_CLOCK = 1;

export function missionRecords(world: World): DeepReadonly<MissionRecord[]> {
  return missionState.read(world).missions;
}

/** True once the script's records exist; false means the mission system has not initialized them. */
export function missionStateExists(world: World): boolean {
  return world.lowestEntityWith(MissionState) !== null;
}

/** Changes whenever {@link missionRecords}, {@link missionCounters} or the load tick may read differently. */
export function missionStateRevision(world: World): number {
  return world.componentGeneration(MissionState) + world.componentValueGeneration(MissionState);
}

/** The script's counters by index; empty before the script loads. */
export function missionCounters(world: World): readonly number[] {
  return missionState.read(world).counters;
}

/** The places the script moved, ascending by place. */
export function movedPlaces(world: World): readonly DeepReadonly<MovedPlace>[] {
  return missionState.read(world).movedPlaces ?? [];
}

/** Load the script's records and counters on `tick`, which starts the {@link missionClock} at
 *  {@link MISSION_LOAD_CLOCK}. */
export function createMissionState(
  world: World,
  tick: number,
  missions: MissionRecord[],
  counters: number[],
): void {
  missionState.write(world, (state) => {
    state.loadTick = tick;
    state.missions = missions;
    state.counters = counters;
  });
}

/**
 * The script clock on `tick`: {@link MISSION_LOAD_CLOCK} when the script loads, then one more per tick.
 * Original behavior: the game-time counter is set to 1 before the script loads and raised at the start
 * of every tick, and the missions are evaluated at the end of that tick. The mission system runs before
 * this build's world systems, so its pass on clock `c` has seen `c - 1` ticks, as the original's has.
 */
export function missionClock(world: World, tick: number): number {
  return tick - missionState.read(world).loadTick + MISSION_LOAD_CLOCK;
}

/** The tick the script clock reads `clock` on: {@link missionClock} the other way round. */
export function missionTickOfClock(world: World, clock: number): number {
  return clock + missionState.read(world).loadTick - MISSION_LOAD_CLOCK;
}

/** The one write seam for mission state: a whole evaluation pass mutates inside a single call, so the
 *  store logs one value write per pass rather than one per record. */
export function writeMissionState(
  world: World,
  apply: (missions: MissionRecord[], counters: number[], movedPlaces: MovedPlace[]) => void,
): void {
  missionState.write(world, (state) => {
    const moved = state.movedPlaces ?? [];
    apply(state.missions, state.counters, moved);
    if (moved.length > 0) state.movedPlaces = moved;
  });
}

/** The briefing page the mission window opens on when nothing newer was shown: the last
 *  `PlayCutscene` that carried the replay flag, `page` for every seat and `seatPages` for the seats
 *  given one of their own since. Null until one fires. */
const missionBriefing = defineWorldSingleton<{
  page: number | null;
  seatPages: { seat: number; page: number }[];
}>('MissionBriefing', 'players', () => ({ page: null, seatPages: [] }));

export const MissionBriefing = missionBriefing.component;

/** The page the mission window of `viewer` opens on: its seat's own, else the one shown to
 *  every seat. A viewer of no seat opens on the one shown to every seat. */
export function missionBriefingPage(world: World, viewer: number | null = null): number | null {
  const state = missionBriefing.read(world);
  return state.seatPages.find((each) => each.seat === viewer)?.page ?? state.page;
}

/** A page for every seat takes each seat's own away, as a music choice for every seat does. */
function setMissionBriefingPage(world: World, page: number, seat: number | null): void {
  missionBriefing.write(world, (state) => {
    if (seat === null) {
      state.page = page;
      state.seatPages = [];
      return;
    }
    state.seatPages = [...state.seatPages.filter((each) => each.seat !== seat), { seat, page }];
  });
}

/** The briefing window retains up to fifty distinct pages in first-shown order (reading). */
export const BRIEFING_HISTORY_LIMIT = 50;

/** A delivered page and the seat it was shown to, null for every seat. */
interface DeliveredPage {
  page: number;
  seat: number | null;
}

const briefingHistory = defineWorldSingleton<{ pages: DeliveredPage[] }>(
  'MissionBriefingHistory',
  'players',
  () => ({
    pages: [],
  }),
);

/** The pages `viewer` was shown, its seat's own and every seat's, each once in first-shown order. A
 *  viewer of no seat reads every seat's pages. */
export function missionBriefingHistory(world: World, viewer: number | null = null): number[] {
  const seen = new Set<number>();
  for (const { page, seat } of briefingHistory.read(world).pages) {
    if (viewer === null || seat === null || seat === viewer) seen.add(page);
  }
  return [...seen].slice(-BRIEFING_HISTORY_LIMIT);
}

/** Shows a briefing page to `seat`, or to every seat for null: it joins the history, and with
 *  `replay` set it becomes the window's page. The history keeps {@link BRIEFING_HISTORY_LIMIT} pages
 *  per addressee, so one seat's pages never push out another's. */
export function deliverMissionBriefing(
  world: World,
  page: number,
  replay: boolean,
  seat: number | null = null,
): void {
  const pages = briefingHistory.read(world).pages;
  if (!pages.some((each) => each.page === page && (each.seat === null || each.seat === seat))) {
    const surplus = pages.filter((each) => each.seat === seat).length + 1 - BRIEFING_HISTORY_LIMIT;
    let dropped = 0;
    briefingHistory.write(world, (state) => {
      state.pages = [
        ...pages.filter((each) => each.seat !== seat || ++dropped > surplus).map((each) => ({ ...each })),
        { page, seat },
      ];
    });
  }
  if (replay) setMissionBriefingPage(world, page, seat);
}
