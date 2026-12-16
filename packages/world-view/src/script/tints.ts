import { NEUTRAL_TINT, TINT_NEUTRAL_CHANNEL } from '@open-northland/data';
import type { DayNightMode } from '@open-northland/lockstep';
import { diag } from '@open-northland/platform/log';
import {
  type CellBox,
  gradeLuma,
  type LightGrade,
  NEUTRAL_GRADE,
  nightLevel,
  shownGrade,
} from '@open-northland/render/data';
import type { SimEvent } from '@open-northland/sim';
import type { SessionHost } from '@open-northland/world/session/index';
import {
  cycleStepAtTick,
  type ScriptedCycleProbe,
  scriptsDayNightCycle,
  scriptsWeatherTints,
} from './day-night.js';

/** Share of the map's cells one colour must cover to be the scene's tint rather than a local one. */
export const WHOLE_MAP_SHARE = 0.6;
/** A scene channel this dark or darker divides a local tint as one channel step, not as zero. */
const MIN_SCENE_CHANNEL = 1 / TINT_NEUTRAL_CHANNEL;
const RGB = 3;
/** Share of a brightening local tint's excess over 1 the ground keeps under a scene tint. Tuned by eye. */
const LOCAL_GLOW_SHARE = 0.2;

/** The multipliers of tint colour `color`, channel / 128. */
function channels(color: number): LightGrade {
  return [
    ((color >>> 16) & 255) / TINT_NEUTRAL_CHANNEL,
    ((color >>> 8) & 255) / TINT_NEUTRAL_CHANNEL,
    (color & 255) / TINT_NEUTRAL_CHANNEL,
  ];
}

const shown = (grade: LightGrade | null): LightGrade =>
  grade === null ? NEUTRAL_GRADE : shownGrade(grade, [1, 1, 1]);

/** `cycle` under `tint`'s darkening, or null for plain daylight. */
function darkenedBy(cycle: LightGrade, tint: LightGrade | null): LightGrade | null {
  const dark = (c: number): number => (cycle[c] ?? 1) * Math.min(1, tint?.[c] ?? 1);
  const scene: LightGrade = [dark(0), dark(1), dark(2)];
  return scene.every((channel) => channel === 1) ? null : scene;
}

/** How many cells of `tints` hold each colour, counted by runs: neighbouring cells mostly share one. */
function colourCounts(tints: Uint32Array): Map<number, number> {
  const counts = new Map<number, number>();
  let run = 0;
  let last = NEUTRAL_TINT;
  // Indexed: a typed array's iterator allocates a result per cell wherever the loop is not optimised.
  for (let cell = 0; cell < tints.length; cell++) {
    const colour = tints[cell] ?? NEUTRAL_TINT;
    if (colour === last) {
      run++;
      continue;
    }
    if (run > 0) counts.set(last, (counts.get(last) ?? 0) + run);
    last = colour;
    run = 1;
  }
  if (run > 0) counts.set(last, (counts.get(last) ?? 0) + run);
  return counts;
}

/** The colour `counts` give at least {@link WHOLE_MAP_SHARE} of `cells`, or null. */
function dominantOf(counts: ReadonlyMap<number, number>, cells: number): number | null {
  const needed = cells * WHOLE_MAP_SHARE;
  for (const [colour, count] of counts) if (count >= needed) return colour;
  return null;
}

/** The colour covering at least {@link WHOLE_MAP_SHARE} of `tints`, or null. */
function dominantColour(tints: Uint32Array): number | null {
  return dominantOf(colourCounts(tints), tints.length);
}

/** What a split gives every colour: the scene's grade, and the RGB multipliers a cell of the colour
 *  takes, for the dominant colour and the scene colour it was made for. */
export interface TintTable {
  readonly dominant: number | null;
  readonly chosen: number | null;
  /** The colour the whole-map tint asks for; null for daylight or no whole-map tint. */
  readonly scene: LightGrade | null;
  /** The multipliers a cell of `colour` takes. */
  readonly multipliers: (colour: number) => LightGrade;
}

/** Writes the multipliers `table` gives the cell `cell` of `tints` into `colors`. */
function writeCellColor(tints: Uint32Array, table: TintTable, colors: Float32Array, cell: number): void {
  const [r, g, b] = table.multipliers(tints[cell] ?? NEUTRAL_TINT);
  const to = cell * RGB;
  colors[to] = r;
  colors[to + 1] = g;
  colors[to + 2] = b;
}

