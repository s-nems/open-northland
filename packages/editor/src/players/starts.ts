import type { Seat } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';
import type { BuildingHouse } from '../objects/building-house.js';

type Unit = ScriptDocument['units'][number];

/** Whether a placed building of `house` is a headquarters. */
export type HeadquartersTest = (house: BuildingHouse) => boolean;

/** What a seat owns on the map: how many units. Its start is its headquarters (`startOf`). */
export interface SeatHoldings {
  readonly units: number;
}

/** Per seat that owns a unit, how many it owns; a unit of the wild owns for no seat. One pass. */
export function seatHoldings(units: readonly Unit[]): ReadonlyMap<Seat, SeatHoldings> {
  const holdings = new Map<Seat, { units: number }>();
  for (const unit of units) {
    if (unit.seat === 'wild') continue;
    const seat = holdings.get(unit.seat);
    if (seat === undefined) holdings.set(unit.seat, { units: 1 });
    else seat.units += 1;
  }
  return holdings;
}
