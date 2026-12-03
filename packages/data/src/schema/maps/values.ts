import { z } from 'zod';
import { CHEST_TYPE_NAMES } from '../../catalog/chest-types.js';
import { MAX_MAP_POINT, MAX_NAME_CHARS } from '../../map-modules/limits.js';
import { MapDiplomacy } from './script.js';

/** The game reads a script number as a 32-bit integer: signed, or unsigned for a mask. */
export const INT32_MIN = -(2 ** 31);
export const INT32_MAX = 2 ** 31 - 1;
export const UINT32_MAX = 2 ** 32 - 1;

export const Int32 = z.number().int().min(INT32_MIN).max(INT32_MAX);
/** A count, range, time or amount from 0. */
export const Count = z.number().int().min(0).max(INT32_MAX);
/** An amount of at least one. */
export const Amount = z.number().int().min(1).max(INT32_MAX);
/** A coordinate of a half-cell node that must lie on the map, which the fit checks hold it to. */
export const MapPoint = z.number().int().min(0).max(MAX_MAP_POINT);

/** Also the most characters of a terrain dictionary's name, and of the check id and the subject of an
 *  intended mark. */
export { MAX_NAME_CHARS };

/** How one seat stands towards another. */
export const Stance = MapDiplomacy.shape.state;

/** A content record by name: an IR slug, a `[GfxHouse]` EditName or a `[GfxLandscape]` EditName.
 *  Whether the running data pack holds it is checked apart from the document's shape. */
export const ContentName = z.string().min(1).max(MAX_NAME_CHARS);

/** A chest's contents type, by its name in the chest table: a chest of the terrain, or one a rule lays. */
export const ChestType = z.enum(CHEST_TYPE_NAMES);

/** The `DIPLOMACY_STATE_*` code of the first stance; the others follow in order. */
const FIRST_STANCE_CODE = 1;

/** The `DIPLOMACY_STATE_*` code of `stance`. */
export function stanceCode(stance: z.infer<typeof Stance>): number {
  return Stance.options.indexOf(stance) + FIRST_STANCE_CODE;
}

/** The stance of `DIPLOMACY_STATE_*` code `code`, or undefined when it is none. */
export function stanceOfCode(code: number): z.infer<typeof Stance> | undefined {
  return Stance.options[code - FIRST_STANCE_CODE];
}
