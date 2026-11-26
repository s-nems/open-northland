import { type NodeBox, VERTEX_PALETTE_ENTRIES, type VertexPalette } from '@open-northland/data';
import type { DayNightMode } from '@open-northland/lockstep';
import {
  type CellBox,
  gradeLuma,
  type LightGrade,
  NEUTRAL_GRADE,
  nightLevel,
  shownGrade,
} from '@open-northland/render/data';
import type { SimEvent } from '@open-northland/sim';
import { loadVertexPalette } from '../../content/vertex-palette.js';
import { diag } from '../../diag/index.js';
import type { SessionHost } from '../../session/index.js';
import {
  cycleStepAtTick,
  type ScriptedCycleProbe,
  scriptsDayNightCycle,
  scriptsWeatherTints,
} from './day-night.js';

/** Share of the map's cells one palette index must cover to be the scene's tint rather than a local one. */
export const WHOLE_MAP_SHARE = 0.6;
/** The palette entry a cell never tinted holds: neutral grey. */
const NEUTRAL_INDEX = 0;
/** vertexcolors.pcx channels use 128 as neutral and multiply the lit colour. */
const NEUTRAL_CHANNEL = 128;
/** A scene channel this dark or darker divides a local tint as one palette step, not as zero. */
const MIN_SCENE_CHANNEL = 1 / NEUTRAL_CHANNEL;
const RGB = 3;
/** A cell's corner node is `(2c + (r & 1), 2r)` on the half-cell lattice. */
const CORNERS_PER_CELL = 2;
/** Share of a brightening local tint's excess over 1 the ground keeps under a scene tint. Tuned by eye. */
const LOCAL_GLOW_SHARE = 0.2;

/** A script's tint state, split into what grades the whole scene and what stays on the ground. */
export interface ScriptTintSplit {
  /** The palette colour the whole-map tint asks for; null for daylight or no whole-map tint. */
  readonly scene: LightGrade | null;
  /** RGB terrain multipliers per map cell over the scene's multiply: the map's tint as the scene
   *  light shows it, clamped to 1; a cell of the whole-map tint is 1, so the ground brightens only as
   *  the scene pass does. */
  readonly colors: Float32Array;
}

