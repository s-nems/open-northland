import { describe, expect, it } from 'vitest';
import { type PeopleRows, peopleIndex, peopleTable } from '../src/index.js';

const JOBS = [
  { typeId: 1, id: 'baby_female' },
  { typeId: 2, id: 'baby_male' },
  { typeId: 3, id: 'child_female' },
  { typeId: 4, id: 'child_male' },
  { typeId: 5, id: 'woman' },
  { typeId: 6, id: 'civilian' },
  { typeId: 7, id: 'builder', baseJob: 6 },
  { typeId: 16, id: 'breeder', baseJob: 6 },
  { typeId: 31, id: 'soldier_unarmed', baseJob: 6 },
  { typeId: 32, id: 'soldier_spear_wooden', baseJob: 31 },
  { typeId: 34, id: 'soldier_sword_short', baseJob: 31 },
  { typeId: 36, id: 'soldier_unbound', baseJob: 31 },
  { typeId: 44, id: 'hero_sword_bjarni', baseJob: 34 },
  { typeId: 48, id: 'baby_animal' },
  { typeId: 49, id: 'adult_animal', baseJob: 48 },
  { typeId: 50, id: 'vehicle_handcart' },
];
const PERSON_JOBS = [1, 2, 3, 4, 5, 6, 7, 16, 31, 32, 34, 44];
const ROWS: PeopleRows = {
  jobs: JOBS,
  goods: [
    { typeId: 1, id: 'spear_wooden' },
    { typeId: 2, id: 'sword_short' },
    { typeId: 3, id: 'stone' },
  ],
  tribes: [
    { typeId: 1, id: 'viking', kind: 'civilization', permissions: { job: PERSON_JOBS, house: [1] } },
    // The franks have no builder and bind the wooden spear only.
    {
      typeId: 2,
      id: 'frank',
      kind: 'civilization',
      permissions: { job: PERSON_JOBS.filter((job) => job !== 7), house: [1] },
    },
    // The weresnake permits the short swordsman too, but plays no form as him.
    {
      typeId: 5,
      id: 'weresnake',
      kind: 'monster',
      permissions: { job: [31, 32, 16, 34], house: [] },
      monster: {
        forms: [
          { jobType: 16, species: 'weresnake_sheep' },
          { jobType: 31, species: 'weresnake' },
          { jobType: 32, species: 'weresnake_lion' },
        ],
      },
    },
    { typeId: 8, id: 'bears', kind: 'animal', permissions: { job: [48, 49], house: [] } },
  ],
  weapons: [
    { tribeType: 1, goodType: 1, jobType: 32 },
    { tribeType: 1, goodType: 2, jobType: 34 },
    { tribeType: 1, goodType: 2, jobType: 44 },
    { tribeType: 1, goodType: 3, jobType: 50 },
    { tribeType: 2, goodType: 1, jobType: 32 },
    { tribeType: 5, goodType: 1, jobType: 32 },
  ],
  vehicles: [{ jobId: 50 }],
};

