import { ScriptDocument } from '@open-northland/data/map-format';
import { rulesScript } from './rules.js';

/** The fixture map's cells, which a new siege's points stand in the middle of. */
export const SIEGE_CELLS = { width: 3, height: 2 } as const;

/**
 * The rules script on six seats with a siege that holds every part: seat 5's stronghold raids seat 0
 * from seat 3 and seat 1 from seat 4, two scheduled launches, the second with its own notice, then a
 * cycle of two waves. Seat 2 plays no part. The attack notice and the second launch's own notice
 * name the fixture's one text, `t1`.
 */
export function siegeScript(): ScriptDocument {
  return ScriptDocument.parse({
    ...rulesScript(),
    seats: [
      { seat: 0, control: 'human', tribe: 'viking', color: 'blue' },
      { seat: 1, control: 'computer', tribe: 'viking', color: 'red' },
      { seat: 2, control: 'computer', tribe: 'frank', color: 'yellow' },
      { seat: 3, control: 'computer', tribe: 'frank', color: 'cyan' },
      { seat: 4, control: 'computer', tribe: 'frank', color: 'green' },
      { seat: 5, control: 'computer', tribe: 'frank', color: 'purple' },
    ],
    modules: {
      siege: {
        stronghold: { seat: 5, houseType: 'barracks', at: { hx: 4, hy: 2 }, range: 10 },
        tribe: 'frank',
        jobMix: [
          { job: 'soldier_sword_long', weight: 2 },
          { job: 'soldier_bow_long', weight: 1 },
        ],
        attacks: {
          launches: [
            { landPeople: 10, ships: 0, atSeconds: 1800 },
            { landPeople: 20, ships: 1, atSeconds: 3600, notice: { title: 't1' } },
          ],
          repeat: {
            everySeconds: 1200,
            waves: [
              { landPeople: 30, ships: 1 },
              { landPeople: 40, ships: 0 },
            ],
          },
          endDeadPct: 80,
          endAfterSeconds: 600,
          targets: [
            {
              seat: 0,
              raider: 3,
              at: { hx: 1, hy: 1 },
              landings: [{ spawn: { hx: 0, hy: 0 }, at: { hx: 1, hy: 0 } }],
            },
            { seat: 1, raider: 4, at: { hx: 5, hy: 3 } },
          ],
          notice: { title: 't1' },
        },
        guard: {
          base: 100,
          perSeatStep: 5,
          stepSeconds: 1800,
          perSeatMax: 30,
          refill: { everySeconds: 40, basePeople: 2, stepPeople: 1, stepSeconds: 900, maxPeople: 16 },
        },
        landings: { vehicleType: 'ship_small', peoplePerShip: 20, revealNodes: 12 },
        catapults: { respawnSeconds: 600 },
        builders: { count: 8 },
        porters: { count: 3, vehicleType: 'handcart', at: { hx: 4, hy: 2 }, rangeNodes: 40 },
        towerGarrison: { posts: [{ job: 'soldier_bow_short', count: 4 }] },
      },
    },
  });
}
