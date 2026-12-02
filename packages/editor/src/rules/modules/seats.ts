import type { Seat } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/data/map-format';

/** Why a seat list stayed as it was: it lists as many seats as it may (`full`), or would list fewer
 *  than it must (`last`). */
export type SeatListRefusal = 'full' | 'last';

/**
 * `seats` with `seat` added in its ascending place, or taken out everywhere it is listed; `seats`
 * itself when it lists the seat already, or does not list one taken out. A list at `most` takes no
 * seat and one at `least` loses none.
 */
export function toggledSeat(
  seats: readonly Seat[],
  seat: Seat,
  on: boolean,
  { least, most }: { readonly least: number; readonly most: number },
): readonly Seat[] | SeatListRefusal {
  if (seats.includes(seat) === on) return seats;
  if (!on) {
    const rest = seats.filter((listed) => listed !== seat);
    return rest.length < least ? 'last' : rest;
  }
  if (seats.length >= most) return 'full';
  const after = seats.findIndex((listed) => listed > seat);
  return after < 0 ? [...seats, seat] : [...seats.slice(0, after), seat, ...seats.slice(after)];
}

/** The seats a new gear schedule or death drops list names: every seat the computer runs, or the last
 *  seat when none is; none on a map without seats. Editor design value: the content's siege map gives
 *  both to the seats of its computer stronghold. */
export function computerSeats(script: ScriptDocument): Seat[] {
  const computer = script.seats.filter((entry) => entry.control === 'computer').map((entry) => entry.seat);
  const last = script.seats.at(-1);
  if (computer.length > 0) return computer;
  return last === undefined ? [] : [last.seat];
}
