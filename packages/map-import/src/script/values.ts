import { INT32_MAX, INT32_MIN, SEAT_MAX, UINT32_MAX } from '@open-northland/data';
import { type MaskName, type MaskTable, maskNames, TextId } from '@open-northland/map-format';
import { Unstorable } from './report.js';

/** Whether `value` is a number the game reads: a signed 32-bit integer. */
export function isInt32(value: number): boolean {
  return Number.isInteger(value) && value >= INT32_MIN && value <= INT32_MAX;
}

/** A campaign pair number as `mapcampaignid` reads it (formats `ini/map-type.ts`): one past 32 bits
 *  wraps, so both sides of a pair agree. Anything but an integer stays for the format to refuse. */
export function campaignNumber(value: number): number {
  return Number.isSafeInteger(value) ? value | 0 : value;
}

/** Whether `value` is a count, range or time the format stores: an integer from 0. */
export function isCount(value: number): boolean {
  return isInt32(value) && value >= 0;
}

/** Whether `value` is an amount the format stores: an integer from 1. */
export function isAmount(value: number): boolean {
  return isInt32(value) && value >= 1;
}

/** Whether script player `player` is a seat: 0..19, one per sim player. */
export function isSeat(player: number): boolean {
  return Number.isInteger(player) && player >= 0 && player <= SEAT_MAX;
}

/** The names of the bits mask `mask` of `table` sets, or undefined for a number that is no 32-bit mask. */
export function maskNamesOf<Table extends MaskTable>(
  table: Table,
  mask: number,
): MaskName<Table>[] | undefined {
  if (!Number.isInteger(mask) || mask < 0 || mask > UINT32_MAX) return undefined;
  return maskNames(table, mask);
}

/** The names of the bits mask `mask` of `table` sets; throws {@link Unstorable} for a number that is no
 *  32-bit mask. */
export function namesOfMask<Table extends MaskTable>(table: Table, mask: number): MaskName<Table>[] {
  const names = maskNamesOf(table, mask);
  if (names === undefined) throw new Unstorable('valueOutOfRange');
  return names;
}

/** The text id of string `stringId` of the map's string tables, or undefined past the format's id range. */
export function textIdOf(stringId: number | string): TextId | undefined {
  return TextId.safeParse(`t${stringId}`).data;
}
