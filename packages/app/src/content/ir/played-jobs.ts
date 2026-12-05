import { type PlayedJobRows, playedJob } from '@open-northland/data';
import type { PlayedJobOf } from '@open-northland/render';
import type { ContentIr } from './rows.js';

/** The IR's person lanes, heroes, species and weapon rows: what the job a person is played as folds
 *  from. */
function playedJobRows(ir: ContentIr | null): PlayedJobRows {
  return {
    jobs: (ir?.jobs ?? []).flatMap(({ typeId, plays }) => (typeId === undefined ? [] : [{ typeId, plays }])),
    heroes: (ir?.heroes ?? []).flatMap(({ typeId, playedJob, female }) =>
      typeId === undefined || playedJob === undefined
        ? []
        : [{ typeId, playedJob, ...(female === true ? { female } : {}) }],
    ),
    species: (ir?.species ?? []).flatMap(({ typeId, playedJob }) =>
      typeId === undefined || playedJob === undefined ? [] : [{ typeId, playedJob }],
    ),
    weapons: (ir?.weapons ?? []).flatMap(({ typeId, tribeType, jobType, goodType }) =>
      typeId === undefined ? [] : [{ typeId, tribeType, jobType, goodType }],
    ),
  };
}

/** The job a settler is played as, off the IR: a soldier's the class of the weapon he wields, a woman's, a
 *  girl's, a boy's or a baby's for the civilian, a hero's his hero's, a monster's its species'. What his
 *  look, his palette, his arrow and his own sounds key by. */
export function playedJobLookup(ir: ContentIr | null): PlayedJobOf {
  const rows = playedJobRows(ir);
  return (who) => playedJob(rows, who);
}
