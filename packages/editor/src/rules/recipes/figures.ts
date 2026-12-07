import type { Figure, PeopleIndex, Seat } from '@open-northland/data';
import { type ScriptDocument, seatTribes } from '@open-northland/map-format';
import { figureOfPair } from '../../objects/played.js';

/** The figure a line of `seat` names men of people `tribe` and trade `job` by, as the content plays
 *  them; a pair that names nobody is a caller's error. */
export function figureFor(
  script: ScriptDocument,
  seat: Seat,
  tribe: string,
  job: string,
  people: PeopleIndex,
): Figure {
  const figure = figureOfPair({ tribe, job }, seatTribes(script)(seat), people);
  if (figure === undefined) throw new RangeError(`rules: ${tribe} has nobody of job ${job}`);
  return figure;
}

/** The people of a vehicle a line gives `seat`, as the line stores it: left out where it is the seat's
 *  own. */
export function vehicleTribe(script: ScriptDocument, seat: Seat, tribe: string): { tribe?: string } {
  return seatTribes(script)(seat) === tribe ? {} : { tribe };
}

/** `figure` as a line that permits, discovers or asks of a profession names it: a soldier is one job
 *  whatever weapon his class fights with, so the weapon is left out. */
export function professionFigure(figure: Figure): Figure {
  if (!('weapon' in figure)) return figure;
  const { weapon: _class, ...profession } = figure;
  return profession;
}
