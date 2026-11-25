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
      { seat: 0, type: 'human', tribe: 'viking', colour: 'blue' },
      { seat: 1, type: 'computer', tribe: 'viking', colour: 'red' },
      { seat: 2, type: 'computer', tribe: 'frank', colour: 'yellow' },
      { seat: 3, type: 'computer', tribe: 'frank', colour: 'cyan' },
      { seat: 4, type: 'computer', tribe: 'frank', colour: 'green' },
      { seat: 5, type: 'computer', tribe: 'frank', colour: 'purple' },
    ],
    modules: {
      siege: {
        stronghold: { seat: 5, building: 'barracks', x: 4, y: 2, range: 10 },
        tribe: 'frank',
        jobMix: [
          { job: 'soldier_sword_long', weight: 2 },
          { job: 'soldier_bow_long', weight: 1 },
        ],
        attacks: {
          launches: [
            { atSeconds: 1800, landMen: 10, ships: 0 },
            { atSeconds: 3600, landMen: 20, ships: 1, notice: { title: 't1' } },
          ],
          repeat: {
            everySeconds: 1200,
            waves: [
              { landMen: 30, ships: 1 },
              { landMen: 40, ships: 0 },
            ],
          },
          endDeadPct: 80,
          endAfterSeconds: 600,
          targets: [
            { seat: 0, raider: 3, x: 1, y: 1, landings: [{ spawnX: 0, spawnY: 0, x: 1, y: 0 }] },
            { seat: 1, raider: 4, x: 5, y: 3, landings: [] },
          ],
          notice: { title: 't1' },
        },
        guard: {
          base: 100,
          perSeatStep: 5,
          stepSeconds: 1800,
          perSeatMax: 30,
          refill: { everySeconds: 40, baseMen: 2, stepMen: 1, stepSeconds: 900, maxMen: 16 },
        },
        landings: { vehicle: 'ship_small', menPerShip: 20, revealNodes: 12 },
        catapults: { respawnSeconds: 600 },
        builders: { count: 8 },
        porters: { count: 3, vehicle: 'handcart', x: 4, y: 2, radius: 40 },
        towerGarrison: { slots: [{ job: 'soldier_bow_short', count: 4 }] },
      },
    },
  });
}