/**
 * The dominant colour is the scene tint, the colour the script author gave the whole map. Every other
 * colour is a local tint, divided by the scene's multiply, so the product on screen is the colour the
 * script asked for. Under a darkening scene a brightening local tint (a fire's glow) keeps
 * {@link LOCAL_GLOW_SHARE} of its excess instead: the night lights brighten it again, and divided it
 * would blow out under them. The dominant colour and the neutral one leave the ground at 1.
 * `sceneFor` picks the scene colour from the dominant one; the neutral colour holds a daylight the
 * dominant colour does not reach the ground under. `cycle` is a light of the game's own under the
 * map's tint: the tint darkens it and cannot brighten it, so a clearing's sun never shines at night.
 * No script cleared the ground for that light, so local tints are divided by the map's tint alone and
 * darken with the cycle. `out` is reused when it fits.
 *
 * `colors` holds RGB terrain multipliers per map cell over the scene's multiply, clamped to 1 where a
 * cell holds the whole-map tint; `counts` how many cells hold each colour, which a later change of a
 * few cells redraws by.
 */
export function splitScriptTints(
  tints: Uint32Array,
  out?: Float32Array,
  sceneFor: (dominant: number | null) => number | null = (dominant) => dominant,
  cycle: LightGrade | null = null,
): { readonly table: TintTable; readonly colors: Float32Array; readonly counts: Map<number, number> } {
  const colors = out?.length === tints.length * RGB ? out : new Float32Array(tints.length * RGB);
  const counts = colourCounts(tints);
  const table = tintTable(dominantOf(counts, tints.length), sceneFor, cycle);
  for (let cell = 0; cell < tints.length; cell++) writeCellColor(tints, table, colors, cell);
  return { table, colors, counts };
}

const UNCHANGED: LightGrade = [1, 1, 1];

/** Whether `a` and `b` hold the same colour in every cell. */
function sameTints(a: Uint32Array, b: Uint32Array): boolean {
  if (a.length !== b.length) return false;
  for (let cell = 0; cell < a.length; cell++) if (a[cell] !== b[cell]) return false;
  return true;
}

/** Whether `a` and `b` give every colour of `colours` the same multipliers, so both paint its cells
 *  alike. */
function paintsAlike(a: TintTable, b: TintTable, colours: Iterable<number>): boolean {
  for (const colour of colours) {
    const [ar, ag, ab] = a.multipliers(colour);
    const [br, bg, bb] = b.multipliers(colour);
    if (ar !== br || ag !== bg || ab !== bb) return false;
  }
  return true;
}

/** The table {@link splitScriptTints} paints the cells by, for the map's dominant colour `dominant`. */
function tintTable(
  dominant: number | null,
  sceneFor: (dominant: number | null) => number | null,
  cycle: LightGrade | null,
): TintTable {
  const chosen = sceneFor(dominant);
  const written = chosen === null || chosen === NEUTRAL_TINT ? null : channels(chosen);
  const scene = cycle === null ? written : darkenedBy(cycle, written);
  const divisor = shown(written);
  const darkened = gradeLuma(shown(scene)) < 1;
  const made = new Map<number, LightGrade>();
  let last: { readonly colour: number; readonly multipliers: LightGrade } = {
    colour: NEUTRAL_TINT,
    multipliers: UNCHANGED,
  };
  const multipliersOf = (colour: number): LightGrade => {
    if (colour === NEUTRAL_TINT || colour === chosen || (colour === dominant && chosen === NEUTRAL_TINT))
      return UNCHANGED;
    const local = channels(colour);
    const glows = darkened && gradeLuma(local) > 1;
    const channel = (c: number): number => {
      const want = local[c] ?? 1;
      return glows
        ? 1 + (want - 1) * LOCAL_GLOW_SHARE
        : want / Math.max(MIN_SCENE_CHANNEL, Math.min(1, divisor[c] ?? 1));
    };
    return [channel(0), channel(1), channel(2)];
  };
  return {
    dominant,
    chosen,
    scene,
    // The last colour asked answers at once: neighbouring cells mostly share one.
    multipliers: (colour) => {
      if (colour === last.colour) return last.multipliers;
      let multipliers = made.get(colour);
      if (multipliers === undefined) {
        multipliers = multipliersOf(colour);
        made.set(colour, multipliers);
      }
      last = { colour, multipliers };
      return multipliers;
    },
  };
}

