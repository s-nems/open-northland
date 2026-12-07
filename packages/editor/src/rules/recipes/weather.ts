import type { SubMapId } from '@open-northland/data';
import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import {
  type ActionLine,
  type AreaId,
  NEUTRAL_TINT_COLOUR,
  type Place,
  type SquareId,
  type TintColour,
} from '@open-northland/map-format';
import { type MapContent, scopeOf } from '../../model/index.js';
import { RANGE_MAX } from '../slots.js';
import { type Trigger, triggerLines } from './trigger.js';
import {
  type FolderChoice,
  type PlaceChoice,
  type RecipeEdit,
  type RecipeRule,
  type RecipeWriter,
  writeRecipe,
} from './writer.js';

/**
 * The light over the whole map, by the colour the shipped scripts write for that mood
 * (docs/formats/SCRIPT-TINTS.md): an editor design table of observed colours, `normal` the neutral
 * one the corpus's resets write.
 */
export const LIGHT_MOODS = {
  normal: NEUTRAL_TINT_COLOUR,
  sunlight: '#968a79',
  overcast: '#727272',
  sunset: '#806759',
  evening: '#675e57',
  night: '#484848',
} as const satisfies Readonly<Record<string, TintColour>>;
export type LightMood = keyof typeof LIGHT_MOODS;

/** The weather a square takes: rain or snow at a density as the line stores it, or none. */
export type Sky = { readonly kind: 'rain' | 'snow'; readonly density: number } | { readonly kind: 'clear' };

/** What „Pogoda i światło” asks. */
export interface WeatherChange {
  /** The new weather; null keeps it. */
  readonly sky: Sky | null;
  /** Where the weather changes: a square, or the whole map. */
  readonly where: PlaceChoice<'square'> | 'wholeMap';
  /** The new light over the whole map; null keeps it. */
  readonly light: LightMood | null;
  readonly trigger: Trigger;
  /** How long it lasts before the weather clears and the light turns normal; null for good. */
  readonly seconds: number | null;
}

/** The names the recipe writes in the author's language: its folder's, the change's and the return's
 *  rules, and the places that cover the whole map. */
interface WeatherNames {
  readonly folder: FolderChoice;
  readonly rule: string;
  readonly back: string;
  readonly wholeMap: string;
}

/** A tint's disc reaches `range >> 1` less one cells from its centre, so a range of the map's width and
 *  height and this many more covers every cell from the middle. */
const WHOLE_MAP_MARGIN = 4;

/** The place of `kind` that covers the whole of a map `width` by `height` cells from its middle node:
 *  one the script holds already, else a new one named `label`. */
function wholeMapPlace<Kind extends 'square' | 'area'>(
  writer: RecipeWriter,
  kind: Kind,
  size: { readonly width: number; readonly height: number },
  label: string,
): (Kind extends 'square' ? SquareId : AreaId) | null {
  // The middle node of the map's half-cell lattice.
  const hx = (size.width * HALF_CELLS_PER_CELL) / 2;
  const hy = (size.height * HALF_CELLS_PER_CELL) / 2;
  const reach = Math.min(
    RANGE_MAX,
    kind === 'square' ? Math.max(size.width, size.height) : size.width + size.height + WHOLE_MAP_MARGIN,
  );
  const sizeOf = (place: Place): number | null => (place.kind === 'point' ? null : place.range);
  const covers = (place: Place): boolean =>
    place.kind === kind && place.hx === hx && place.hy === hy && sizeOf(place) === reach;
  const held = writer.script().places.find(covers);
  const choice: PlaceChoice =
    held !== undefined
      ? { held: held.id }
      : kind === 'square'
        ? { place: { kind: 'square', hx, hy, range: reach }, label }
        : { place: { kind: 'area', hx, hy, range: reach }, label };
  // The place is of `kind`, so its id takes that kind's prefix.
  return writer.place(choice) as (Kind extends 'square' ? SquareId : AreaId) | null;
}

/**
 * „Pogoda i światło”: once the trigger holds, the square or the whole map takes the weather and the
 * whole map the light, the corpus's 306 rules of `setWeather` and `tintArea`; for a time, the rule
 * switches on a second one that clears the weather and turns the light normal once the time is gone.
 */
export function weatherChange(
  map: MapContent,
  subMap: SubMapId | null,
  values: WeatherChange,
  names: WeatherNames,
): RecipeEdit {
  if (values.sky === null && values.light === null)
    throw new RangeError('rules: a weather change changes the weather or the light');
  const { terrain } = scopeOf(map, subMap);
  const size = { width: terrain.width, height: terrain.height };
  return writeRecipe(map, subMap, names.folder, (writer) => {
    const conditions = triggerLines(writer, values.trigger);
    const { sky, light, seconds } = values;
    const square =
      sky === null
        ? undefined
        : values.where === 'wholeMap'
          ? wholeMapPlace(writer, 'square', size, names.wholeMap)
          : writer.place(values.where);
    const area = light === null ? undefined : wholeMapPlace(writer, 'area', size, names.wholeMap);
    const ids = writer.ruleIds(seconds === null ? 1 : 2);
    const [id, back] = ids ?? [];
    if (conditions === null || square === null || area === null || id === undefined) return [];
    const weather = (to: Sky): ActionLine[] =>
      square === undefined
        ? []
        : [
            to.kind === 'clear'
              ? { kind: 'setWeather', square, weather: 'rain', density: 0 }
              : { kind: 'setWeather', square, weather: to.kind, density: to.density },
          ];
    const tint = (colour: TintColour): ActionLine[] =>
      area === undefined ? [] : [{ kind: 'tintArea', area, tint: colour, landOnly: false }];
    const changed: ActionLine[] = [
      ...(sky === null ? [] : weather(sky)),
      ...(light === null ? [] : tint(LIGHT_MOODS[light])),
    ];
    const rules: RecipeRule[] = [
      {
        id,
        label: names.rule,
        active: true,
        conditions,
        actions: back === undefined ? changed : [...changed, { kind: 'switchOnRule', rule: back }],
      },
    ];
    if (back === undefined || seconds === null) return rules;
    const restored: ActionLine[] = [...weather({ kind: 'clear' }), ...tint(LIGHT_MOODS.normal)];
    return [
      ...rules,
      {
        id: back,
        label: names.back,
        active: false,
        conditions: [{ kind: 'timePassed', seconds }],
        actions: restored,
      },
    ];
  });
}
