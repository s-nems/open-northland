import { ADULT_ANIMAL_JOB } from '@open-northland/content/animal-gfx/bindings';
import {
  ATTACK_ATOMIC,
  BUILD_GUIDE_ATOMIC,
  BUILD_HOUSE_ATOMIC,
  BUILD_ROAD_ATOMIC,
  BUILD_WALL_ATOMIC,
  CULTIVATE_ATOMIC,
  FISH_CAST_ATOMIC,
  FISH_CAUGHT_ATOMIC,
  FISH_FAILED_ATOMIC,
  HARVEST_CADAVER_ATOMIC,
  PLANT_ATOMIC,
  SOLDIER_TRAIN_ATOMIC,
  WHEAT_HARVEST_ATOMIC,
} from '@open-northland/content/catalog/atomics';
import { PRODUCE_ATOMIC_BY_GOOD_ID, SLAY_ATOMIC_BY_GOOD_ID } from '@open-northland/content/catalog/goods';
import {
  canonicalJobType,
  EXTRACTED_GATHERER_TRADES,
  GATHERERS,
  JOB_FARMER_SLOT,
  JOB_VEHICLE_CATAPULT,
  rebaseSlotJob,
} from '@open-northland/content/catalog/ids/index';
import {
  HOMELESS_JOBS,
  JOB_ARCHER,
  JOB_ARCHER_LONG,
  JOB_BABY_FEMALE,
  JOB_BABY_MALE,
  JOB_BREEDER,
  JOB_BUILDER,
  JOB_CARRIER,
  JOB_CHILD_FEMALE,
  JOB_CHILD_MALE,
  JOB_CIVILIST,
  JOB_COLLECTOR,
  JOB_DRUID,
  JOB_FISHER,
  JOB_HUNTER,
  JOB_IDLE,
  JOB_JOINER,
  JOB_SCOUT,
  JOB_SOLDIER_BROADSWORD,
  JOB_SOLDIER_SPEAR,
  JOB_SOLDIER_SPEAR_WOODEN,
  JOB_SOLDIER_SWORD,
  JOB_SOLDIER_UNARMED,
  JOB_WOMAN,
  RELIGION_JOBS,
} from '@open-northland/content/catalog/jobs';
import { PROFESSIONS } from '@open-northland/content/catalog/professions';
import type { JobPlays, PersonStage } from '@open-northland/data';
import { messages, professionLabel } from '@open-northland/i18n';
import { BUILDING_WORKER_SLOTS, workerSlotName } from '../../worker-slots.js';
import type { SandboxContentExtras } from '../types.js';

export interface SandboxJob {
  readonly typeId: number;
  readonly id: string;
  readonly name?: string;
  readonly baseJob?: number;
  readonly allowedAtomics?: number[];
  readonly forbiddenAtomics?: number[];
  /** `jobtypes.ini` `needsReligionFlag` / `ignoresHomeHouseFlag`, stamped from the catalog's own sets. */
  readonly needsReligion?: boolean;
  readonly ignoresHomeHouse?: boolean;
  /** `jobtypes.ini` `userCanChangeProductionFlag`, 0 on the hunter alone among the sandbox trades. */
  readonly changesProduction?: boolean;
  /** `jobtypes.ini` `mustHaveWorkHouseFlag`, 1 on the farmer among the sandbox's harvesting trades. */
  readonly needsWorkHouse?: boolean;
  /** `jobtypes.ini` `mustHaveFinishedWorkHouseFlag`, 0 on the hunter and the scout. */
  readonly needsFinishedWorkHouse?: boolean;
  /** Who the job draws, as the IR's person lane says: a soldier class is played by the soldier whose
   *  weapon arms it, a woman's and a child's job by the civilian of that stage and sex. */
  readonly plays?: JobPlays;
}

/** The real civilian's `allowatomic` rows (`jobtypes.ini` type 6), which its trades inherit through
 *  `baseatomics 6`. */
const CIVILIAN_ATOMICS = [
  1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 22, 23, 12, 13, 14, 15, 17, 20, 21, 78, 79, 44, 45, 81, 82, 89, 91,
];
/** The real unarmed soldier's `forbidatomic` rows (`jobtypes.ini` type 31): the civilian's social atomics. */
const SOLDIER_FORBIDDEN_ATOMICS = [12, 13, 14, 15, 17, 20, 21, 78, 79, 44, 45, 11];

/** Extracted `jobtypes.ini` 15 `allowatomic 33/81`; the rebase-exempt hunter slot shares it by identity. */
const HUNTER_JOB_ATOMICS = [HARVEST_CADAVER_ATOMIC, ATTACK_ATOMIC];