interface ScriptTintSurface {
  /** `snap` takes the grade at once instead of fading: the state the world was loaded in. */
  setSceneLight(target: LightGrade | null, snap?: boolean): void;
  /** RGB multipliers per map cell; `within`: only its cells changed since the colours applied before. */
  applyTerrainVertexColors(cellColors: Float32Array, within?: CellBox): void;
}

/** The map's tints kept on the surface: the author's and the script's, synced on the script's events,
 *  and never after `dispose`. */
export interface ScriptTints {
  readonly onEvents: (events: readonly SimEvent[]) => void;
  /** Per rendered frame: moves the game's own cycle on when its step changes. */
  readonly frame: (tick: number) => void;
  /** The player's day and night setting; off holds the cycle at daylight. */
  readonly setDayNightShown: (shown: boolean) => void;
  /** Whether weather shows: the match's rule and the player's setting. Off clears the tints of a
   *  script's weather. */
  readonly setWeatherShown: (shown: boolean) => void;
  /** The cells of `box` of the map's tints, `tints` as the host now answers them, changed: a change
   *  that keeps the scene's tint redraws the box alone, any other the map. */
  readonly cellsChanged: (tints: Uint32Array, box: CellBox) => void;
  /** The host's map scripts were replaced by `host`'s, which light the scene from now on. */
  readonly relight: (host: Pick<SessionHost, 'missions'>) => void;
  readonly dispose: () => void;
}

export interface ScriptTintOptions {
  /** `?tint=`: the colour held as the whole-map tint in this view. */
  readonly pinnedTint?: number | null;
  /** The match's day and night rule. */
  readonly dayNight?: DayNightMode;
  /** The player's day and night setting. */
  readonly dayNightShown?: boolean;
  /** Whether weather shows: the match's rule and the player's setting. */
  readonly weatherShown?: boolean;
  /** The match tick the world was loaded at, which places the game's own cycle. */
  readonly tick?: number;
}

/** The whole-map tint writes of the host's map scripts. */
function scriptTintOps(host: Pick<SessionHost, 'missions'>): ScriptedCycleProbe[] {
  return (host.missions?.missions ?? [])
    .flatMap((mission) => mission.results)
    .flatMap((op): ScriptedCycleProbe[] =>
      op.opcode === 'SetVertexColor' || op.opcode === 'SetVertexColorOnLand'
        ? [{ range: op.range, tint: op.amount }]
        : [],
    );
}

/** Whether a map's scripts darken the world, which may fall to a night whatever its tint. */
function scriptsDarken(host: Pick<SessionHost, 'missions'>): boolean {
  return (host.missions?.missions ?? []).some((mission) =>
    mission.results.some((op) => op.opcode === 'SetDarkness' && op.darknessPct > 0),
  );
}

/** Whether a map's scripts write a weather, whose whole-map tints then darken with it. */
function scriptsSetWeather(host: Pick<SessionHost, 'missions'>): boolean {
  return (host.missions?.missions ?? []).some((mission) =>
    mission.results.some((op) => op.opcode === 'SetWeather'),
  );
}

/** What of a host's map scripts {@link mountScriptTints} lights the scene by: two hosts with the same key
 *  are lit alike from the same tints. */
export function scriptLightKey(host: Pick<SessionHost, 'missions'>): string {
  return JSON.stringify([scriptTintOps(host), scriptsSetWeather(host)]);
}

/** The light a map's whole-map tint writes give the scene: their own day and night cycle, a weather's
 *  darkening, or a fixed tint. */
type ScriptLight = 'cycle' | 'weather' | 'fixed';

function scriptLightOf(tintOps: readonly ScriptedCycleProbe[], setsWeather: boolean): ScriptLight {
  if (scriptsDayNightCycle(tintOps, channels)) return 'cycle';
  return setsWeather && scriptsWeatherTints(tintOps) ? 'weather' : 'fixed';
}

/** Whether the match's rule or the player's settings hold a script's light at daylight: its own cycle
 *  under a match without day and night or with the setting off, its weather with weather not shown. */
function heldAtDaylight(
  light: ScriptLight,
  dayNight: DayNightMode,
  cycleShown: boolean,
  weatherShown: boolean,
): boolean {
  return (light === 'cycle' && (dayNight === 'off' || !cycleShown)) || (light === 'weather' && !weatherShown);
}

