import type { BuildingType, JobType, MonsterTribe, TribeRecord } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { withPersonLanes } from '../../../src/stages/ir/people.js';

const job = (typeId: number, id: string, baseJob?: number): JobType => ({
  typeId,
  id,
  allowedAtomics: [],
  forbiddenAtomics: [],
  ...(baseJob === undefined ? {} : { baseJob }),
});

const tribe = (
  typeId: number,
  id: string,
  jobs: number[],
  houses: number[],
  rules: Pick<TribeRecord, 'jobEnables' | 'jobRequirements'> & { monster?: MonsterTribe } = {
    jobEnables: [],
    jobRequirements: [],
  },
): TribeRecord => ({
  typeId,
  id,
  atomicBindings: [],
  ...rules,
  permissions: { job: jobs, house: houses, good: [] },
});

const building = (typeId: number, workers: BuildingType['workers']): BuildingType =>
  ({ typeId, id: `house_${typeId}`, kind: 'tower', workers }) as BuildingType;

const need = (targetId: number) => ({
  requirement: 'need' as const,
  target: 'job' as const,
  targetId,
  amount: 5,
  experienceTypes: [],
});

const CIVILIAN = 6;
const BREEDER = 16;
const SOLDIER = 31;
const SPEAR_CLASS = 32;
const HERO_UNARMED = 42;
const XENA = 47;
const BOW_CLASS = 41;
const PERSON_JOBS = [1, 5, CIVILIAN, BREEDER, SOLDIER, SPEAR_CLASS, BOW_CLASS, HERO_UNARMED, XENA];
const DRAGON_HITPOINTS = 20000;
const NO_TECH = { jobEnables: [], jobRequirements: [] };
const SPEAR = 1;
const BOW = 2;
const TOWER = 40;
const MASON = 12;

const ROWS = {
  jobs: [
    job(1, 'baby_female'),
    job(5, 'woman'),
    job(CIVILIAN, 'civilian'),
    job(BREEDER, 'breeder', CIVILIAN),
    job(SOLDIER, 'soldier_unarmed', CIVILIAN),
    job(SPEAR_CLASS, 'soldier_spear_wooden', SOLDIER),
    job(BOW_CLASS, 'soldier_bow_long', SOLDIER),
    job(HERO_UNARMED, 'hero_unarmed', SOLDIER),
    job(XENA, 'heroine_bow_xena', BOW_CLASS),
    job(48, 'baby_animal'),
    job(MASON, 'mason', CIVILIAN),
  ],
  goods: [
    { typeId: SPEAR, id: 'spear_wooden' },
    { typeId: BOW, id: 'bow_long' },
  ],
  tribes: [
    tribe(1, 'viking', PERSON_JOBS, [1], {
      jobEnables: [
        { jobType: SPEAR_CLASS, kind: 'job', targetId: BOW_CLASS },
        { jobType: BOW_CLASS, kind: 'house', targetId: TOWER },
        { jobType: MASON, kind: 'job', targetId: 5 },
        { jobType: MASON, kind: 'house', targetId: TOWER },
      ],
      jobRequirements: [need(SPEAR_CLASS), need(1), need(XENA), need(MASON)],
    }),
    tribe(5, 'weresnake', [BREEDER, SOLDIER, SPEAR_CLASS], [], {
      ...NO_TECH,
      monster: {
        startsInAttack: true,
        hide: true,
        forms: [
          { jobType: BREEDER, species: 'weresnake_sheep' },
          { jobType: SOLDIER, species: 'weresnake' },
          { jobType: SPEAR_CLASS, species: 'weresnake_lion' },
        ],
      },
    }),
    tribe(42, 'dragon', [SOLDIER], [], {
      ...NO_TECH,
      monster: { hitpoints: DRAGON_HITPOINTS, forms: [{ jobType: SOLDIER, species: 'dragon' }] },
    }),
    tribe(8, 'bears', [48], []),
  ],
  weapons: [
    { typeId: 4, tribeType: 1, goodType: SPEAR, jobType: SPEAR_CLASS },
    { typeId: 17, tribeType: 1, goodType: BOW, jobType: BOW_CLASS },
    { typeId: 4, tribeType: 5, goodType: SPEAR, jobType: SPEAR_CLASS },
  ],
  animals: [{ tribeType: 8 }],
  vehicles: [],
  buildings: [
    building(TOWER, [
      { jobType: BOW_CLASS, count: 3 },
      { jobType: MASON, count: 1 },
    ]),
  ],
};

describe('the person lanes', () => {
  const lanes = withPersonLanes(ROWS);
  const plays = (typeId: number) => lanes.jobs.find((row) => row.typeId === typeId)?.plays;

  it('folds stage, sex, hero and weapon class into the profession each job belongs to', () => {
    expect(plays(1)).toEqual({ profession: CIVILIAN, stage: 'baby', female: true });
    expect(plays(5)).toEqual({ profession: CIVILIAN, female: true });
    expect(plays(CIVILIAN)).toEqual({ profession: CIVILIAN });
    expect(plays(BREEDER)).toEqual({ profession: BREEDER });
    expect(plays(SPEAR_CLASS)).toEqual({ profession: SOLDIER, armed: true });
    expect(plays(XENA)).toEqual({ profession: HERO_UNARMED, hero: 5 });
    expect(plays(48)).toBeUndefined();
  });

  it('lists the heroes the content has a job for, by their permanent numbers', () => {
    expect(lanes.heroes).toEqual([
      { typeId: 1, id: 'unarmed', playedJob: HERO_UNARMED },
      { typeId: 5, id: 'xena', playedJob: XENA, female: true },
    ]);
  });

  it('names a species per monster form, fighting when played as a soldier, with its monster rules', () => {
    expect(lanes.species).toEqual([
      {
        typeId: 1,
        id: 'weresnake_sheep',
        tribe: 5,
        playedJob: BREEDER,
        fights: false,
        startsInAttack: true,
        hide: true,
      },
      {
        typeId: 2,
        id: 'weresnake',
        tribe: 5,
        playedJob: SOLDIER,
        fights: true,
        startsInAttack: true,
        hide: true,
      },
      {
        typeId: 3,
        id: 'weresnake_lion',
        tribe: 5,
        playedJob: SPEAR_CLASS,
        fights: true,
        startsInAttack: true,
        hide: true,
      },
      { typeId: 4, id: 'dragon', tribe: 42, playedJob: SOLDIER, fights: true, hitpoints: DRAGON_HITPOINTS },
    ]);
  });

  it("names a tower's archer post as the soldier's with the weapon good of his class", () => {
    expect(lanes.buildings[0]?.workers).toEqual([
      { jobType: SOLDIER, count: 3, weaponGood: BOW },
      { jobType: MASON, count: 1 },
    ]);
  });

  it('drops the rule rows that name a weapon class, a stage or a sex, and keeps a hero', () => {
    const viking = lanes.tribes.find((row) => row.id === 'viking');
    expect(viking?.jobEnables).toEqual([{ jobType: MASON, kind: 'house', targetId: TOWER }]);
    expect(viking?.jobRequirements.map((row) => row.targetId)).toEqual([XENA, MASON]);
  });

  it('kinds a tribe as a civilization, an animal or a monster', () => {
    expect(lanes.tribes.map((row) => [row.id, row.kind])).toEqual([
      ['viking', 'civilization'],
      ['weresnake', 'monster'],
      ['dragon', 'monster'],
      ['bears', 'animal'],
    ]);
  });
});
