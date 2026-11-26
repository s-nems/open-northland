import type { ScriptDocument, Seat } from '@open-northland/data/map-format';

type Unit = ScriptDocument['units'][number];

/** Whether a placed building's `[GfxHouse]` record, `house` at `level`, is a headquarters. */
export type HeadquartersTest = (house: string, level: number) => boolean;

/** What a seat owns on the map: how many units, and its start. */
export interface SeatHoldings {
  readonly units: number;
  readonly start: Unit;
}

/**
 * Per seat that owns a unit, how many it owns and its start (FORMAT.md "Places, groups, units"): its
 * first headquarters building in `units` order, otherwise its first unit. One pass over the units; a
 * unit of the wild owns for no seat.
 */
export function seatHoldings(
  units: readonly Unit[],
  isHeadquarters: HeadquartersTest,
): ReadonlyMap<Seat, SeatHoldings> {
  const held = new Map<Seat, { units: number; first: Unit; headquarters: Unit | undefined }>();
  for (const unit of units) {
    if (unit.seat === 'wild') continue;
    const seat = held.get(unit.seat);
    const headquarters =
      unit.kind === 'building' && isHeadquarters(unit.house, unit.level) ? unit : undefined;
    if (seat === undefined) held.set(unit.seat, { units: 1, first: unit, headquarters });
    else {
      seat.units += 1;
      seat.headquarters ??= headquarters;
    }
  }
  const holdings = new Map<Seat, SeatHoldings>();
  for (const [seat, { units: count, first, headquarters }] of held) {
    holdings.set(seat, { units: count, start: headquarters ?? first });
  }
  return holdings;
}
