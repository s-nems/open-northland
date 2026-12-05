import type { MonsterRules } from '../schema/actors/tribes.js';

/** The professions a map names by the format's own word; every other profession is a trade's slug. */
export const CIVILIAN_PROFESSION = 'civilian';
export const SOLDIER_PROFESSION = 'soldier';
export const HERO_PROFESSION = 'hero';

/** The stages of life before a grown person's, youngest first. */
export const PERSON_STAGES = ['baby', 'child'] as const;
export type PersonStage = (typeof PERSON_STAGES)[number];

/** Whether `value` names a {@link PersonStage}, as a read of untyped state checks it. */
export function isPersonStage(value: unknown): value is PersonStage {
  return (PERSON_STAGES as readonly unknown[]).includes(value);
}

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

/** The job the pack plays each hero as, by the name a map gives him, with the hero's permanent number
 *  (`heroes[].typeId` of the IR). */
export const HERO_JOBS: readonly {
  readonly typeId: number;
  readonly hero: string;
  readonly job: string;
  readonly female?: true;
}[] = [
  { typeId: 1, hero: 'unarmed', job: 'hero_unarmed' },
  { typeId: 2, hero: 'siegfried', job: 'hero_spear_siegfried' },
  { typeId: 3, hero: 'bjarni', job: 'hero_sword_bjarni' },
  { typeId: 4, hero: 'hatschi', job: 'hero_saber_hatschi' },
  { typeId: 5, hero: 'xena', job: 'heroine_bow_xena', female: true },
];

/** The stage the job of slug `job` plays a civilian at, or undefined for every grown person's job. */
export function stageOfJob(job: string | undefined): PersonStage | undefined {
  return CIVILIAN_JOBS.find((row) => row.job === job)?.stage;
}

/** Whether the job of slug `job` plays a woman, a girl or a heroine. */
export function playsFemale(job: string | undefined): boolean {
  return (
    CIVILIAN_JOBS.some((row) => row.job === job && row.sex === FEMALE_SEX) ||
    HERO_JOBS.some((row) => row.job === job && row.female === true)
  );
}

/** The soldier's job without a weapon, which every weapon class descends from. */
export const UNARMED_SOLDIER_JOB = 'soldier_unarmed';

/** The job each of the format's own professions holds; every other profession is its trade's job. The
 *  hero profession is the job of the hero without a weapon. */
export const PROFESSION_JOBS: Readonly<Record<string, string>> = {
  [CIVILIAN_PROFESSION]: 'civilian',
  [SOLDIER_PROFESSION]: UNARMED_SOLDIER_JOB,
  [HERO_PROFESSION]: 'hero_unarmed',
};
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

/** Original behavior: the dragon's hitpoint pool. */
export const DRAGON_HITPOINTS = 20000;

/**
 * The monster tribes by `[tribetype]` slug, and their rules. Original behavior: a weresnake or werewolf
 * fighter starts in ATTACK and wears a leather hide; the dragon starts in DEFEND like a person and wears
 * nothing.
 */
export const MONSTER_RULES: ReadonlyMap<string, MonsterRules> = new Map([
  ['weresnake', { startsInAttack: true, hide: true }],
  ['werewolf', { startsInAttack: true, hide: true }],
  ['dragon', { hitpoints: DRAGON_HITPOINTS }],
]);
