import type { PeopleIndex, PlayedPair } from '@open-northland/data';
import { pairOfUnit } from '@open-northland/editor/objects';
import { type Monster, type Person, type ScriptDocument, seatTribes } from '@open-northland/map-format';

/** The tribe and job the content plays a placed person or monster as; undefined for a man of no people
 *  and for one the content has no job for. */
export type PairOf = (unit: Person | Monster) => PlayedPair | undefined;

/** The {@link PairOf} of the units of `script`, whose seats give a person that names no people his. */
export function playedPairs(script: Pick<ScriptDocument, 'seats'>, played: PeopleIndex): PairOf {
  const tribes = seatTribes(script);
  return (unit) => pairOfUnit(unit, tribes(unit.seat), played);
}