describe('the people table', () => {
  const table = peopleTable(ROWS);
  const people = peopleIndex(table);

  it('lists the person jobs in job number order, each with its identity', () => {
    expect(table.jobs).toEqual([
      { job: 'baby_female', profession: 'civilian', stage: 'baby', sex: 'female' },
      { job: 'baby_male', profession: 'civilian', stage: 'baby' },
      { job: 'child_female', profession: 'civilian', stage: 'child', sex: 'female' },
      { job: 'child_male', profession: 'civilian', stage: 'child' },
      { job: 'woman', profession: 'civilian', sex: 'female' },
      { job: 'civilian', profession: 'civilian' },
      { job: 'builder', profession: 'builder' },
      { job: 'breeder', profession: 'breeder' },
      { job: 'soldier_unarmed', profession: 'soldier' },
      { job: 'soldier_spear_wooden', profession: 'soldier', armed: true },
      { job: 'soldier_sword_short', profession: 'soldier', armed: true },
      { job: 'hero_sword_bjarni', profession: 'hero', hero: 'bjarni' },
    ]);
  });

  it('binds a weapon to a class per people, a hero and a crew never', () => {
    expect(table.classes).toEqual([
      { tribe: 'viking', weapon: 'spear_wooden', job: 'soldier_spear_wooden' },
      { tribe: 'frank', weapon: 'spear_wooden', job: 'soldier_spear_wooden' },
      { tribe: 'viking', weapon: 'sword_short', job: 'soldier_sword_short' },
    ]);
  });

  it('tells peoples, monster species and animal tribes apart', () => {
    expect(table.peoples.map((row) => row.tribe)).toEqual(['viking', 'frank']);
    expect(table.monsters).toEqual([
      { species: 'weresnake_sheep', tribe: 'weresnake', job: 'breeder' },
      { species: 'weresnake', tribe: 'weresnake', job: 'soldier_unarmed' },
      { species: 'weresnake_lion', tribe: 'weresnake', job: 'soldier_spear_wooden' },
    ]);
    expect(table.animals).toEqual(['bears']);
    expect(people.professions).toEqual(['civilian', 'soldier', 'hero', 'builder', 'breeder']);
    expect(people.heroes).toEqual(['bjarni']);
  });

  it('names every offered pair and plays the name as the same pair', () => {
    for (const { tribe, offers } of table.peoples) {
      for (const job of offers) {
        for (const seatTribe of [tribe, 'other', undefined]) {
          const figure = people.named({ tribe, job }, seatTribe);
          expect('miss' in figure ? figure : people.played(figure, seatTribe)).toEqual({ tribe, job });
        }
      }
    }
    for (const { species, tribe, job } of table.monsters) {
      expect(people.named({ tribe, job }, tribe)).toEqual({ species });
      expect(people.played({ species }, 'viking')).toEqual({ tribe, job });
    }
  });

  it("leaves out the tribe of the seat, but never a hero's", () => {
    expect(people.named({ tribe: 'viking', job: 'woman' }, 'viking')).toEqual({
      profession: 'civilian',
      sex: 'female',
    });
    expect(people.named({ tribe: 'viking', job: 'woman' }, 'frank')).toEqual({
      tribe: 'viking',
      profession: 'civilian',
      sex: 'female',
    });
    expect(people.named({ tribe: 'viking', job: 'hero_sword_bjarni' }, 'viking')).toEqual({
      tribe: 'viking',
      profession: 'hero',
      hero: 'bjarni',
    });
    expect(people.named({ tribe: 'viking', job: 'soldier_sword_short' }, 'viking')).toEqual({
      profession: 'soldier',
      weapon: 'sword_short',
    });
  });

  it('says why a pair has no name', () => {
    expect(people.named({ tribe: 'bears', job: 'adult_animal' }, undefined)).toEqual({ miss: 'animalTribe' });
    expect(people.named({ tribe: 'elves', job: 'civilian' }, undefined)).toEqual({ miss: 'unknownTribe' });
    expect(people.named({ tribe: 'viking', job: 'vehicle_handcart' }, undefined)).toEqual({
      miss: 'notAPerson',
    });
    expect(people.named({ tribe: 'viking', job: 'soldier_unbound' }, undefined)).toEqual({
      miss: 'notAPerson',
    });
    expect(people.named({ tribe: 'frank', job: 'builder' }, undefined)).toEqual({ miss: 'unoffered' });
    expect(people.named({ tribe: 'frank', job: 'soldier_sword_short' }, undefined)).toEqual({
      miss: 'unoffered',
    });
    expect(table.peoples[1]?.offers).not.toContain('soldier_sword_short');
    expect(people.named({ tribe: 'weresnake', job: 'soldier_sword_short' }, undefined)).toEqual({
      miss: 'unoffered',
    });
  });

  it('says why a figure is played as nothing', () => {
    expect(people.played({ profession: 'builder' }, undefined)).toEqual({ miss: 'noTribe' });
    expect(people.played({ profession: 'builder' }, 'elves')).toEqual({
      miss: 'unknownTribe',
      tribe: 'elves',
    });
    expect(people.played({ profession: 'builder' }, 'weresnake')).toEqual({
      miss: 'notAPeople',
      tribe: 'weresnake',
    });
    expect(people.played({ tribe: 'bears', profession: 'builder' }, 'viking')).toEqual({
      miss: 'notAPeople',
      tribe: 'bears',
    });
    expect(people.played({ profession: 'builder' }, 'frank')).toEqual({ miss: 'unoffered', tribe: 'frank' });
    expect(people.played({ profession: 'soldier', weapon: 'sword_short' }, 'frank')).toEqual({
      miss: 'unoffered',
      tribe: 'frank',
    });
    expect(people.played({ profession: 'wizard' }, 'viking')).toEqual({
      miss: 'unknownProfession',
      profession: 'wizard',
    });
    expect(people.played({ tribe: 'viking', profession: 'hero', hero: 'xena' }, 'viking')).toEqual({
      miss: 'unknownHero',
      hero: 'xena',
    });
    expect(people.played({ species: 'ogre' }, 'viking')).toEqual({ miss: 'unknownSpecies', species: 'ogre' });
  });

  it('resolves an identity without a people where the peoples agree on the weapon', () => {
    expect(people.jobOf({ profession: 'soldier', weapon: 'spear_wooden' })).toBe('soldier_spear_wooden');
    expect(people.jobOf({ profession: 'soldier' })).toBe('soldier_unarmed');
    expect(people.jobOf({ profession: 'civilian', stage: 'child', sex: 'female' })).toBe('child_female');
    expect(people.identityOf('soldier_sword_short')).toEqual({
      profession: 'soldier',
      weapon: 'sword_short',
    });
    expect(people.identityOf('adult_animal')).toBeUndefined();
  });

  it('lists the soldier jobs of a people in job number order', () => {
    expect(people.soldierJobs('viking')).toEqual([
      'soldier_unarmed',
      'soldier_spear_wooden',
      'soldier_sword_short',
    ]);
    expect(people.soldierJobs('frank')).toEqual(['soldier_unarmed', 'soldier_spear_wooden']);
  });

  it('lets a tribe without permissions offer every person job', () => {
    const open = peopleIndex(
      peopleTable({ ...ROWS, tribes: [{ typeId: 1, id: 'viking', kind: 'civilization' }] }),
    );
    expect(open.played({ profession: 'builder' }, 'viking')).toEqual({ tribe: 'viking', job: 'builder' });
  });
});
