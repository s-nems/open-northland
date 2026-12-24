import { z } from 'zod';
import { BuildingLookId } from '../economy/building-sets.js';
import { AtomicId, Provenance, TypeId } from '../record.js';

export const AtomicBinding = z.strictObject({
  jobType: TypeId,
  atomicId: AtomicId,
  animation: z.string(),
});
export type AtomicBinding = z.infer<typeof AtomicBinding>;

/**
 * Which type table a `tribetypes` `jobEnables<Kind> <jobType> <targetId>` edge's target id belongs to.
 * The four source keys differ only in that table, so they unify into one record keyed by `kind`; a
 * `vehicle` target uses the `logicvehicletype` namespace, distinct from the building one.
 */
export const JobEnablesKind = z.enum(['good', 'house', 'job', 'vehicle']);
export type JobEnablesKind = z.infer<typeof JobEnablesKind>;

export const JobEnables = z.strictObject({
  /** The job whose presence unlocks the target (`jobEnables*`'s first int). */
  jobType: TypeId,
  /** Which type table `targetId` indexes (from the `jobEnables<Kind>` key). */
  kind: JobEnablesKind,
  /** The unlocked target id, keyed within `kind`'s type table (the second int). */
  targetId: TypeId,
});
export type JobEnables = z.infer<typeof JobEnables>;

/**
 * One experience requirement from `tribetypes` `{need,train}for{job,good} <targetId> <amount> <expType>
 * [expType2]`. `experienceTypes` mostly name `humanjobexperiencetypes` ids but span a wider space:
 * `need` lines reach 72/73/75 and `train` lines pay in synthetic "school" markers (observed 57/77), so
 * they are captured without a cross-reference check.
 */
export const JobRequirementKind = z.enum(['need', 'train']);
export type JobRequirementKind = z.infer<typeof JobRequirementKind>;
export const JobRequirementTarget = z.enum(['job', 'good']);
export type JobRequirementTarget = z.infer<typeof JobRequirementTarget>;

export const JobRequirement = z.strictObject({
  /** `need` (XP already accrued) vs `train` (schooling), from the `need`/`train` key prefix. */
  requirement: JobRequirementKind,
  /** `job` vs `good`, from the `forjob`/`forgood` key suffix - which table `targetId` indexes. */
  target: JobRequirementTarget,
  /** The unlocked target id, keyed within `target`'s type table (the first int). */
  targetId: TypeId,
  /** The experience amount required (the second int). */
  amount: z.number().int().nonnegative(),
  /** The experience-type id(s) the amount is measured in (one or two; the third/fourth ints). */
  experienceTypes: z.array(TypeId).default([]),
});
export type JobRequirement = z.infer<typeof JobRequirement>;

/** A monster's fight rules, the same for every form of its tribe. Unset fields keep the common person's
 *  hitpoints, DEFEND start and bare hide. */
export const MonsterRules = z.strictObject({
  /** `monsterHitpoints`. */
  hitpoints: z.number().int().positive().optional(),
  /** `monsterAttackStanceFlag 1`: it starts in ATTACK. */
  startsInAttack: z.boolean().optional(),
  /** `monsterHideFlag 1`: a blow takes the weapon's monster column; one without a hide takes the column of
   *  the material it wears, as on a person. */
  hide: z.boolean().optional(),
});
export type MonsterRules = z.infer<typeof MonsterRules>;

/** One body a monster tribe plays its people as (`monsterForm <job> "<species>"`): the job it takes and
 *  the species a map names it by. */
export const MonsterForm = z.strictObject({ jobType: TypeId, species: z.string().min(1) });
export type MonsterForm = z.infer<typeof MonsterForm>;

/** What makes a `[tribetype]` record a monster tribe: its forms, in species order, and its rules. */
export const MonsterTribe = MonsterRules.extend({ forms: z.array(MonsterForm).min(1) });
export type MonsterTribe = z.infer<typeof MonsterTribe>;

/** The colour of a tribe's blood (`bloodColor`); a tribe without one bleeds a person's red. */
export const BloodColor = z.enum(['red', 'darkred', 'slateblue', 'burgundy']);
export type BloodColor = z.infer<typeof BloodColor>;

/** What a tribe is: a people that builds, wildlife with an `[animaltype]` record, or a monster tribe, one
 *  with {@link MonsterTribe} forms. */
