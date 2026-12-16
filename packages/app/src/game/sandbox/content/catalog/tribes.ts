import {
  ATTACK_ATOMIC,
  BUILD_GUIDE_ATOMIC,
  BUILD_HOUSE_ATOMIC,
  BUILD_ROAD_ATOMIC,
  BUILD_WALL_ATOMIC,
  CHEER_ATOMIC,
  CULTIVATE_ATOMIC,
  EAT_ATOMIC,
  EXERCISE_ATOMIC,
  HARVEST_CADAVER_ATOMIC,
  HIVE_DRAW_ATOMIC,
  KISS_ATOMIC,
  KISSED_ATOMIC,
  LISTEN_ATOMIC,
  PLANT_ATOMIC,
  PRAY_ATOMIC,
  SLEEP_ATOMIC,
  SOLDIER_TRAIN_ATOMIC,
  STORE_PICKUP_ATOMIC,
  STORE_PILEUP_ATOMIC,
  TALK_ATOMIC,
  WELL_DRAW_ATOMIC,
  WHEAT_HARVEST_ATOMIC,
} from '@open-northland/content/catalog/atomics';
import { CREATURE_ATTACKS, SANDBOX_MONSTER_TRIBES } from '@open-northland/content/catalog/creatures';
import { PRODUCE_ATOMIC_BY_GOOD_ID, SLAY_ATOMIC_BY_GOOD_ID } from '@open-northland/content/catalog/goods';
import {
  GATHERERS,
  JOB_FARMER_SLOT,
  JOB_VEHICLE_CATAPULT,
  rebaseSlotJob,
} from '@open-northland/content/catalog/ids/index';
import {
  JOB_ARCHER,
  JOB_ARCHER_LONG,
  JOB_BABY_FEMALE,
  JOB_BABY_MALE,
  JOB_BREEDER,
  JOB_BUILDER,
  JOB_CHILD_FEMALE,
  JOB_CHILD_MALE,
  JOB_CIVILIST,
  JOB_HUNTER,
  JOB_JOINER,
  JOB_SCOUT,
  JOB_SOLDIER_BROADSWORD,
  JOB_SOLDIER_SPEAR,
  JOB_SOLDIER_SWORD,
  JOB_SOLDIER_UNARMED,
  JOB_WOMAN,
} from '@open-northland/content/catalog/jobs';
import type { JobEnables, JobRequirement, TribeKind, TribeRecord } from '@open-northland/data';
import { systems } from '@open-northland/sim';
import { PRIMARY_TRIBE } from '../../../rules.js';
import { NATION_SOLDIER_SWINGS, SWING_CLASSES, type SwingClass, soldierSwingClip } from '../../combat.js';
import {
  CIVILIST_EAT_ANIMATION,
  CIVILIST_PRAY_ANIMATION,
  CIVILIST_SLEEP_ANIMATION,
  SOLDIER_EAT_ANIMATION,
  SOLDIER_SLEEP_ANIMATION,
  WOMAN_EAT_ANIMATION,
  WOMAN_SLEEP_ANIMATION,
} from '../../need-animations.js';
import {
  BREEDER_PRODUCE_ANIMATION_BY_SPECIES,
  BREEDER_SLAY_ANIMATION_BY_SPECIES,
  BUILD_GUIDE_ANIMATION,
  BUILD_HOUSE_ANIMATION,
  BUILD_ROAD_ANIMATION,
  BUILD_WALL_ANIMATION,
  CIVILIST_EXERCISE_ANIMATION,
  CIVILIST_IDLE_SHORT_ANIMATIONS,
  CIVILIST_LISTEN_ANIMATION,
  CIVILIST_TALK_ANIMATION,
  FARMER_REAP_ANIMATION,
  FARMER_SOW_ANIMATION,
  FARMER_WATER_ANIMATION,
  HIVE_DRAW_ANIMATION,
  SOLDIER_TRAIN_ANIMATION,
  STORE_PICKUP_ANIMATION,
  STORE_PILEUP_ANIMATION,
  WELL_DRAW_ANIMATION,
  WOMAN_LISTEN_ANIMATION,
  WOMAN_TALK_ANIMATION,
} from '../../work-animations.js';
import type { SandboxContentExtras } from '../types.js';
import { SANDBOX_ANIMAL_TRIBES } from './animals.js';
import { CATAPULT_ANIMATION } from './atomic-animations.js';
import { SANDBOX_JOB_ENABLES } from './tech-graph.js';

