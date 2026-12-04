import { parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Equipment } from '../../../../src/components/index.js';
import type { Simulation } from '../../../../src/index.js';
import { missionObjects } from '../../../../src/systems/missions/index.js';
import { WEAPON_MAIN_TYPE } from '../../../../src/systems/readviews/index.js';
import { testContent } from '../../../fixtures/content.js';
import { goalSim, holds, PASS_TICKS, POINT, SOLDIER, VIKING } from '../support.js';

/** The counting goals' person match: the soldier's trade with a weapon names the soldiers played as its
 *  class, and without one the unarmed soldier alone. */

const PLAYER = 2;
const COUNTED = 42;
/** Two armed classes of the soldier, each armed by its own good. */
const SWORD = 91;
const BOW = 92;
const SWORDSMAN = 34;
const BOWMAN = 40;
const SWORD_WEAPON = 91;
const BOW_WEAPON = 92;
const ARMED_SOLDIER = { profession: SOLDIER, armed: true } as const;

function content() {
  const base = testContent();
  return parseContentSet({
    ...base,
    goods: [
      ...base.goods,
      { typeId: SWORD, id: 'sword_short', weight: 0, equip: { category: 'weapon' } },
      { typeId: BOW, id: 'bow_short', weight: 0, equip: { category: 'weapon' } },
    ],
    jobs: [
      ...base.jobs,
      { typeId: SWORDSMAN, id: 'soldier_sword_short', plays: ARMED_SOLDIER },
      { typeId: BOWMAN, id: 'soldier_bow_short', plays: ARMED_SOLDIER },
    ],
    weapons: [
      ...base.weapons,
      {
        typeId: SWORD_WEAPON,
        id: 'viking_sword_short',
        tribeType: VIKING,
        jobType: SWORDSMAN,
        goodType: SWORD,
        mainType: WEAPON_MAIN_TYPE.SWORD,
        minRange: 1,
        maxRange: 1,
      },
      {
        typeId: BOW_WEAPON,
        id: 'viking_bow_short',
        tribeType: VIKING,
        jobType: BOWMAN,
        goodType: BOW,
        mainType: WEAPON_MAIN_TYPE.BOW,
        minRange: 1,
        maxRange: 2,
      },
    ],
  });
}

/** A sim counting `PLAYER`'s soldiers named with `weapon`, holding at one and stamping them `COUNTED`. */
function countingSim(weapon?: number): Simulation {
  return goalSim(
    {
      opcode: 'BuildHumans',
      player: PLAYER,
      job: SOLDIER,
      ...(weapon === undefined ? {} : { weapon }),
      amount: 1,
      humanId: COUNTED,
    },
    content(),
  );
}

/** Place one of `PLAYER`'s soldiers holding `weapon`, bare-handed without one. */
function soldier(sim: Simulation, weapon?: number): void {
  sim.enqueueSetup({
    kind: 'spawnSettler',
    jobType: SOLDIER,
    tribe: VIKING,
    x: POINT.hx,
    y: POINT.hy,
    owner: PLAYER,
    ...(weapon === undefined ? {} : { equipment: { weapon: { goodType: weapon } } }),
  });
}

/** The weapon good each counted soldier holds, null for a bare hand. */
function countedWeapons(sim: Simulation): (number | null)[] {
  return missionObjects(sim.world, COUNTED).map(
    (e) => sim.world.tryGet(e, Equipment)?.weapon?.goodType ?? null,
  );
}

describe('a count of the soldier`s trade', () => {
  it('ignores an armed soldier when it names no weapon', () => {
    const sim = countingSim();
    soldier(sim, SWORD);
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(false);
  });

  it('counts the unarmed soldier alone when it names no weapon', () => {
    const sim = countingSim();
    soldier(sim, SWORD);
    soldier(sim);
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(true);
    expect(countedWeapons(sim)).toEqual([null]);
  });

  it('counts only the class of the weapon it names', () => {
    const sim = countingSim(SWORD);
    soldier(sim, BOW);
    soldier(sim);
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(false);
    soldier(sim, SWORD);
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(true);
    expect(countedWeapons(sim)).toEqual([SWORD]);
  });
});
