import { Seat } from '@open-northland/data';
import { z } from 'zod';

/** What a seat field holds in a rule for each seat: the seat the rule runs for. */
export const THIS_SEAT = 'thisSeat';

/** A seat, or the seat a rule for each seat runs for. */
export const RuleSeat = z.union([Seat, z.literal(THIS_SEAT)]);

/** What a script holds of its seats and of the seats its rules run for. */
interface SeatSource {
  readonly seats: readonly { readonly seat: number }[];
  readonly folders: readonly {
    readonly rules: readonly { readonly seats?: readonly number[] | undefined }[];
  }[];
}

/** The seats a thing each seat has one of is held for, ascending: the roster's seats and every
 *  seat a rule runs for. */
export function ownerSeats(script: SeatSource): number[] {
  const seats = new Set(script.seats.map(({ seat }) => seat));
  for (const { rules } of script.folders)
    for (const { seats: own } of rules) for (const seat of own ?? []) seats.add(seat);
  return [...seats].sort((a, b) => a - b);
}