/** The person lane of the civilian's job at `stage` and of the sex `female` says. */
function civilianAt(stage: PersonStage | undefined, female: boolean): JobPlays {
  return {
    profession: JOB_CIVILIST,
    ...(stage === undefined ? {} : { stage }),
    ...(female ? { female: true } : {}),
  };
}

/** `jobtypes.ini` / `logicdefines.inc` baby_animal pseudo-job; the adult lane is `ADULT_ANIMAL_JOB`. */
const BABY_ANIMAL_JOB = 48;

export function buildSandboxJobs(extras: SandboxContentExtras): Map<number, SandboxJob> {
  const jobs = new Map<number, SandboxJob>();
  for (const job of [
    { typeId: JOB_IDLE, id: 'idle', name: professionLabel('idle'), baseJob: JOB_CIVILIST },
    // The civilian at each stage and sex, as the IR's person lane plays them.
    { typeId: JOB_BABY_FEMALE, id: 'baby_female', plays: civilianAt('baby', true) },
    { typeId: JOB_BABY_MALE, id: 'baby_male', plays: civilianAt('baby', false) },
    { typeId: JOB_CHILD_FEMALE, id: 'child_female', plays: civilianAt('child', true) },
    { typeId: JOB_CHILD_MALE, id: 'child_male', plays: civilianAt('child', false) },
    { typeId: JOB_WOMAN, id: 'woman', plays: civilianAt(undefined, true) },
    {
      typeId: JOB_CIVILIST,
      id: 'civilian',
      allowedAtomics: CIVILIAN_ATOMICS,
      plays: civilianAt(undefined, false),
    },
    // One trade on every harvest atomic, because the original's single collector fells, mines and picks.
    {
      typeId: JOB_COLLECTOR,
      id: 'collector',
      name: professionLabel('collector'),
      allowedAtomics: GATHERERS.map((gatherer) => gatherer.atomic),
    },
    { typeId: JOB_CARRIER, id: 'carrier', name: professionLabel('carrier') },
    // Extracted `jobtypes.ini` 9 `allowatomic 39`: the joiner swings the build-house action on the
    // yard site of a vehicle it makes.
    {
      typeId: JOB_JOINER,
      id: 'joiner',
      name: professionLabel('joiner'),
      allowedAtomics: [BUILD_HOUSE_ATOMIC],
    },
    // Extracted `jobtypes.ini` 27 `allowatomic 43`, the signpost-erecting swing.
    {
      typeId: JOB_SCOUT,
      id: 'scout',
      name: professionLabel('scout'),
      allowedAtomics: [BUILD_GUIDE_ATOMIC],
      needsFinishedWorkHouse: false,
    },
    {
      typeId: JOB_HUNTER,
      id: 'hunter',
      name: professionLabel('hunter'),
      allowedAtomics: HUNTER_JOB_ATOMICS,
      changesProduction: false,
      needsFinishedWorkHouse: false,
    },
    {
      typeId: JOB_FISHER,
      id: 'fisher',
      name: professionLabel('fisher'),
      allowedAtomics: [FISH_CAST_ATOMIC, FISH_CAUGHT_ATOMIC, FISH_FAILED_ATOMIC],
    },
    {
      typeId: JOB_FARMER_SLOT,
      id: 'farmer',
      name: professionLabel('farmer'),
      allowedAtomics: [WHEAT_HARVEST_ATOMIC, PLANT_ATOMIC, CULTIVATE_ATOMIC],
      needsWorkHouse: true,
    },
    {
      typeId: JOB_SOLDIER_UNARMED,
      id: 'soldier_unarmed',
      name: messages().soldierClasses.unarmed,
      baseJob: JOB_CIVILIST,
      allowedAtomics: [ATTACK_ATOMIC, SOLDIER_TRAIN_ATOMIC],
      forbiddenAtomics: SOLDIER_FORBIDDEN_ATOMICS,
    },
    // The animal attack bindings use the adult pseudo-job; its base job carries atomic 81.
    { typeId: BABY_ANIMAL_JOB, id: 'baby_animal', allowedAtomics: [ATTACK_ATOMIC] },
    { typeId: ADULT_ANIMAL_JOB, id: 'adult_animal', allowedAtomics: [ATTACK_ATOMIC] },
    {
      typeId: JOB_BUILDER,
      id: 'builder',
      name: professionLabel('builder'),
      allowedAtomics: [BUILD_HOUSE_ATOMIC, BUILD_ROAD_ATOMIC, BUILD_WALL_ATOMIC],
    },
    // The armed classes' extracted `baseJob` is the bare soldier, whose coin-drill clip they play, and a
    // soldier wielding a class's weapon is played as it.
    ...[
      { typeId: JOB_SOLDIER_SPEAR_WOODEN, id: 'soldier_spear_wooden', name: messages().soldierClasses.spear },
      { typeId: JOB_SOLDIER_SPEAR, id: 'soldier_spear', name: messages().soldierClasses.spear },
      { typeId: JOB_SOLDIER_SWORD, id: 'soldier_sword', name: messages().soldierClasses.sword },
      {
        typeId: JOB_SOLDIER_BROADSWORD,
        id: 'soldier_broadsword',
        name: messages().soldierClasses.broadsword,
      },
      { typeId: JOB_ARCHER, id: 'soldier_bow', name: messages().soldierClasses.bow },
      { typeId: JOB_ARCHER_LONG, id: 'soldier_bow_long', name: messages().soldierClasses.longbow },
    ].map((job) => ({
      ...job,
      baseJob: JOB_SOLDIER_UNARMED,
      plays: { profession: JOB_SOLDIER_UNARMED, armed: true as const },
    })),
    // Extracted `jobtypes.ini` 54: the catapult's own trade, which its weapon row binds to. Nobody
    // takes it; it is the vehicle's key.
    { typeId: JOB_VEHICLE_CATAPULT, id: 'vehicle_catapult', allowedAtomics: [ATTACK_ATOMIC] },
  ]) {
    jobs.set(job.typeId, job);
  }
  for (const profession of PROFESSIONS) {
    if (!jobs.has(profession.jobType)) {
      jobs.set(profession.jobType, { typeId: profession.jobType, id: profession.key });
    }
  }
  // Shared with the ordinary gatherer worker-slot trades below. The fisher is already declared above
  // with its dedicated shore-work atomics.
  const gathererAtomics = GATHERERS.map((gatherer) => gatherer.atomic);
  // The breeder's slot is a real trade too: breeding an animal of a species and slaughtering one are the
  // actions its whole cycle hangs on (`jobtypes.ini` breeder `allowatomic 85..88`).
  const breederAtomics = Object.keys(SLAY_ATOMIC_BY_GOOD_ID).flatMap((species) =>
    [PRODUCE_ATOMIC_BY_GOOD_ID[species], SLAY_ATOMIC_BY_GOOD_ID[species]].filter(
      (atomic): atomic is number => atomic !== undefined,
    ),
  );
  for (const slots of Object.values(BUILDING_WORKER_SLOTS)) {
    for (const worker of slots) {
      const jobType = rebaseSlotJob(worker.jobType);
      if (!jobs.has(jobType)) {
        const job: SandboxJob = {
          typeId: jobType,
          id: `worker_${jobType}`,
          name: workerSlotName(worker.jobType),
        };
        // A gatherer slot is a real harvest trade: it works a raw good on the map and delivers into its
        // building, so it needs the harvest atomics.
        if (EXTRACTED_GATHERER_TRADES.has(worker.jobType)) {
          jobs.set(jobType, { ...job, allowedAtomics: gathererAtomics });
        } else if (worker.jobType === JOB_BREEDER) {
          jobs.set(jobType, { ...job, allowedAtomics: breederAtomics });
        } else jobs.set(jobType, job);
      }
    }
  }
  for (const job of extras.jobs ?? []) {
    if (!jobs.has(job.typeId)) jobs.set(job.typeId, job);
  }
  // jobtypes.ini trades 7..30 inherit the civilian; slot jobs keep that ancestry after rebasing.
  // Military, life-stage and vehicle rows do not acquire civilian fists through this catalog rule.
  for (const [typeId, job] of jobs) {
    const original = canonicalJobType(typeId);
    if (original >= JOB_BUILDER && original <= JOB_DRUID) jobs.set(typeId, { ...job, baseJob: JOB_CIVILIST });
  }
  // The two `jobtypes.ini` flags the needs rules read, stamped last so every row above gets them.
  for (const [typeId, job] of jobs) {
    const needsReligion = RELIGION_JOBS.has(canonicalJobType(typeId));
    const ignoresHomeHouse = HOMELESS_JOBS.has(typeId);
    if (needsReligion || ignoresHomeHouse) jobs.set(typeId, { ...job, needsReligion, ignoresHomeHouse });
  }
  return jobs;
}
