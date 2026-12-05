import { z } from 'zod';
import { PERSON_STAGES } from '../../catalog/person-identities.js';
import { TypeId } from '../record.js';
import { MonsterRules } from './tribes.js';

/**
 * Who a person job draws: the profession the person holds and what folds into the job besides it. A
 * profession's own job plays itself; a stage or a woman's job, a hero's job and a soldier's weapon class
 * name the profession they belong to.
 */
export const JobPlays = z.strictObject({
  /** The profession job a person of this identity holds. */
  profession: TypeId,
  stage: z.enum(PERSON_STAGES).optional(),
  female: z.literal(true).optional(),
  /** `heroes[].typeId` of the hero the job is. */
  hero: TypeId.optional(),
  /** A soldier class: played by a soldier holding a weapon good whose row names the job. */
  armed: z.literal(true).optional(),
});
export type JobPlays = z.infer<typeof JobPlays>;

/** A named mission hero: the job the pack plays him as. `typeId` is the hero's permanent number. */
export const HeroType = z.strictObject({
  typeId: TypeId,
  /** The name a map gives the hero. */
  id: z.string(),
  playedJob: TypeId,
  female: z.literal(true).optional(),
});
export type HeroType = z.infer<typeof HeroType>;

/**
 * A monster species: the tribe and job the pack plays it as, whether it fights, and its tribe's monster
 * rules. Unset rules keep the common person's hitpoints, DEFEND start and bare hide.
 */
export const SpeciesType = z.strictObject({
  typeId: TypeId,
  /** The name a map gives the species. */
  id: z.string(),
  tribe: TypeId,
  playedJob: TypeId,
  /** Whether it fights as a soldier does; a form played as a trade stands aside. */
  fights: z.boolean(),
  ...MonsterRules.shape,
});
export type SpeciesType = z.infer<typeof SpeciesType>;
