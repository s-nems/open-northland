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
/** The Franks arm the bow class with a good of their own. */
const FRANK = 2;
const FRANK_BOW = 93;
const FRANK_BOW_WEAPON = 93;
/** The fixture's monster tribe, its species played as the unarmed soldier, and one played as the bowman. */
const MONSTER_TRIBE = 16;
const MONSTER = 1;
const ARCHER_MONSTER = 2;

function content() {
  const base = testContent();
  return parseContentSet({
    ...base,
    goods: [
      ...base.goods,
      { typeId: SWORD, id: 'sword_short', weight: 0, equip: { category: 'weapon' } },
      { typeId: BOW, id: 'bow_short', weight: 0, equip: { category: 'weapon' } },
      { typeId: FRANK_BOW, id: 'bow_frank', weight: 0, equip: { category: 'weapon' } },
    ],
    // The monster tribe plays a second form as the bowman.
    tribes: base.tribes.map((tribe) =>
      tribe.typeId === MONSTER_TRIBE && tribe.monster !== undefined
        ? {
            ...tribe,
            monster: {
              ...tribe.monster,
              forms: [...tribe.monster.forms, { jobType: BOWMAN, species: 'test_archer_monster' }],
            },
          }
        : tribe,
    ),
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
      {
        typeId: FRANK_BOW_WEAPON,
        id: 'frank_bow_short',
        tribeType: FRANK,
        jobType: BOWMAN,
        goodType: FRANK_BOW,
        mainType: WEAPON_MAIN_TYPE.BOW,
        minRange: 1,
        maxRange: 2,
      },
    ],
    species: [
      ...base.species,
      {
        typeId: ARCHER_MONSTER,
        id: 'test_archer_monster',
        tribe: MONSTER_TRIBE,
        playedJob: BOWMAN,
        fights: true,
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

/** Place one of `PLAYER`'s soldiers of `tribe` holding `weapon`, bare-handed without one. */
function soldier(sim: Simulation, weapon?: number, tribe = VIKING): void {
  sim.enqueueSetup({
    kind: 'spawnSettler',
    jobType: SOLDIER,
    tribe,
    x: POINT.hx,
    y: POINT.hy,
    owner: PLAYER,
    ...(weapon === undefined ? {} : { equipment: { weapon: { goodType: weapon } } }),
  });
}

/** Place one of `PLAYER`'s monsters of `species`. */
function monster(sim: Simulation, species: number): void {
  sim.enqueueSetup({
    kind: 'spawnSettler',
    species,
    tribe: MONSTER_TRIBE,
    x: POINT.hx,
    y: POINT.hy,
    owner: PLAYER,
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

describe('a count of a class by its weapon good', () => {
  it('counts a soldier of a people that arms the class with a good of its own', () => {
    const sim = countingSim(BOW);
    soldier(sim, FRANK_BOW, FRANK);
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(true);
    expect(countedWeapons(sim)).toEqual([FRANK_BOW]);
  });
});

describe('a count of a monster', () => {
  // Original behavior: a monster stores the job its species is played as, so a line of that job counts it.
  it('counts a monster played as the unarmed soldier in a count of the bare soldier', () => {
    const sim = countingSim();
    monster(sim, ARCHER_MONSTER);
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(false);
    monster(sim, MONSTER);
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(true);
    expect(missionObjects(sim.world, COUNTED)).toHaveLength(1);
  });

  it('counts a monster played as a class in a count of the class by its weapon good', () => {
    const sim = countingSim(BOW);
    monster(sim, MONSTER);
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(false);
    monster(sim, ARCHER_MONSTER);
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(true);
  });
});

describe('a count of the hero profession', () => {
  /** The fixture's hero profession, the hero its own job plays, and Hatchie. */
  const HERO_PROFESSION = 42;
  const UNARMED_HERO = 1;
  const HATSCHI = 4;

  const heroCount = (hero?: number): Simulation =>
    goalSim(
      {
        opcode: 'BuildHumans',
        player: PLAYER,
        job: HERO_PROFESSION,
        ...(hero === undefined ? {} : { hero }),
        amount: 1,
        humanId: COUNTED,
      },
      content(),
    );
  const spawnHero = (sim: Simulation, hero: number): void => {
    sim.enqueueSetup({
      kind: 'spawnSettler',
      jobType: HERO_PROFESSION,
      hero,
      tribe: VIKING,
      x: POINT.hx,
      y: POINT.hy,
      owner: PLAYER,
    });
  };

  it('counts the hero it names alone', () => {
    const sim = heroCount(HATSCHI);
    spawnHero(sim, UNARMED_HERO);
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(false);
    spawnHero(sim, HATSCHI);
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(true);
    expect(missionObjects(sim.world, COUNTED)).toHaveLength(1);
  });

  it("counts the hero the profession's own job plays when it names no hero, as the original's line of that job", () => {
    const sim = heroCount();
    spawnHero(sim, HATSCHI);
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(false);
    spawnHero(sim, UNARMED_HERO);
    sim.run(PASS_TICKS);
    expect(holds(sim)).toBe(true);
  });
});
