import { z } from 'zod';
import { JobPlays } from '../actors/people.js';
import { AtomicId, Provenance, TypeId } from '../record.js';

export const JobType = z.strictObject({
  typeId: TypeId,
  id: z.string(),
  name: z.string().optional(),
  /** Atomic ids this job is permitted to perform (`jobtypes` `allowatomic`), in file order. */
  allowedAtomics: z.array(AtomicId).default([]),
  /** The job this one inherits its atomics from (`jobtypes` `baseatomics` - a job `type`, not an
   *  atomic id, despite the key name); absent on a root job. */
  baseJob: TypeId.optional(),
  /** Atomic ids explicitly denied to this job (`jobtypes` `forbidatomic`) - a hard exclusion that also
   *  overrides what {@link baseJob} passes down. */
  forbiddenAtomics: z.array(AtomicId).default([]),
  /** `needsReligionFlag`; the behaviour it gates is `readviews/jobs.ts`'s. */
  needsReligion: z.boolean().optional(),
  /** `ignoresHomeHouseFlag`; the behaviour it gates is `readviews/jobs.ts`'s. */
  ignoresHomeHouse: z.boolean().optional(),
  /** `userCanChangeProductionFlag`: whether the player sets what the trade makes or gathers (the hunter's
   *  is 0). Absent where the record carries no flag; `readviews/jobs.ts` reads that as changeable. */
  changesProduction: z.boolean().optional(),
  /** `mustHaveWorkHouseFlag`: the trade works only through a workplace (set on the craftsmen, breeder,
   *  farmer, herb gatherer and druid). Absent where the record carries no flag;
   *  `readviews/jobs.ts` reads that as free to work without one. */
  needsWorkHouse: z.boolean().optional(),
  /** `mustHaveFinishedWorkHouseFlag`: whether the trade stands down while its workplace is a building site
   *  (0 on the hunter, scout and jester). Absent where the record carries no flag; `readviews/jobs.ts`
   *  reads that as standing down. */
  needsFinishedWorkHouse: z.boolean().optional(),
  /** Permanent armor type assigned by the engine when this job is spawned. This is distinct from armor
   *  a player equips and therefore cannot be removed or replaced. */
  fixedArmorType: TypeId.optional(),
  /** The identity a person must have to be played as this job; absent for a job no person is played as
   *  (a vehicle's crew, an animal's age, a soldier class no people arms). */
  plays: JobPlays.optional(),
  source: Provenance.optional(),
});
export type JobType = z.infer<typeof JobType>;

/** Good slots a `[humanjobexperiencetype]` record carries; the original's record has two, filled
 *  across every `good` line in the record, and it drops any id past the second. */
export const GOOD_SLOTS_PER_TRACK = 2;

/** The strokes-per-unit count a track record without `baserepeatcounter` loads with. Original behavior. */
export const DEFAULT_BASE_REPEAT_COUNTER = 10;
/** The learning rate a track record without `experiencefactor` loads with. Original behavior. */
const DEFAULT_EXPERIENCE_FACTOR = 100;

/**
 * One `[humanjobexperiencetype]` record (`Data/logic/humanjobexperiencetypes.ini`): a per-specialization
 * experience track. The original grants experience within a narrow `(job, goods)` pairing ("collector
 * wood" = job 8 + good 5), not per job alone; a "general" track has no goods. Most specializations name
 * one good, while the druid potion tracks each group their small and large variants.
 */
export const HumanJobExperienceType = z.strictObject({
  /** The track's `type` id (unique within this table). */
  typeId: TypeId,
  /** Stable slug from `name` (e.g. "collector wood" -> `collector_wood`); `jobxp_<typeId>` if unnamed. */
  id: z.string(),
  name: z.string().optional(),
  /** The owning job (`job`), cross-checked against the job table at load. */
  jobType: TypeId,
  /** The specialization's `good` ids; empty on profession-general tracks. */
  goodTypes: z.array(TypeId).max(GOOD_SLOTS_PER_TRACK).default([]),
  /** `experiencefactor` - how fast XP accrues on this track; the runtime curve is the ProgressionSystem's. */
  experienceFactor: z.number().int().nonnegative().default(DEFAULT_EXPERIENCE_FACTOR),
  /** `baserepeatcounter` - a novice's strokes per unit on the track; the sim's `workRepeatsFor` owns the
   *  reading. */
  baseRepeatCounter: z.number().int().nonnegative().default(DEFAULT_BASE_REPEAT_COUNTER),
  source: Provenance.optional(),
});
export type HumanJobExperienceType = z.infer<typeof HumanJobExperienceType>;
