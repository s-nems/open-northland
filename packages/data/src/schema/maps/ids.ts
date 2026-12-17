import { z } from 'zod';
import { ID_DIGITS } from '../../map-folder/limits.js';
import { MAP_PLAYER_SLOTS } from './terrain/layers.js';

/** `n` of a numbered id: a decimal integer without leading zeros, at most {@link ID_DIGITS} digits. */
export const ID_NUMBER = `(0|[1-9][0-9]{0,${ID_DIGITS - 1}})`;

/** An id `<prefix><n>`, typed as the template literal the editor names it by; `number` is the pattern
 *  of its `n` where it is narrower than {@link ID_NUMBER}. */
export function numberedId<const Prefix extends string>(prefix: Prefix, number: string = ID_NUMBER) {
  return z.templateLiteral([prefix, z.number()]).check(z.regex(new RegExp(`^${prefix}${number}$`)));
}

export const SubMapId = numberedId('s');
export type SubMapId = z.infer<typeof SubMapId>;
/** The most sub-maps one map joins; the content maps hold at most a handful. */
export const MAX_SUB_MAPS = 256;

/** How many hex digits of its bytes' SHA-256 name an asset. */
export const ASSET_ID_HEX_DIGITS = 16;
/** The first lowercase hex digits of the SHA-256 of the asset's stored bytes. */
export const AssetId = z.string().regex(new RegExp(`^[0-9a-f]{${ASSET_ID_HEX_DIGITS}}$`));
export type AssetId = z.infer<typeof AssetId>;

/** The highest seat: seats are the script numbers 0..19, one per sim player. */
export const SEAT_MAX = MAP_PLAYER_SLOTS - 1;
export const Seat = z.number().int().min(0).max(SEAT_MAX);
export type Seat = z.infer<typeof Seat>;
