import { type ContentSet, parseContentSet } from '@open-northland/data';
import { withLooks } from './looks.js';

export const CATAPULT = 5;
const CATAPULT_JOB = 54;
/** The catapult's weapon row (`weapons.ini` type 21) and attack clip (`viking_catapult_attack`). */
const CATAPULT_WEAPON = 21;
const CATAPULT_MIN_RANGE = 8;
export const CATAPULT_MAX_RANGE = 24;
const ATTACK_ATOMIC = 81;
const ATOMIC_EVENT_ATTACK = 25;
const CATAPULT_CLIP_TICKS = 48;
const VIKING = 1;

/** `base` with an armed viking catapult whose seats take the soldier jobs `crew`, the first of them its
 *  `commanderJob`. */
export function withCatapult(base: ContentSet, crew: readonly [number, ...number[]]): ContentSet {
  return parseContentSet(
    withLooks({
      ...base,
      jobs: [...base.jobs, { typeId: CATAPULT_JOB, id: 'vehicle_catapult' }],
      weapons: [
        ...base.weapons,
        {
          typeId: CATAPULT_WEAPON,
          id: 'catapult',
          tribeType: VIKING,
          jobType: CATAPULT_JOB,
          mainType: 7,
          munitionType: 2,
          speed: 3,
          damageType: 2,
          minRange: CATAPULT_MIN_RANGE,
          maxRange: CATAPULT_MAX_RANGE,
          damage: { '0': 8000, '7': 100 },
        },
      ],
      tribes: base.tribes.map((tribe) =>
        tribe.typeId === VIKING
          ? {
              ...tribe,
              atomicBindings: [
                ...tribe.atomicBindings,
                { jobType: CATAPULT_JOB, atomicId: ATTACK_ATOMIC, animation: 'viking_catapult_attack' },
              ],
            }
          : tribe,
      ),
      atomicAnimations: [
        ...base.atomicAnimations,
        {
          id: 'viking_catapult_attack',
          name: 'viking_catapult_attack',
          length: CATAPULT_CLIP_TICKS,
          events: [{ at: 1, type: ATOMIC_EVENT_ATTACK }],
        },
      ],
      vehicles: [
        {
          typeId: CATAPULT,
          id: 'catapult',
          jobId: CATAPULT_JOB,
          stockSlots: 0,
          logicSize: 1,
          passengerJobs: [...crew],
          commanderJob: crew[0],
          hitpoints: 3000,
        },
      ],
    }),
  );
}
