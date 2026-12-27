import type { Seat } from '@open-northland/data';
import { element, setStyleVar, write } from '@open-northland/ui/parts/dom';
import { type SeatColor, seatChipOf } from '../../shell/seat-ink.js';
import type { PlayersView } from './view.js';

/** Show in `chip` the number of `seat` on its lobby colour. */
export function showSeatChip(chip: HTMLElement, seat: Seat, colour: SeatColor): void {
  const { fill, ink } = seatChipOf(colour);
  setStyleVar(chip, '--editor-seat-fill', fill);
  setStyleVar(chip, '--editor-seat-ink', ink);
  write(chip, String(seat));
}

/** A seat's chip in a line that names it: its number on its lobby colour, bare for a seat the map lacks. */
export function seatBadge(view: PlayersView, seat: Seat): HTMLElement {
  const badge = element('span', 'editor-players__badge');
  const entry = view.script.seats.find((row) => row.seat === seat);
  if (entry === undefined) write(badge, String(seat));
  else showSeatChip(badge, seat, entry.color);
  return badge;
}
