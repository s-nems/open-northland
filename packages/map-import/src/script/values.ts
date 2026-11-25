import { INT32_MAX, INT32_MIN, SEAT_MAX } from '@open-northland/data/map-format';

/** Whether `value` is a number the game reads: a signed 32-bit integer. */
export function isInt32(value: number): boolean {
  return Number.isInteger(value) && value >= INT32_MIN && value <= INT32_MAX;
}

/** Whether `value` is a count, range or time the format stores: an integer from 0. */
export function isCount(value: number): boolean {
  return isInt32(value) && value >= 0;
}

/** Whether `value` is an amount the format stores: an integer from 1. */
export function isAmount(value: number): boolean {
  return isInt32(value) && value >= 1;
}

/** Whether script player `player` is a seat: 0..15, one per sim player. */
export function isSeat(player: number): boolean {
  return Number.isInteger(player) && player >= 0 && player <= SEAT_MAX;
}
