import { components } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { armyRows } from '../../../../../src/hud/statistics/tabs/military/army.js';
import { noPeople, seatPerson } from '../../../../support/statistics.js';

const SWORD = 40;
const SHIELD = 41;
const BOW = 42;
const SWORD_SHIELD = components.soldierKitKey(SWORD, SHIELD);
const BOW_ONLY = components.soldierKitKey(BOW, undefined);
const BARE = components.soldierKitKey(undefined, undefined);

const soldier = (id: number, weapon?: number, armor?: number) =>
  seatPerson(id, {
    kind: 'soldier',
    held: [
      ...(weapon === undefined ? [] : [{ goodType: weapon, slot: 'weapon' as const }]),
      ...(armor === undefined ? [] : [{ goodType: armor, slot: 'armor' as const }]),
    ],
  });

describe('army rows', () => {
  it('counts the fighters alive by kind and kit and joins the losses of the same kit', () => {
    const people = [
      soldier(3, SWORD, SHIELD),
      soldier(1, SWORD, SHIELD),
      soldier(2),
      seatPerson(4, { kind: 'hero' }),
      seatPerson(5, { kind: 'soldier', monster: true }),
      seatPerson(6, { kind: 'worker' }),
    ];
    const losses = {
      ...noPeople(),
      soldier: new Map([
        [SWORD_SHIELD, 2],
        [BOW_ONLY, 3],
      ]),
      hero: new Map([[BARE, 1]]),
    };
    const rows = armyRows(people, losses);
    expect(rows.map((row) => [row.key, row.alive, row.lost])).toEqual([
      [`soldier:${BARE}`, [2], 0],
      [`soldier:${SWORD_SHIELD}`, [1, 3], 2],
      [`soldier:${BOW_ONLY}`, [], 3],
      [`hero:${BARE}`, [4], 1],
      [`monster:${BARE}`, [5], 0],
    ]);
    const swords = rows.find((row) => row.key === `soldier:${SWORD_SHIELD}`);
    expect(swords).toMatchObject({ weaponGood: SWORD, armorGood: SHIELD });
  });
});
