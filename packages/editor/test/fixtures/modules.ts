import { ScriptDocument } from '@open-northland/data/map-format';
import { rulesScript } from './rules.js';

/**
 * The rules script with the add-ons the siege map of the content holds besides its siege, in short:
 * seats 1 and 2 get gear in two steps, the first with a notice naming the fixture's one text `t1`, seat
 * 2 has a named hero, the fallen of seats 1 and 2 drop nothing, and the computer starts without
 * soldiers.
 */
export function modulesScript(): ScriptDocument {
  return ScriptDocument.parse({
    ...rulesScript(),
    modules: {
      gearSchedule: {
        seats: [1, 2],
        steps: [
          {
            atSeconds: 3600,
            notice: { title: 't1' },
            grants: [{ goods: ['armor_wool', 'armor_leather'] }, { goods: ['shoes'] }],
            weaponUpgrades: [{ from: 'spear_wooden', to: 'spear_iron' }],
          },
          { atSeconds: 6300, grants: [{ goods: ['armor_chain'], chancePct: 50, extraChancePct: 10 }] },
        ],
      },
      heroes: {
        placed: [
          {
            seat: 2,
            job: 'soldier_sword_long',
            tribe: 'frank',
            x: 4,
            y: 2,
            hitpoints: 30_000,
            equipment: ['sword_long', 'armor_plate'],
            name: 't1',
            hero: true,
            scalePct: 120,
          },
        ],
      },
      deathDrops: { withheldSeats: [1, 2] },
      demobilizedStart: {},
    },
  });
}
