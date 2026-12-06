import type { PeopleIndex, PlayedPair } from '@open-northland/data';
import { pairOfUnit } from '@open-northland/editor/objects';
import {
  type LoweredFigure,
  type LoweringNames,
  type Monster,
  type Person,
  type ScriptDocument,
  ScriptNotLowered,
  seatTribes,
} from '@open-northland/map-format';

/** The tribe and job the content plays a placed person or monster as; undefined for a man of no people
 *  and for one the content has no job for. */
export type PairOf = (unit: Person | Monster) => PlayedPair | undefined;

/** The {@link PairOf} of the units of `script`, whose seats give a person that names no people his. */
export function playedPairs(script: Pick<ScriptDocument, 'seats'>, played: PeopleIndex): PairOf {
  const tribes = seatTribes(script);
  return (unit) => pairOfUnit(unit, tribes(unit.seat), played);
}

/** The tribe, job and what beside it the lowering of `script` names placed person `unit` by, as the world
 *  built from the documents holds him; undefined for a man of no people and for one the content has no
 *  job for. */
export function loweredPerson(
  names: Pick<LoweringNames, 'figure'>,
  script: Pick<ScriptDocument, 'seats'>,
  unit: Person,
): LoweredFigure | undefined {
  if (unit.noPeople === true) return undefined;
  const { tribe, profession, hero, stage, sex } = unit;
  const figure = { tribe, profession, hero, stage, sex, weapon: unit.equipment?.weapon };
  try {
    return names.figure(figure, seatTribes(script)(unit.seat), unit.id);
  } catch (error) {
    if (error instanceof ScriptNotLowered) return undefined;
    throw error;
  }
}
