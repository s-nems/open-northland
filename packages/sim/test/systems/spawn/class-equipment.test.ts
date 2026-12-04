import { MISSION_BEHAVIOUR, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Armor, Equipment, MissionBehaviour, Settler } from '../../../src/components/index.js';
import type { SettlerEquipment } from '../../../src/core/commands/index.js';
import { PersonalNames } from '../../../src/core/personal-names.js';
import { Rng } from '../../../src/core/rng.js';
import { World } from '../../../src/ecs/world.js';
import { CHILD_FEMALE, CIVILIST_JOB, WOMAN_JOB } from '../../../src/systems/lifecycle/ageclass.js';
import { playedJobOf } from '../../../src/systems/readviews/index.js';
import { createSettler } from '../../../src/systems/spawn/index.js';
import { mayStartWith } from '../../../src/systems/spawn/start-equipment.js';
import { testContent } from '../../fixtures/content.js';

const VIKING = 1;
const HERO_SABER = 45;
const HERO_SABER_GOOD = 17;
const HERO_ARMOR = 3;
const HERO_ARMOR_GOOD = 18;
const SHOES_GOOD = 8;
const SOLDIER_UNARMED = 31;
const MEAD_GOOD = 13;
const HEAL_GOOD = 16;

describe('createSettler hero equipment', () => {
  it('derives the permanent weapon from the hero class for mission/map spawns', () => {
    const world = new World();
    const base = testContent();
    const content = {
      ...base,
      jobs: base.jobs.map((job) =>
        job.typeId === HERO_SABER ? { ...job, fixedArmorType: HERO_ARMOR } : job,
      ),
      weapons: [
        ...base.weapons,
        {
          typeId: 13,
          id: 'test_hatschi_saber',
          tribeType: VIKING,
          jobType: HERO_SABER,
          goodType: HERO_SABER_GOOD,
          weight: 0,
          hitSelf: false,
          minRange: 1,
          maxRange: 2,
          damage: { '0': 90 },
          hitSounds: {},
          missSounds: {},
        },
      ],
      armor: [
        ...base.armor,
        {
          typeId: HERO_ARMOR,
          id: 'test_hero_chain',
          goodType: HERO_ARMOR_GOOD,
          mainType: 2,
          blockingValue: 5,
          weight: 3,
        },
      ],
    };
    const hero = createSettler(
      world,
      content,
      new Rng(1),
      {
        x: 0,
        y: 0,
        tribe: VIKING,
        jobType: HERO_SABER,
        // A caller cannot replace the class-authored weapon or armor through a raw spawn payload.
        armorClass: 1,
        equipment: { weapon: { goodType: 9 }, armor: { goodType: 1 } },
      },
      new PersonalNames(1, []),
    );
    if (hero === null) throw new Error('hero spawn failed');

    expect(world.get(hero, Equipment)).toMatchObject({
      weapon: { goodType: HERO_SABER_GOOD, degreeOfUse: 0 },
      armor: { goodType: HERO_ARMOR_GOOD, degreeOfUse: 0 },
    });
    expect(world.get(hero, Armor)).toEqual({ armorClass: HERO_ARMOR });
  });

  it("keeps the bag goods a hero may carry from a spawn's payload and drops the rest", () => {
    const world = new World();
    const hero = createSettler(
      world,
      testContent(),
      new Rng(1),
      {
        x: 0,
        y: 0,
        tribe: VIKING,
        jobType: HERO_SABER,
        equipment: { misc: [{ goodType: MEAD_GOOD }, { goodType: HEAL_GOOD }] },
      },
      new PersonalNames(1, []),
    );
    if (hero === null) throw new Error('hero spawn failed');
    expect(world.get(hero, Equipment).misc.map((slot) => slot?.goodType ?? null)).toEqual([
      HEAL_GOOD,
      null,
      null,
      null,
    ]);
  });

  it('puts every hero in new shoes that never wear, with frozen needs and a fixed job, beside the spawn mask', () => {
    const world = new World();
    const PASSIVE = MISSION_BEHAVIOUR.PASSIVE;
    const hero = createSettler(
      world,
      testContent(),
      new Rng(1),
      { x: 0, y: 0, tribe: VIKING, jobType: HERO_SABER, behaviourFlags: PASSIVE },
      new PersonalNames(1, []),
    );
    if (hero === null) throw new Error('hero spawn failed');

    expect(world.get(hero, Equipment).boots).toEqual({ goodType: SHOES_GOOD, degreeOfUse: 0 });
    expect(world.get(hero, MissionBehaviour).flags).toBe(
      PASSIVE |
        MISSION_BEHAVIOUR.NEEDS_FROZEN |
        MISSION_BEHAVIOUR.JOB_LOCKED |
        MISSION_BEHAVIOUR.SHOES_DO_NOT_WEAR |
        MISSION_BEHAVIOUR.NO_JOB_EXPERIENCE,
    );

    const soldier = createSettler(
      world,
      testContent(),
      new Rng(1),
      { x: 0, y: 0, tribe: VIKING, jobType: SOLDIER_UNARMED, behaviourFlags: PASSIVE },
      new PersonalNames(1, []),
    );
    if (soldier === null) throw new Error('soldier spawn failed');
    expect(world.tryGet(soldier, Equipment)?.boots ?? null).toBeNull();
    expect(world.get(soldier, MissionBehaviour).flags).toBe(PASSIVE);
  });
});