/** `logicdefines.inc` MAKE_LOVE. The sim pins the same decoded define, so neither can drift alone. */
const MAKE_LOVE_ATOMIC = 78;

export interface SandboxTribe extends Pick<TribeRecord, 'monster'> {
  readonly typeId: number;
  readonly id: string;
  readonly kind: TribeKind;
  readonly naturalWeaponType?: number;
  readonly jobEnables?: readonly JobEnables[];
  readonly jobRequirements?: readonly JobRequirement[];
  readonly atomicBindings?: unknown[];
}

/** The training bucket every extracted `trainfor*` row names; the school reads only the row's amount. */
const SCHOOL_TRAINING_EXPERIENCE_TYPE = 77;

/** The soldier job each attack clip class is bound to, as the vikings bind theirs. */
const SWING_JOBS: Readonly<Record<SwingClass, number>> = {
  fist: JOB_SOLDIER_UNARMED,
  spear: JOB_SOLDIER_SPEAR,
  sword: JOB_SOLDIER_SWORD,
  broadsword: JOB_SOLDIER_BROADSWORD,
  bow: JOB_ARCHER,
  bow_long: JOB_ARCHER_LONG,
};

/** `nation`'s soldier attack bindings: each class's job swings that nation's clip of the class. */
function soldierSwingBindings(nation: string) {
  return SWING_CLASSES.map((swing) => ({
    jobType: SWING_JOBS[swing],
    atomicId: ATTACK_ATOMIC,
    animation: soldierSwingClip(nation, swing),
  }));
}

