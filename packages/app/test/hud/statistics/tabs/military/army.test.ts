import { components } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  armyKindOf,
  armyRows,
  armySummary,
  noArmy,
} from '../../../../../src/hud/statistics/tabs/military/army.js';
import { combatSummary, noPeople, seatPerson } from '../../../../support/statistics.js';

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

  it('places a monster under monsters whatever its job, and leaves out who does not fight', () => {
    expect(armyKindOf(seatPerson(1, { kind: 'soldier', monster: true }))).toBe('monster');
    expect(armyKindOf(seatPerson(2, { kind: 'woman' }))).toBeNull();
  });

  it('sums the fighters now off the table, the fallen soldiers as the fights chart counts them', () => {
    const rows = armyRows([soldier(1, SWORD), soldier(2, SWORD)], {
      ...noPeople(),
      soldier: new Map([[BOW_ONLY, 4]]),
    });
    const combat = combatSummary({
      soldiersTrained: 9,
      enemySoldiersKilled: [
        { weaponGood: SWORD, armorGood: undefined, killed: 5 },
        { weaponGood: undefined, armorGood: undefined, killed: 2 },
      ],
      enemyBuildingsRazed: new Map([
        [7, 1],
        [8, 2],
      ]),
    });
    const summary = armySummary(rows, combat, { soldiersDied: 6 });
    expect(summary).toEqual({ now: 2, trained: 9, lost: 6, killed: 7, razed: 3 });
    expect(noArmy(summary)).toBe(false);
    expect(noArmy(armySummary([], combatSummary(), { soldiersDied: 0 }))).toBe(true);
  });
});
