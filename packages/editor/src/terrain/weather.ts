import { HALF_CELLS_PER_CELL, MAP_WEATHER_DENSITY_FULL } from '@open-northland/data';
import {
  MAX_LIST_ENTRIES,
  type ScriptDocument,
  type SubMapId,
  WEATHER_SECTION,
} from '@open-northland/data/map-format';
import { WEATHER_KINDS } from '@open-northland/render/data';
import { commitDocumentEdit, type History } from '../history/index.js';
import {
  type CatalogueText,
  type EditorTerrain,
  type MapModel,
  type ModelPart,
  scopeOf,
} from '../model/index.js';

/** One weather area the map starts with: its kind, its rectangle of nodes and its density. */
export type WeatherArea = ScriptDocument['start']['weather'][number];

/** „Natężenie” as the author sets it (UI.md "Teren"): 0 to 100, which the format stores times
 *  {@link DENSITY_STEP}. Editor design values. */
export const WEATHER_DENSITY = { least: 0, most: 100, initial: 50 } as const;
export const DENSITY_STEP = MAP_WEATHER_DENSITY_FULL / WEATHER_DENSITY.most;

/** The parts of the model an edit of the weather areas touches. */
const WEATHER_PARTS: readonly ModelPart[] = ['terrain'];

/** Throws for an area the map cannot hold: a kind the game lacks, a density past the format's, a
 *  corner off the map's lattice or past the other. */
function assertArea(terrain: EditorTerrain, { weather, min, max, density }: WeatherArea): void {
  const nodesX = terrain.width * HALF_CELLS_PER_CELL;
  const nodesY = terrain.height * HALF_CELLS_PER_CELL;
  const onMap = (hx: number, hy: number) =>
    Number.isInteger(hx) && Number.isInteger(hy) && hx >= 0 && hy >= 0 && hx < nodesX && hy < nodesY;
  if (!WEATHER_KINDS.includes(weather)) throw new RangeError(`weather area: no weather ${weather}`);
  if (!Number.isInteger(density) || density < 0 || density > MAP_WEATHER_DENSITY_FULL)
    throw new RangeError(`weather area: no density ${density}`);
  if (!onMap(min.hx, min.hy) || !onMap(max.hx, max.hy) || min.hx > max.hx || min.hy > max.hy)
    throw new RangeError('weather area: its corners are off the map or crossed');
}

const withAreas = (script: ScriptDocument, weather: readonly WeatherArea[]): ScriptDocument => ({
  ...script,
  start: { ...script.start, weather: [...weather] },
});

/** `script` with `area` after the map's weather areas, so it lies over them where they meet. */
export function withWeatherArea(
  script: ScriptDocument,
  terrain: EditorTerrain,
  area: WeatherArea,
): ScriptDocument {
  assertArea(terrain, area);
  const { weather } = script.start;
  if (weather.length >= MAX_LIST_ENTRIES)
    throw new RangeError(`weather area: the map holds ${weather.length}, the most it takes`);
  return withAreas(script, [...weather, area]);
}

/** `script` with the weather area at `index` replaced by `area`. */
export function withWeatherAreaAt(
  script: ScriptDocument,
  terrain: EditorTerrain,
  index: number,
  area: WeatherArea,
): ScriptDocument {
  assertArea(terrain, area);
  const { weather } = script.start;
  if (weather[index] === undefined) throw new RangeError(`weather area: no area ${index}`);
  return withAreas(
    script,
    weather.map((held, at) => (at === index ? area : held)),
  );
}

/**
 * `script` without the weather area at `index`. A weather line the map keeps as written stands where
 * it stood among the areas: one placed after the area moves up with the areas after it.
 */
export function withoutWeatherArea(script: ScriptDocument, index: number): ScriptDocument {
  const { weather } = script.start;
  if (weather[index] === undefined) throw new RangeError(`weather area: no area ${index}`);
  const moves = (line: ScriptDocument['unparsed'][number]) =>
    line.section === WEATHER_SECTION && line.at !== undefined && line.at > index;
  const next = withAreas(
    script,
    weather.filter((_, at) => at !== index),
  );
  if (!script.unparsed.some(moves)) return next;
  return {
    ...next,
    unparsed: script.unparsed.map((line) => (moves(line) ? { ...line, at: (line.at ?? 0) - 1 } : line)),
  };
}

/** Puts `edit` of the script of the main map or sub-map `subMap`, one of the functions above, in place
 *  as one undo step of the Terrain stage named `step`. */
export function commitWeather(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  edit: (script: ScriptDocument) => ScriptDocument,
  step: CatalogueText,
): void {
  const base = scopeOf(model, subMap).script;
  commitDocumentEdit(model, history, {
    stage: 'terrain',
    subMap,
    step,
    swaps: [{ document: 'script', subMap, base, next: edit(base), parts: WEATHER_PARTS }],
  });
}