export const TribeKind = z.enum(['civilization', 'animal', 'monster']);
export type TribeKind = z.infer<typeof TribeKind>;

/** A `[tribetype]` record as the extractor reads it, before the pipeline names its {@link TribeKind}. */
export const TribeRecord = z.strictObject({
  typeId: TypeId,
  id: z.string(),
  name: z.string().optional(),
  /** Reset weapon type (original behavior: a person's weapon resets to type 1). Keeping it equipped
   *  across a monster's body-form job changes is an approximation, not traced for all five body jobs. */
  naturalWeaponType: TypeId.optional(),
  /** Present exactly on a monster tribe. */
  monster: MonsterTribe.optional(),
  /** `ownSkinFlag 1`: its people are drawn in their own colours, never the player's. */
  ownSkin: z.boolean().optional(),
  bloodColor: BloodColor.optional(),
  /** `bloodVolume`: how much it bleeds, in percent of a person's. */
  bloodVolumePct: z.number().int().positive().optional(),
  /** `noFootprintsFlag 1`: its steps leave no mark on the ground. */
  noFootprints: z.boolean().optional(),
  /** `setatomic` bindings in file order - a tribe's atomic→animation vocabulary, per job. */
  atomicBindings: z.array(AtomicBinding).default([]),
  /** `jobEnables*` tech-graph edges in file order, repeated triples included. */
  jobEnables: z.array(JobEnables).default([]),
  /** `{need,train}for{job,good}` XP/schooling requirements in file order. */
  jobRequirements: z.array(JobRequirement).default([]),
  /** Initial allow tables; a synthetic catalog without them is unrestricted. */
  permissions: z
    .strictObject({
      job: z.array(TypeId),
      house: z.array(TypeId),
      good: z.array(TypeId),
    })
    .optional(),
  /** Explicit discovery requirements; a catalog without them discovers along its profession edges. */
  technology: z
    .strictObject({
      houses: z.array(
        z.strictObject({
          house: TypeId,
          jobs: z.array(TypeId),
          goods: z.array(TypeId),
        }),
      ),
    })
    .optional(),
  /** The building set the tribe builds with; absent for a tribe that builds nothing. */
  buildingSet: BuildingLookId.optional(),
  /** Map balancing: the hit points every person of this people starts with. Absent keeps the species'
   *  pool for a monster, or the common person's pool. */
  hitpoints: z.number().int().positive().optional(),
  source: Provenance.optional(),
});
export type TribeRecord = z.infer<typeof TribeRecord>;

export const TribeType = TribeRecord.extend({ kind: TribeKind });
export type TribeType = z.infer<typeof TribeType>;

/**
 * One timed event inside an atomic animation (`event`/`eventx <at> <type> [value]` in
 * `atomicanimations.ini`). `at` is an offset within the animation's `length`; `type` and `value` form an
 * undocumented numeric vocabulary kept raw. `extended` marks the `eventx` variant.
 */
export const AtomicEvent = z.strictObject({
  at: z.number().int().nonnegative(),
  type: z.number().int().nonnegative(),
  value: z.number().int().optional(),
  extended: z.boolean().default(false),
});
export type AtomicEvent = z.infer<typeof AtomicEvent>;

/**
 * Timing and effect data for one named animation from `atomicanimations.ini` (readable in the
 * `culturesnation` mod, `.cif` in the base game). Tribe `setatomic` bindings are not cross-referenced
 * against these names: the mod's readable set is a subset of the base-game animations, so an absent
 * name is not a dangling reference.
 */
export const AtomicAnimation = z.strictObject({
  /** Filesystem-safe slug of `name`. Display-only - it lowercases, so resolve `setatomic` bindings
   *  against `name`, not `id`. */
  id: z.string(),
  /** The animation's exact name - the resolvable key referenced by `tribetypes` `setatomic`. */
  name: z.string(),
  /** Duration in animation ticks (`length`). */
  length: z.number().int().nonnegative().default(0),
  /** Whether the animation may be interrupted mid-play (`interruptable 1` in the source). */
  interruptible: z.boolean().default(false),
  /** Initial facing-direction index (`startdirection`), when the animation pins one. */
  startDirection: z.number().int().nonnegative().optional(),
  /** Timed events in file order (`event`/`eventx` lines). */
  events: z.array(AtomicEvent).default([]),
  source: Provenance.optional(),
});
export type AtomicAnimation = z.infer<typeof AtomicAnimation>;