/** The colours the scene's tint can take, neutral left out: the pinned one alone, or the map's
 *  dominant one and every colour its scripts write, since a local write may grow to cover the map. */
function sceneTintCandidates(
  tints: Uint32Array,
  tintOps: readonly ScriptedCycleProbe[],
  pinnedTint: number | null,
): readonly number[] {
  if (pinnedTint !== null) return pinnedTint === NEUTRAL_TINT ? [] : [pinnedTint];
  const dominant = dominantColour(tints);
  const colours = new Set(tintOps.map((op) => op.tint));
  if (dominant !== null) colours.add(dominant);
  colours.delete(NEUTRAL_TINT);
  return [...colours];
}

/** Whether one of `candidates` lights the night lamps, unless the scene is held at daylight. The day
 *  and night setting is on here, and weather counts as shown, since it may be turned on mid-game. */
function sceneTintReachesNight(
  candidates: readonly number[],
  light: ScriptLight,
  pinnedTint: number | null,
  dayNight: DayNightMode,
): boolean {
  if (pinnedTint === null && heldAtDaylight(light, dayNight, true, true)) return false;
  return candidates.some((colour) => nightLevel(channels(colour)) > 0);
}

/**
 * Whether this world's scene light can fall to a night, where it composites the world through the lit
 * mask (`gpu/lighting/scene-light.ts`): the player's setting shows day and night, and the game's own
 * cycle runs, its scripts darken the world, or a whole-map tint the map holds or its scripts write is
 * dark enough to light the lamps. A cave's static dark counts, as does a weather darkening whether
 * weather shows or not, since the player may turn weather on mid-game.
 * Turning day and night on mid-game is not foreseen.
 */
export async function worldCanShowNight(
  host: Pick<SessionHost, 'missions' | 'landscapeEdits'>,
  {
    pinnedTint = null,
    dayNight = 'map',
    dayNightShown = true,
  }: Pick<ScriptTintOptions, 'pinnedTint' | 'dayNight' | 'dayNightShown'>,
): Promise<boolean> {
  if (!dayNightShown) return false;
  if (dayNight === 'on' || scriptsDarken(host)) return true;
  try {
    const tintOps = scriptTintOps(host);
    const candidates = sceneTintCandidates((await host.landscapeEdits()).tints, tintOps, pinnedTint);
    if (candidates.length === 0) return false;
    const light = scriptLightOf(tintOps, scriptsSetWeather(host));
    return sceneTintReachesNight(candidates, light, pinnedTint, dayNight);
  } catch (err) {
    // Answered as no night: the first night then compiles its programs, as without the answer.
    diag.warn('boot', 'could not tell whether the world shows a night', err);
    return false;
  }
}

