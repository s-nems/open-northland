import { HALF_CELLS_PER_CELL } from '../schema/maps/terrain/file.js';

// The bounds a map folder's own file, a map's plans and the map format share, so a map the format
// takes lowers to rows the game takes.

/** The longest time a plan may name, in seconds: a hundred hours of play. */
export const MAX_SCHEDULE_SECONDS = 360_000;
/** The largest half-cell coordinate a map point may name; the fit checks hold it to the map. */
export const MAX_MAP_POINT = 4096;
/** The most characters of a content name a map or a map folder's file holds: a slug or an EditName.
 *  The content's longest name has 38. */
export const MAX_NAME_CHARS = 256;
/** The most digits `n` of a numbered id has, a text id's among them. */
export const ID_DIGITS = 9;
/** The largest `n` of a numbered id, so the largest string id a map folder's file names. */
export const MAX_ID_NUMBER = 10 ** ID_DIGITS - 1;

/** The most options a map gives the player before the game, and the fewest and the most choices of one. */
export const MAX_MAP_OPTIONS = 16;
export const OPTION_CHOICES = { min: 2, max: 8 } as const;

/** A map's size in cells. */
export interface MapCells {
  readonly width: number;
  readonly height: number;
}

/** Whether the half-cell node lies on a map of `size`. */
export const mapHoldsNode = (size: MapCells, hx: number, hy: number): boolean =>
  hx >= 0 && hy >= 0 && hx < size.width * HALF_CELLS_PER_CELL && hy < size.height * HALF_CELLS_PER_CELL;
