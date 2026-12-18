import { Seat } from '@open-northland/data';
import { z } from 'zod';
import type { ScriptDocument } from './document.js';

/** What a seat field holds in a rule for each seat: the seat the rule runs for. */
export const THIS_SEAT = 'thisSeat';

/** A seat, or the seat a rule for each seat runs for. */
export const RuleSeat = z.union([Seat, z.literal(THIS_SEAT)]);

/** What {@link ownerSeats} reads of a script. */
type SeatSource = Pick<ScriptDocument, 'folders' | 'groups' | 'units' | 'places'>;

/** The ids of the counters, groups, places and tributes each seat has one of. */
export function perSeatIds(
  script: Pick<ScriptDocument, 'places' | 'groups' | 'counters' | 'tributes'>,
): Set<string> {
  const ids = new Set<string>();
  for (const list of [script.places, script.groups, script.counters ?? [], script.tributes])
    for (const thing of list) if ('perSeat' in thing && thing.perSeat === true) ids.add(thing.id);
  return ids;
}

/**
 * The seats a thing each seat has one of is held for, ascending: every seat a rule runs for, the seat
 * of every unit placed in a group each seat has one of, and every seat a place holds a node for. A
 * seat of the roster none of them names has none, so it takes no counter and no tribute slot.
 */
export function ownerSeats(script: SeatSource): number[] {
  const seats = new Set<number>();
  for (const { rules } of script.folders)
    for (const { seats: own } of rules) for (const seat of own ?? []) seats.add(seat);
  const owned = new Set(script.groups.filter((group) => group.perSeat === true).map((group) => group.id));
  for (const unit of script.units)
    if (typeof unit.seat === 'number' && 'group' in unit && unit.group !== undefined && owned.has(unit.group))
      seats.add(unit.seat);
  for (const place of script.places)
    if (place.kind !== 'square') for (const { seat } of place.seatNodes ?? []) seats.add(seat);
  return [...seats].sort((a, b) => a - b);
}