export function buildSandboxTribes(extras: SandboxContentExtras): Map<number, SandboxTribe> {
  const tribes = new Map<number, SandboxTribe>();
  tribes.set(PRIMARY_TRIBE, {
    typeId: PRIMARY_TRIBE,
    id: 'viking',
    kind: 'civilization',
    atomicBindings: [
      ...GATHERERS.map((gatherer) => ({
        jobType: gatherer.job,
        atomicId: gatherer.atomic,
        animation: gatherer.animation,
      })),
      // The breeder's species actions, the original's `setatomic 16 85..88` rows: the sim reads which
      // species a slaughter belongs to off the clip name.
      ...Object.keys(SLAY_ATOMIC_BY_GOOD_ID).flatMap((species) =>
        [
          {
            atomicId: PRODUCE_ATOMIC_BY_GOOD_ID[species],
            animation: BREEDER_PRODUCE_ANIMATION_BY_SPECIES[species],
          },
          {
            atomicId: SLAY_ATOMIC_BY_GOOD_ID[species],
            animation: BREEDER_SLAY_ANIMATION_BY_SPECIES[species],
          },
        ].flatMap(({ atomicId, animation }) =>
          atomicId === undefined || animation === undefined
            ? []
            : [{ jobType: rebaseSlotJob(JOB_BREEDER), atomicId, animation }],
        ),
      ),
      // Bound for the woman and civilian jobs, as the original's `setatomic 5/6` rows do.
      { jobType: JOB_WOMAN, atomicId: KISS_ATOMIC, animation: 'viking_woman_kiss' },
      { jobType: JOB_WOMAN, atomicId: KISSED_ATOMIC, animation: 'viking_woman_kissed' },
      { jobType: JOB_WOMAN, atomicId: MAKE_LOVE_ATOMIC, animation: 'viking_woman_make_love' },
      { jobType: JOB_CIVILIST, atomicId: CHEER_ATOMIC, animation: 'viking_civilist_enjoy' },
      { jobType: JOB_WOMAN, atomicId: CHEER_ATOMIC, animation: 'viking_woman_enjoy' },
      { jobType: JOB_CIVILIST, atomicId: ATTACK_ATOMIC, animation: 'viking_civilist_attack' },
      { jobType: JOB_CIVILIST, atomicId: KISS_ATOMIC, animation: 'viking_civilist_kiss' },
      { jobType: JOB_CIVILIST, atomicId: KISSED_ATOMIC, animation: 'viking_civilist_kissed' },
      { jobType: JOB_CIVILIST, atomicId: MAKE_LOVE_ATOMIC, animation: 'viking_civilist_make_love' },
      // The stroke rest slots; every gathering trade resolves them through the sim's civilian fallback.
      ...systems.IDLE_SHORT_ATOMIC_IDS.flatMap((atomicId, slot) => {
        const animation = CIVILIST_IDLE_SHORT_ANIMATIONS[slot];
        return animation === undefined ? [] : [{ jobType: JOB_CIVILIST, atomicId, animation }];
      }),
      // Every other trade resolves talk and listen through the sim's civilian fallback, the original's
      // `baseatomics 6` inheritance.
      { jobType: JOB_WOMAN, atomicId: TALK_ATOMIC, animation: WOMAN_TALK_ANIMATION },
      { jobType: JOB_WOMAN, atomicId: LISTEN_ATOMIC, animation: WOMAN_LISTEN_ANIMATION },
      { jobType: JOB_CIVILIST, atomicId: TALK_ATOMIC, animation: CIVILIST_TALK_ANIMATION },
      { jobType: JOB_CIVILIST, atomicId: LISTEN_ATOMIC, animation: CIVILIST_LISTEN_ANIMATION },
      // The need slots, the original's `setatomic 5/6/31 8/10/12` rows. Every working trade resolves its
      // meal and its rest through the sim's civilian fallback, the original's `baseatomics 6` inheritance.
      { jobType: JOB_WOMAN, atomicId: EAT_ATOMIC, animation: WOMAN_EAT_ANIMATION },
      { jobType: JOB_WOMAN, atomicId: SLEEP_ATOMIC, animation: WOMAN_SLEEP_ANIMATION },
      { jobType: JOB_CIVILIST, atomicId: EAT_ATOMIC, animation: CIVILIST_EAT_ANIMATION },
      { jobType: JOB_CIVILIST, atomicId: SLEEP_ATOMIC, animation: CIVILIST_SLEEP_ANIMATION },
      { jobType: JOB_CIVILIST, atomicId: PRAY_ATOMIC, animation: CIVILIST_PRAY_ANIMATION },
      { jobType: JOB_SOLDIER_UNARMED, atomicId: EAT_ATOMIC, animation: SOLDIER_EAT_ANIMATION },
      { jobType: JOB_SOLDIER_UNARMED, atomicId: SLEEP_ATOMIC, animation: SOLDIER_SLEEP_ANIMATION },
      // The original's `setatomic 6 89` row; any other trade sent to train falls back to the civilian.
      { jobType: JOB_CIVILIST, atomicId: EXERCISE_ATOMIC, animation: CIVILIST_EXERCISE_ANIMATION },
      // The well and hive shelf actions (`setatomic 6 44/45`); every trade lifting there falls back to
      // the civilian.
      { jobType: JOB_CIVILIST, atomicId: WELL_DRAW_ATOMIC, animation: WELL_DRAW_ANIMATION },
      { jobType: JOB_CIVILIST, atomicId: HIVE_DRAW_ATOMIC, animation: HIVE_DRAW_ANIMATION },
      { jobType: JOB_SOLDIER_UNARMED, atomicId: ATTACK_ATOMIC, animation: 'viking_fist_attack' },
      // The original's `setatomic 31 90` row; the armed classes reach it through their `baseJob`.
      { jobType: JOB_SOLDIER_UNARMED, atomicId: SOLDIER_TRAIN_ATOMIC, animation: SOLDIER_TRAIN_ANIMATION },
      { jobType: JOB_BUILDER, atomicId: BUILD_HOUSE_ATOMIC, animation: BUILD_HOUSE_ANIMATION },
      { jobType: JOB_BUILDER, atomicId: BUILD_ROAD_ATOMIC, animation: BUILD_ROAD_ANIMATION },
      { jobType: JOB_BUILDER, atomicId: BUILD_WALL_ATOMIC, animation: BUILD_WALL_ANIMATION },
      { jobType: JOB_SCOUT, atomicId: BUILD_GUIDE_ATOMIC, animation: BUILD_GUIDE_ANIMATION },
      { jobType: JOB_FARMER_SLOT, atomicId: WHEAT_HARVEST_ATOMIC, animation: FARMER_REAP_ANIMATION },
      { jobType: JOB_FARMER_SLOT, atomicId: PLANT_ATOMIC, animation: FARMER_SOW_ANIMATION },
      { jobType: JOB_FARMER_SLOT, atomicId: CULTIVATE_ATOMIC, animation: FARMER_WATER_ANIMATION },
      { jobType: JOB_SOLDIER_SPEAR, atomicId: ATTACK_ATOMIC, animation: 'viking_spear_attack' },
      { jobType: JOB_SOLDIER_SWORD, atomicId: ATTACK_ATOMIC, animation: 'viking_sword_attack' },
      { jobType: JOB_SOLDIER_BROADSWORD, atomicId: ATTACK_ATOMIC, animation: 'viking_broadsword_attack' },
      { jobType: JOB_ARCHER, atomicId: ATTACK_ATOMIC, animation: 'viking_bow_attack' },
      { jobType: JOB_ARCHER_LONG, atomicId: ATTACK_ATOMIC, animation: 'viking_bow_long_attack' },
      { jobType: JOB_HUNTER, atomicId: ATTACK_ATOMIC, animation: 'viking_hunter_attack' },
      { jobType: JOB_VEHICLE_CATAPULT, atomicId: ATTACK_ATOMIC, animation: CATAPULT_ANIMATION },
      {
        jobType: JOB_HUNTER,
        atomicId: HARVEST_CADAVER_ATOMIC,
        animation: 'viking_hunter_harvest_cadaver',
      },
      // The civilian's store pair, which every trade inherits as the real tribes' do.
      { jobType: JOB_CIVILIST, atomicId: STORE_PICKUP_ATOMIC, animation: STORE_PICKUP_ANIMATION },
      { jobType: JOB_CIVILIST, atomicId: STORE_PILEUP_ATOMIC, animation: STORE_PILEUP_ANIMATION },
      // The woman and the children have no base job: the real ones bind rows of their own, and the sandbox,
      // with no art of theirs, binds them the civilian's clips.
      ...[JOB_WOMAN, JOB_BABY_FEMALE, JOB_BABY_MALE, JOB_CHILD_FEMALE, JOB_CHILD_MALE].flatMap((jobType) =>
        systems.IDLE_SHORT_ATOMIC_IDS.flatMap((atomicId, slot) => {
          const animation = CIVILIST_IDLE_SHORT_ANIMATIONS[slot];
          return animation === undefined ? [] : [{ jobType, atomicId, animation }];
        }),
      ),
      { jobType: JOB_WOMAN, atomicId: STORE_PICKUP_ATOMIC, animation: STORE_PICKUP_ANIMATION },
      { jobType: JOB_WOMAN, atomicId: STORE_PILEUP_ATOMIC, animation: STORE_PILEUP_ANIMATION },
      { jobType: JOB_WOMAN, atomicId: ATTACK_ATOMIC, animation: 'viking_civilist_attack' },
      ...[JOB_CHILD_FEMALE, JOB_CHILD_MALE].flatMap((jobType) => [
        { jobType, atomicId: SLEEP_ATOMIC, animation: CIVILIST_SLEEP_ANIMATION },
        { jobType, atomicId: LISTEN_ATOMIC, animation: CIVILIST_LISTEN_ANIMATION },
      ]),
    ],
    jobEnables: SANDBOX_JOB_ENABLES,
    jobRequirements: [
      // Owned CnMod tribetypes.ini: trainforjob 9 10 77.
      {
        requirement: 'train',
        target: 'job',
        targetId: JOB_JOINER,
        amount: 10,
        experienceTypes: [SCHOOL_TRAINING_EXPERIENCE_TYPE],
      },
    ],
  });
  const creatures: readonly Omit<SandboxTribe, 'atomicBindings'>[] = [
    ...SANDBOX_ANIMAL_TRIBES.map((tribe) => ({ ...tribe, kind: 'animal' as const })),
    ...SANDBOX_MONSTER_TRIBES.map((tribe) => ({ ...tribe, kind: 'monster' as const })),
  ];
  for (const tribe of creatures) {
    tribes.set(tribe.typeId, {
      ...tribe,
      atomicBindings: CREATURE_ATTACKS.filter((attack) => attack.tribeType === tribe.typeId).map(
        (attack) => ({
          jobType: attack.jobType,
          atomicId: ATTACK_ATOMIC,
          animation: attack.name,
        }),
      ),
    });
  }
  for (const tribe of [
    { typeId: 2, id: 'frank' },
    { typeId: 3, id: 'byzantine' },
    { typeId: 4, id: 'saracen' },
    { typeId: 7, id: 'egypt' },
    ...(extras.tribes ?? []),
  ]) {
    if (!tribes.has(tribe.typeId)) {
      // No tech graph: an empty edge list gates nothing, so an extra tribe's buildings stay enabled
      // without an enabler settler. Its soldiers swing their own nation's attack clips.
      const swings = NATION_SOLDIER_SWINGS[tribe.id];
      tribes.set(tribe.typeId, {
        typeId: tribe.typeId,
        id: tribe.id,
        kind: 'civilization',
        ...(swings === undefined ? {} : { atomicBindings: soldierSwingBindings(tribe.id) }),
      });
    }
  }
  return tribes;
}
