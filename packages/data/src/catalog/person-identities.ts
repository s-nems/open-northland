/** The professions a map names by the format's own word; every other profession is a trade's slug. */
export const CIVILIAN_PROFESSION = 'civilian';
export const SOLDIER_PROFESSION = 'soldier';
export const HERO_PROFESSION = 'hero';

/** The stages of life before a grown person's, youngest first. */
export const PERSON_STAGES = ['baby', 'child'] as const;
export type PersonStage = (typeof PERSON_STAGES)[number];
/** The one sex a map writes; a man's is left out. */
export const FEMALE_SEX = 'female';
export type PersonSex = typeof FEMALE_SEX;

/** The job the pack plays a civilian of each stage and sex as. */
export const CIVILIAN_JOBS: readonly {
  readonly job: string;
  readonly stage?: PersonStage;
  readonly sex?: PersonSex;
}[] = [
  { job: 'baby_female', stage: 'baby', sex: FEMALE_SEX },
  { job: 'baby_male', stage: 'baby' },
  { job: 'child_female', stage: 'child', sex: FEMALE_SEX },
  { job: 'child_male', stage: 'child' },
  { job: 'woman', sex: FEMALE_SEX },
  { job: 'civilian' },
];

/** The job the pack plays each hero as, by the name a map gives him. */
export const HERO_JOBS: readonly { readonly hero: string; readonly job: string }[] = [
  { hero: 'unarmed', job: 'hero_unarmed' },
  { hero: 'siegfried', job: 'hero_spear_siegfried' },
  { hero: 'bjarni', job: 'hero_sword_bjarni' },
  { hero: 'hatschi', job: 'hero_saber_hatschi' },
  { hero: 'xena', job: 'heroine_bow_xena' },
];

/** The soldier's job without a weapon, which every weapon class descends from. */
export const UNARMED_SOLDIER_JOB = 'soldier_unarmed';

/** The ages an animal is made at, each with the job the pack plays it as. */
export const ANIMAL_AGE_JOBS = { adult: 'adult_animal', baby: 'baby_animal' } as const;
export type AnimalAge = keyof typeof ANIMAL_AGE_JOBS;
export const ANIMAL_AGES = Object.keys(ANIMAL_AGE_JOBS) as readonly AnimalAge[];

/**
 * The species a monster people's other forms are named as: a monster in its unarmed soldier job is
 * named as its people, and a form in another job the people offers takes the name here.
 */
export const MONSTER_FORMS: readonly {
  readonly tribe: string;
  readonly job: string;
  readonly species: string;
}[] = [
  { tribe: 'weresnake', job: 'soldier_spear_wooden', species: 'weresnake_lion' },
  { tribe: 'weresnake', job: 'soldier_spear_iron', species: 'weresnake_wolf' },
  { tribe: 'weresnake', job: 'soldier_sword_long', species: 'weresnake_bear' },
  { tribe: 'weresnake', job: 'breeder', species: 'weresnake_sheep' },
  { tribe: 'weresnake', job: 'farmer', species: 'weresnake_chicken' },
];