function channels(color: number): LightGrade {
  return [
    ((color >>> 16) & 255) / NEUTRAL_CHANNEL,
    ((color >>> 8) & 255) / NEUTRAL_CHANNEL,
    (color & 255) / NEUTRAL_CHANNEL,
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

/** How many cells of `tints` hold each palette index. */
function indexCounts(tints: Uint8Array): Uint32Array {
  const counts = new Uint32Array(VERTEX_PALETTE_ENTRIES);
  for (const value of tints) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
}

/** The palette index `counts` give at least {@link WHOLE_MAP_SHARE} of `cells`, or null. */
function dominantOf(counts: Uint32Array, cells: number): number | null {
  const needed = cells * WHOLE_MAP_SHARE;
  for (let index = 0; index < counts.length; index++) if ((counts[index] ?? 0) >= needed) return index;
  return null;
}

/** The palette index covering at least {@link WHOLE_MAP_SHARE} of `tints`, or null. */
function dominantIndex(tints: Uint8Array): number | null {
  return dominantOf(indexCounts(tints), tints.length);
}

/** What a split gives every palette index: the scene's grade, and the RGB multipliers a cell of the
 *  index takes, for the dominant index and the scene index it was made for. */
interface TintTable {
  readonly dominant: number | null;
  readonly chosen: number | null;
  readonly scene: LightGrade | null;
  readonly byIndex: Float32Array;
}

/** Writes the multipliers `table` gives the cell `cell` of `tints` into `colors`. */
function writeCellColor(tints: Uint8Array, table: TintTable, colors: Float32Array, cell: number): void {
  const from = (tints[cell] ?? NEUTRAL_INDEX) * RGB;
  const to = cell * RGB;
  colors[to] = table.byIndex[from] ?? 1;
  colors[to + 1] = table.byIndex[from + 1] ?? 1;
  colors[to + 2] = table.byIndex[from + 2] ?? 1;
}

/**
 * The dominant index is the scene tint, the colour the script author gave the whole map. Every other
 * index is a local tint, its palette colour divided by the scene's multiply, so the product on screen
 * is the colour the script asked for. Under a darkening scene a brightening local tint (a fire's glow)
 * keeps {@link LOCAL_GLOW_SHARE} of its excess instead: the night lights brighten it again, and divided
 * it would blow out under them. The dominant index and the neutral entry leave the ground at 1.
 * `sceneFor` picks the scene index from the dominant one; the neutral entry holds a daylight the
 * dominant index does not reach the ground under. `cycle` is a light of the game's own under the map's
 * tint: the tint darkens it and cannot brighten it, so a clearing's sun never shines at night. No
 * script cleared the ground for that light, so local tints are divided by the map's tint alone and
 * darken with the cycle. `out` is reused when it fits.
 */
export function splitScriptTints(
  tints: Uint8Array,
  palette: readonly number[],
  out?: Float32Array,
  sceneFor: (dominant: number | null) => number | null = (dominant) => dominant,
  cycle: LightGrade | null = null,
): ScriptTintSplit {
  const { table, colors } = splitTints(tints, palette, out, sceneFor, cycle);
  return { scene: table.scene, colors };
}

/** {@link splitScriptTints} with the table it painted by and how many cells hold each index, which a
 *  later change of a few cells redraws by. */
function splitTints(
  tints: Uint8Array,
  palette: readonly number[],
  out: Float32Array | undefined,
  sceneFor: (dominant: number | null) => number | null,
  cycle: LightGrade | null,
): { readonly table: TintTable; readonly colors: Float32Array; readonly counts: Uint32Array } {
  const colors = out?.length === tints.length * RGB ? out : new Float32Array(tints.length * RGB);
  const counts = indexCounts(tints);
  const table = tintTable(dominantOf(counts, tints.length), palette, sceneFor, cycle);
  for (let cell = 0; cell < tints.length; cell++) writeCellColor(tints, table, colors, cell);
  return { table, colors, counts };
}

/** The table {@link splitScriptTints} paints the cells by, for the map's dominant index `dominant`. */
function tintTable(
  dominant: number | null,
  palette: readonly number[],
  sceneFor: (dominant: number | null) => number | null,
  cycle: LightGrade | null,
): TintTable {
  const chosen = sceneFor(dominant);
  const writtenColor = chosen === null ? undefined : palette[chosen];
  const written = chosen !== NEUTRAL_INDEX && writtenColor !== undefined ? channels(writtenColor) : null;
  const scene = cycle === null ? written : darkenedBy(cycle, written);
  const divisor = shown(written);
  const darkened = gradeLuma(shown(scene)) < 1;
  const byIndex = new Float32Array(VERTEX_PALETTE_ENTRIES * RGB);
  for (let index = 0; index < VERTEX_PALETTE_ENTRIES; index++) {
    const color = palette[index];
    const local =
      index === NEUTRAL_INDEX ||
      index === chosen ||
      (index === dominant && chosen === NEUTRAL_INDEX) ||
      color === undefined
        ? null
        : channels(color);
    const glows = darkened && local !== null && gradeLuma(local) > 1;
    for (let c = 0; c < RGB; c++) {
      const want = local?.[c] ?? 1;
      byIndex[index * RGB + c] =
        local === null
          ? 1
          : glows
            ? 1 + (want - 1) * LOCAL_GLOW_SHARE
            : want / Math.max(MIN_SCENE_CHANNEL, Math.min(1, divisor[c] ?? 1));
    }
  }
  return { dominant, chosen, scene, byIndex };
}

/**
 * Per-node RGB multipliers from per-cell ones on a map `columns` cells wide: each cell's colour on its
 * corner node `(2c + (r & 1), 2r)`, every other node neutral. The ground mesh's vertices are those
 * corners, so the GPU shades each triangle between its three corner colours as the original does.
 */
export function cellColorsToCorners(
  cellColors: Float32Array,
  columns: number,
  out?: Float32Array,
  within?: CellBox,
): Float32Array {
  const rows = columns === 0 ? 0 : cellColors.length / RGB / columns;
  const nodesX = CORNERS_PER_CELL * columns;
  const size = nodesX * CORNERS_PER_CELL * rows * RGB;
  const fits = out?.length === size;
  const colors = fits ? out : new Float32Array(size);
  // A box rewrites its own corners of colours made before; their other nodes stay neutral.
  const box = fits && within !== undefined ? within : null;
  if (box === null) colors.fill(1);
  for (let cy = box?.minRow ?? 0; cy <= (box?.maxRow ?? rows - 1); cy++) {
    const hy = CORNERS_PER_CELL * cy;
    for (let cx = box?.minCol ?? 0; cx <= (box?.maxCol ?? columns - 1); cx++) {
      const from = (cy * columns + cx) * RGB;
      const to = (hy * nodesX + CORNERS_PER_CELL * cx + (cy & 1)) * RGB;
      for (let c = 0; c < RGB; c++) colors[to + c] = cellColors[from + c] ?? 1;
    }
  }
  return colors;
}

interface ScriptTintSurface {
  /** `snap` takes the grade at once instead of fading: the state the world was loaded in. */
  setSceneLight(target: LightGrade | null, snap?: boolean): void;
  /** `within`: only its nodes changed since the colours applied before. */
  applyTerrainVertexColors(colors: Float32Array, within?: NodeBox): void;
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
  readonly cellsChanged: (tints: Uint8Array, box: CellBox) => void;
  readonly dispose: () => void;
}

export interface ScriptTintOptions {
  /** `?tint=`: the palette index held as the whole-map tint in this view. */
  readonly pinnedIndex?: number | null;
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
        ? [{ range: op.range, index: op.amount }]
        : [],
    );
}

/** Whether a map's scripts write a weather, whose whole-map tints then darken with it. */
function scriptsSetWeather(host: Pick<SessionHost, 'missions'>): boolean {
  return (host.missions?.missions ?? []).some((mission) =>
    mission.results.some((op) => op.opcode === 'SetWeather'),
  );
}

/** The light a map's whole-map tint writes give the scene: their own day and night cycle, a weather's
 *  darkening, or a fixed tint. */
type ScriptLight = 'cycle' | 'weather' | 'fixed';

function scriptLightOf(
  tintOps: readonly ScriptedCycleProbe[],
  setsWeather: boolean,
  palette: readonly number[],
): ScriptLight {
  const cycles = scriptsDayNightCycle(tintOps, (index) => {
    const color = palette[index];
    return color === undefined ? null : channels(color);
  });
  if (cycles) return 'cycle';
  return setsWeather && scriptsWeatherTints(tintOps, palette) ? 'weather' : 'fixed';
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

/** The palette indices the scene's tint can take, neutral left out: the pinned one alone, or the map's
 *  dominant one and every index its scripts write, since a local write may grow to cover the map. */
function sceneTintCandidates(
  tints: Uint8Array,
  tintOps: readonly ScriptedCycleProbe[],
  pinnedIndex: number | null,
): readonly number[] {
  if (pinnedIndex !== null) return pinnedIndex === NEUTRAL_INDEX ? [] : [pinnedIndex];
  const dominant = dominantIndex(tints);
  const indices = new Set(tintOps.map((op) => op.index));
  if (dominant !== null) indices.add(dominant);
  indices.delete(NEUTRAL_INDEX);
  return [...indices];
}

/** Whether one of `candidates` lights the night lamps, unless the scene is held at daylight. The day
 *  and night setting is on here, and weather counts as shown, since it may be turned on mid-game. */
function sceneTintReachesNight(
  candidates: readonly number[],
  light: ScriptLight,
  pinnedIndex: number | null,
  dayNight: DayNightMode,
  palette: readonly number[],
): boolean {
  if (pinnedIndex === null && heldAtDaylight(light, dayNight, true, true)) return false;
  return candidates.some((index) => {
    const color = palette[index];
    return color !== undefined && nightLevel(channels(color)) > 0;
  });
}

/**
 * Whether this world's scene light can fall to a night, where it composites the world through the lit
 * mask (`gpu/lighting/scene-light.ts`): the player's setting shows day and night, and the game's own
 * cycle runs, a siege can bring its attack night, or a whole-map tint the map holds or its scripts
 * write is dark enough to light the lamps. A cave's static dark counts, as does a weather darkening
 * whether weather shows or not, since the player may turn weather on mid-game. Turning day and night
 * on mid-game is not foreseen.
 */
export async function worldCanShowNight(
  host: Pick<SessionHost, 'missions' | 'landscapeEdits' | 'mapEscalation'>,
  {
    pinnedIndex = null,
    dayNight = 'map',
    dayNightShown = true,
  }: Pick<ScriptTintOptions, 'pinnedIndex' | 'dayNight' | 'dayNightShown'>,
): Promise<boolean> {
  if (!dayNightShown) return false;
  if (dayNight === 'on' || host.mapEscalation() !== null) return true;
  try {
    const tintOps = scriptTintOps(host);
    const candidates = sceneTintCandidates((await host.landscapeEdits()).tints, tintOps, pinnedIndex);
    if (candidates.length === 0) return false;
    const palette = await loadVertexPalette();
    if (palette === null) return false;
    const light = scriptLightOf(tintOps, scriptsSetWeather(host), palette);
    return sceneTintReachesNight(candidates, light, pinnedIndex, dayNight, palette);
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
    pinnedIndex = null,
    dayNight = 'map',
    dayNightShown = true,
    weatherShown = true,
    tick = 0,
  }: ScriptTintOptions = {},
): Promise<ScriptTints> {
  const tintOps = scriptTintOps(host);
  const scripted = tintOps.length > 0;
  const setsWeather = scriptsSetWeather(host);
  let light: ScriptLight | null = null;
  const scriptLight = (palette: readonly number[]): ScriptLight => {
    light ??= scriptLightOf(tintOps, setsWeather, palette);
    return light;
  };
  let cycleShown = dayNightShown;
  let weatherOn = weatherShown;
  let step = cycleStepAtTick(tick);
  const ownCycle = dayNight === 'on';
  // The palette is fetched once, and only for a map with a tint or a light of the game's own to show.
  let paletteLoad: Promise<VertexPalette | null> | null = null;
  const paletteFor = (tints: Uint8Array): Promise<VertexPalette | null> => {
    if (paletteLoad === null) {
      const tinted =
        scripted || ownCycle || pinnedIndex !== null || tints.some((index) => index !== NEUTRAL_INDEX);
      // An untinted map asks again once a cell takes a tint.
      if (!tinted) return Promise.resolve(null);
      paletteLoad = loadVertexPalette();
    }
    return paletteLoad;
  };
  let cellColors: Float32Array = new Float32Array(0);
  let nodeColors: Float32Array = new Float32Array(0);
  /** What the colours on the surface were made from, which a change of a few cells redraws by. */
  let applied: {
    readonly palette: VertexPalette;
    readonly table: TintTable;
    /** The tints the colours show, and how many cells hold each index. */
    readonly seen: Uint8Array;
    readonly counts: Uint32Array;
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
  /** The scene index the map's dominant index gives under the light as it now stands. */
  const sceneIndexOf = (palette: readonly number[]) => (dominant: number | null) =>
    pinnedIndex ??
    (heldAtDaylight(scriptLight(palette), dayNight, cycleShown, weatherOn) ? NEUTRAL_INDEX : dominant);
  const cycleOf = (palette: readonly number[]): LightGrade | null => {
    const color =
      ownCycle && cycleShown && pinnedIndex === null && scriptLight(palette) !== 'cycle'
        ? palette[step.index]
        : undefined;
    return color === undefined ? null : channels(color);
  };
  const sync = (): void => {
    if (untinted) return;
    const request = ++asked;
    void host.landscapeEdits().then(async (edits) => {
      const palette = await paletteFor(edits.tints);
      untinted = palette === null;
      if (request !== asked || disposed) return;
      answered = request;
      if (palette === null) return;
      const split = splitTints(edits.tints, palette, cellColors, sceneIndexOf(palette), cycleOf(palette));
      const { table, counts } = split;
      cellColors = split.colors;
      nodeColors = cellColorsToCorners(cellColors, edits.tintColumns, nodeColors);
      applied = { palette, table, seen: edits.tints.slice(), counts, columns: edits.tintColumns };
      surface.setSceneLight(table.scene, !snapped);
      snapped = true;
      surface.applyTerrainVertexColors(nodeColors);
    });
  };
  /** Redraws the cells of `box` by the table the colours were made with, or the map when the change
   *  moved the scene's tint; nothing while a whole answer is on its way, which reads them too. */
  const cellsChanged = (tints: Uint8Array, box: CellBox): void => {
    if (disposed || asked !== answered) return;
    const shown = applied;
    if (shown === null || shown.seen.length !== tints.length) {
      untinted = false;
      sync();
      return;
    }
    const { seen, counts, columns, table, palette } = shown;
    for (let row = box.minRow; row <= box.maxRow; row++) {
      for (let cell = row * columns + box.minCol; cell <= row * columns + box.maxCol; cell++) {
        const was = seen[cell] ?? NEUTRAL_INDEX;
        const now = tints[cell] ?? NEUTRAL_INDEX;
        if (was === now) continue;
        counts[was] = (counts[was] ?? 0) - 1;
        counts[now] = (counts[now] ?? 0) + 1;
        seen[cell] = now;
      }
    }
    const dominant = dominantOf(counts, tints.length);
    if (dominant !== table.dominant || sceneIndexOf(palette)(dominant) !== table.chosen) {
      sync();
      return;
    }
    for (let row = box.minRow; row <= box.maxRow; row++) {
      for (let cell = row * columns + box.minCol; cell <= row * columns + box.maxCol; cell++)
        writeCellColor(tints, table, cellColors, cell);
    }
    cellColorsToCorners(cellColors, columns, nodeColors, box);
    surface.applyTerrainVertexColors(nodeColors, {
      minHx: CORNERS_PER_CELL * box.minCol,
      maxHx: CORNERS_PER_CELL * box.maxCol + 1,
      minHy: CORNERS_PER_CELL * box.minRow,
      maxHy: CORNERS_PER_CELL * box.maxRow,
    });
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
    dispose: () => {
      disposed = true;
    },
  };
}
