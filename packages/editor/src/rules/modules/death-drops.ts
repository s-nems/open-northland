import { MAP_DEATH_DROPS_BOUNDS } from '@open-northland/data';
import type { ScriptDocument, Seat } from '@open-northland/data/map-format';
import {
  type ModuleEdit,
  type ModuleOf,
  moduleEdit,
  moduleOf,
  moduleStep,
  refusedModuleEdit,
  switchModule,
} from './module.js';
import { computerSeats, type SeatListRefusal, toggledSeat } from './seats.js';

// The death drops of a map's modules (the „Łupy po poległych” form of the Mechaniki tab): a fallen
// character of a withheld seat drops nothing, everything it wore and carried stays with its bones.

export type DeathDrops = ModuleOf<'deathDrops'>;
export type DeathDropsEdit = ModuleEdit<SeatListRefusal>;

const { seats: mostSeats, minEntries } = MAP_DEATH_DROPS_BOUNDS;

/** Death drops to switch on: the computer's seats withhold theirs. Null on a map without seats. */
export function blankDeathDrops(script: ScriptDocument): DeathDrops | null {
  const withheldSeats = computerSeats(script);
  return withheldSeats.length === 0 ? null : { withheldSeats };
}

/** Switches the death drops on with `drops`, which a form kept or {@link blankDeathDrops} made, or off
 *  for null. */
export function switchDeathDrops(script: ScriptDocument, drops: DeathDrops | null): DeathDropsEdit {
  return switchModule(script, 'deathDrops', drops);
}

/** Seat `seat`'s fallen drop nothing, or drop again what they carried; the last seat stays (`last`). */
export function setWithheldSeat(script: ScriptDocument, seat: Seat, on: boolean): DeathDropsEdit {
  const drops = moduleOf(script, 'deathDrops');
  const step = moduleStep('deathDrops', on ? 'addSeat' : 'deleteSeat', { seat });
  const seats = toggledSeat(drops.withheldSeats, seat, on, { least: minEntries, most: mostSeats });
  if (typeof seats === 'string') return refusedModuleEdit(script, step, seats);
  const next = seats === drops.withheldSeats ? drops : { withheldSeats: [...seats] };
  return moduleEdit(script, 'deathDrops', next, step);
}