describe('createSettler soldier weapon', () => {
  const SWORDSMAN_LONG = 35;
  const LONG_SWORD_GOOD = 17; // fixture good `long_sword`
  const MAIL_GOOD = 18; // fixture good `mail`, an armour
  const WOOD_GOOD = 1; // no slot takes it
  const base = testContent();
  const content = parseContentSet({
    ...base,
    jobs: [
      ...base.jobs,
      {
        typeId: SWORDSMAN_LONG,
        id: 'soldier_sword_long',
        plays: { profession: SOLDIER_UNARMED, armed: true },
      },
    ],
    weapons: [
      ...base.weapons,
      {
        typeId: 8,
        id: 'long_sword',
        tribeType: VIKING,
        mainType: 3,
        jobType: SWORDSMAN_LONG,
        goodType: LONG_SWORD_GOOD,
        minRange: 1,
        maxRange: 2,
        damage: { '0': 3800 },
      },
    ],
  });
  const spawn = (jobType: number, equipment?: SettlerEquipment) => {
    const world = new World();
    const e = createSettler(
      world,
      content,
      new Rng(1),
      {
        x: 0,
        y: 0,
        tribe: VIKING,
        jobType,
        ...(equipment !== undefined ? { equipment } : {}),
      },
      new PersonalNames(1, []),
    );
    return e === null ? null : { world, e };
  };

  it("plays a soldier holding a weapon good as its class, his trade the soldier's", () => {
    const made = spawn(SOLDIER_UNARMED, {
      weapon: { goodType: LONG_SWORD_GOOD },
      armor: { goodType: MAIL_GOOD },
    });
    if (made === null) throw new Error('soldier spawn failed');
    expect(made.world.get(made.e, Equipment)).toMatchObject({
      weapon: { goodType: LONG_SWORD_GOOD },
      armor: { goodType: MAIL_GOOD },
    });
    expect(made.world.get(made.e, Settler).jobType).toBe(SOLDIER_UNARMED);
    expect(playedJobOf(made.world, content, made.e)).toBe(SWORDSMAN_LONG);
  });

  it('leaves a soldier without a weapon good unarmed, and refuses a class job for a people', () => {
    const bare = spawn(SOLDIER_UNARMED);
    if (bare === null) throw new Error('soldier spawn failed');
    expect(bare.world.tryGet(bare.e, Equipment)).toBeUndefined();
    expect(playedJobOf(bare.world, content, bare.e)).toBe(SOLDIER_UNARMED);
    expect(spawn(SWORDSMAN_LONG)).toBeNull();
  });

  it('drops a good from a slot it does not fill, whatever the payload says', () => {
    const misfit = { goodType: WOOD_GOOD };
    const made = spawn(SOLDIER_UNARMED, {
      weapon: { goodType: MAIL_GOOD },
      boots: misfit,
      armor: misfit,
      misc: [misfit],
    });
    if (made === null) throw new Error('soldier spawn failed');
    expect(made.world.get(made.e, Equipment)).toMatchObject({
      weapon: null,
      boots: null,
      armor: null,
      misc: [null, null, null, null],
    });
  });
});

describe('createSettler equipment of a woman and a child', () => {
  it('drops the equipment a spawn payload hands a woman or a child', () => {
    const world = new World();
    const base = testContent();
    // The shared fixture lists no sex-tagged or child trade; the slugs are what stamp `Female` and `Age`.
    const content = {
      ...base,
      jobs: [
        ...base.jobs,
        { typeId: CHILD_FEMALE, id: 'child_female', allowedAtomics: [], forbiddenAtomics: [] },
        { typeId: WOMAN_JOB, id: 'woman', allowedAtomics: [], forbiddenAtomics: [] },
      ],
    };
    const spawn = (jobType: number) =>
      createSettler(
        world,
        content,
        new Rng(1),
        {
          x: 0,
          y: 0,
          tribe: VIKING,
          jobType,
          equipment: { boots: { goodType: SHOES_GOOD } },
        },
        new PersonalNames(1, []),
      );
    const woman = spawn(WOMAN_JOB);
    const girl = spawn(CHILD_FEMALE);
    const man = spawn(CIVILIST_JOB);
    if (woman === null || girl === null || man === null) throw new Error('spawn failed');

    expect(world.has(woman, Equipment)).toBe(false);
    expect(world.has(girl, Equipment)).toBe(false);
    expect(world.get(man, Equipment).boots?.goodType).toBe(SHOES_GOOD);
  });
});

describe('mayStartWith', () => {
  const classOf = (id: string) => {
    const equip = testContent().goods.find((good) => good.id === id)?.equip;
    if (equip === undefined) throw new Error(`no equip good ${id}`);
    return equip;
  };

  it('lets a grown man hold what his trade wears, a hero his healing bag, a woman or a child nothing', () => {
    const holds = (job: string) =>
      ['mail', 'tool_wooden', 'shoes', 'mead', 'potion_heal_small'].filter((good) =>
        mayStartWith(job, classOf(good)),
      );
    expect(holds('carrier')).toEqual(['tool_wooden', 'shoes', 'mead', 'potion_heal_small']);
    expect(holds('soldier_sword')).toEqual(['mail', 'shoes', 'mead', 'potion_heal_small']);
    expect(holds('hero_saber_hatschi')).toEqual(['potion_heal_small']);
    expect(holds('woman')).toEqual([]);
    expect(holds('child_male')).toEqual([]);
  });
});