export async function mountScriptTints(
  host: Pick<SessionHost, 'missions' | 'landscapeEdits'>,
  surface: ScriptTintSurface,
  {
    pinnedTint = null,
    dayNight = 'map',
    dayNightShown = true,
    weatherShown = true,
    tick = 0,
  }: ScriptTintOptions = {},
): Promise<ScriptTints> {
  let tintOps = scriptTintOps(host);
  let scripted = tintOps.length > 0;
  let light = scriptLightOf(tintOps, scriptsSetWeather(host));
  let cycleShown = dayNightShown;
  let weatherOn = weatherShown;
  let step = cycleStepAtTick(tick);
  const ownCycle = dayNight === 'on';
  /** Whether the surface has anything to show for `tints`: a map untinted, with no script writing a
   *  tint and no light of the game's own, shows nothing until a cell takes a tint. */
  const showsTints = (tints: Uint32Array): boolean =>
    scripted || ownCycle || pinnedTint !== null || tints.some((colour) => colour !== NEUTRAL_TINT);
  let cellColors: Float32Array = new Float32Array(0);
  /** What the colours on the surface were made from, which a change of a few cells redraws by. */
  let applied: {
    readonly table: TintTable;
    /** The tints the colours show, and how many cells hold each colour. */
    readonly seen: Uint32Array;
    readonly counts: Map<number, number>;
    readonly columns: number;
  } | null = null;
  // Each answer is the whole tint state, so only the latest asked is applied, and none once disposed
  // or once the map proved to have no tint to show.
  let asked = 0;
  let answered = 0;
  let disposed = false;
  let untinted = false;
  // The first answer applied is the state the world was loaded in, not a step to fade into, even
  // when a script's first-tick write made an earlier answer stale.
  let snapped = false;
  /** The scene colour the map's dominant colour gives under the light as it now stands. */
  const sceneColourOf = (dominant: number | null): number | null =>
    pinnedTint ?? (heldAtDaylight(light, dayNight, cycleShown, weatherOn) ? NEUTRAL_TINT : dominant);
  const cycleOf = (): LightGrade | null =>
    ownCycle && cycleShown && pinnedTint === null && light !== 'cycle' ? channels(step.tint) : null;
  const sync = (): void => {
    if (untinted) return;
    const request = ++asked;
    void host.landscapeEdits().then((edits) => {
      // Only a map never drawn tinted stops asking: one drawn tinted is drawn again when its tints go.
      untinted = applied === null && !showsTints(edits.tints);
      if (request !== asked || disposed) return;
      answered = request;
      if (untinted) return;
      if (keptAlike(edits.tints, edits.tintColumns)) return;
      const split = splitScriptTints(edits.tints, cellColors, sceneColourOf, cycleOf());
      const { table, counts } = split;
      cellColors = split.colors;
      applied = { table, seen: edits.tints.slice(), counts, columns: edits.tintColumns };
      surface.setSceneLight(table.scene, !snapped);
      snapped = true;
      surface.applyTerrainVertexColors(cellColors);
    });
  };
  /** Whether the colours on the surface are those `tints` take under the light as it now stands, which
   *  then lights the scene with no cell drawn again: a script change that moves no colour's multipliers
   *  costs no pass over the map. */
  const keptAlike = (tints: Uint32Array, columns: number): boolean => {
    const shown = applied;
    if (shown === null || shown.columns !== columns || !sameTints(shown.seen, tints)) return false;
    const table = tintTable(dominantOf(shown.counts, tints.length), sceneColourOf, cycleOf());
    if (!paintsAlike(shown.table, table, shown.counts.keys())) return false;
    applied = { ...shown, table };
    surface.setSceneLight(table.scene, !snapped);
    snapped = true;
    return true;
  };
  /** Redraws the cells of `box` by the table the colours were made with, or the map when the change
   *  moved the scene's tint; nothing while a whole answer is on its way, which reads them too. */
  const cellsChanged = (tints: Uint32Array, box: CellBox): void => {
    if (disposed || asked !== answered) return;
    const shown = applied;
    if (shown === null || shown.seen.length !== tints.length) {
      untinted = false;
      sync();
      return;
    }
    const { seen, counts, columns, table } = shown;
    for (let row = box.minRow; row <= box.maxRow; row++) {
      for (let cell = row * columns + box.minCol; cell <= row * columns + box.maxCol; cell++) {
        const was = seen[cell] ?? NEUTRAL_TINT;
        const now = tints[cell] ?? NEUTRAL_TINT;
        if (was === now) continue;
        const left = (counts.get(was) ?? 0) - 1;
        if (left > 0) counts.set(was, left);
        else counts.delete(was);
        counts.set(now, (counts.get(now) ?? 0) + 1);
        seen[cell] = now;
      }
    }
    const dominant = dominantOf(counts, tints.length);
    if (dominant !== table.dominant || sceneColourOf(dominant) !== table.chosen) {
      sync();
      return;
    }
    for (let row = box.minRow; row <= box.maxRow; row++) {
      for (let cell = row * columns + box.minCol; cell <= row * columns + box.maxCol; cell++)
        writeCellColor(tints, table, cellColors, cell);
    }
    surface.applyTerrainVertexColors(cellColors, box);
  };
  sync();
  return {
    onEvents: (events) => {
      if (events.some((event) => event.kind === 'missionVertexColor')) sync();
    },
    frame: (now) => {
      if (!ownCycle) return;
      const next = cycleStepAtTick(now);
      if (next === step) return;
      step = next;
      sync();
    },
    setDayNightShown: (next) => {
      if (next === cycleShown) return;
      cycleShown = next;
      sync();
    },
    setWeatherShown: (next) => {
      if (next === weatherOn) return;
      weatherOn = next;
      sync();
    },
    cellsChanged,
    relight: (next) => {
      tintOps = scriptTintOps(next);
      scripted = tintOps.length > 0;
      light = scriptLightOf(tintOps, scriptsSetWeather(next));
      // Lit as a mount of the new scripts would be: its first light snaps.
      untinted = false;
      snapped = false;
      sync();
    },
    dispose: () => {
      disposed = true;
    },
  };
}
