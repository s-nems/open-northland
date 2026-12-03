import { ANIMAL_AGE_JOBS, type AnimalType, type ContentSet } from '@open-northland/data';
import { contentIndex } from '../../../core/content-index.js';

/**
 * The {@link AnimalType} record for `tribeType`, or null for a civilization or unknown tribe.
 * `animaltypes.ini` reuses a `tribetype` for a couple of records, so the first match in source-array
 * order wins.
 */
export function animalRecord(content: ContentSet, tribeType: number): AnimalType | null {
  return contentIndex(content).animalsByTribe.get(tribeType) ?? null;
}

/**
 * Whether `tribeType` is wildlife - a tribe the source gave an `[animaltype]` record. False for a
 * civilization, for an unknown tribe, and for the two humanoid monster tribes; none may be silently
 * reclassified as wildlife.
 *
 * Source basis: `animaltypes.ini` records cover exactly `tribetype` 8..41, the `TRIBE_TYPE_ANIMAL_*`
 * block of `logicdefines.inc`. An empty `jobEnables` tech graph is not the signature - weresnake (5)
 * and werewolf (6) carry none either, yet `logicdefines.inc` declares them `TRIBE_TYPE_HUMAN_*`.
 */
export function isAnimalTribe(content: ContentSet, tribeType: number): boolean {
  return animalRecord(content, tribeType) !== null;
}

/** `animaltypes.ini` `aggressive`: the animal attacks civilizations unprovoked. */
export function isAggressiveAnimal(content: ContentSet, tribeType: number): boolean {
  return animalRecord(content, tribeType)?.aggressive ?? false;
}

/** `animaltypes.ini` `getAngry`: passive until struck, then hostile for {@link angryGameTimeOf} ticks. */
export function isProvokableAnimal(content: ContentSet, tribeType: number): boolean {
  return animalRecord(content, tribeType)?.getAngry ?? false;
}

/** `animaltypes.ini` `angryGameTime` in game ticks, or 0 without an animal record. */
export function angryGameTimeOf(content: ContentSet, tribeType: number): number {
  return animalRecord(content, tribeType)?.angryGameTime ?? 0;
}

/**
 * `animaltypes.ini` `maximumdistancetostaypoint` in half-cell node Manhattan distance, or 0 without an
 * animal record. Scalar so the per-creature, per-tick grazing read mints no object.
 */
export function stayPointRangeOf(content: ContentSet, tribeType: number): number {
  return animalRecord(content, tribeType)?.maximumDistanceToStayPoint ?? 0;
}

/**
 * `animaltypes.ini` `cannotbeattacked`: decorative fauna a civilization can never target, even when
 * flagged aggressive.
 */
export function animalCannotBeAttacked(content: ContentSet, tribeType: number): boolean {
  return animalRecord(content, tribeType)?.cannotBeAttacked ?? false;
}

/**
 * `animaltypes.ini` `catchable`: a scout may claim it by contact and a farm may pen it. Huntability is
 * the separate {@link isHuntablePrey} flag.
 */
export function isCatchableAnimal(content: ContentSet, tribeType: number): boolean {
  return animalRecord(content, tribeType)?.catchable ?? false;
}

/** `animaltypes.ini` `ignorehouses`: the animal paths through buildings instead of around them. */
export function ignoresHousesAnimal(content: ContentSet, tribeType: number): boolean {
  return animalRecord(content, tribeType)?.ignoreHouses ?? false;
}

/**
 * `animaltypes.ini` `hitpoints_adult` (200..50000), or null without an animal record. Human hitpoints
 * are stamped elsewhere.
 */
export function animalHitpoints(content: ContentSet, tribeType: number): number | null {
  const animal = animalRecord(content, tribeType);
  return animal === null ? null : animal.hitpointsAdult;
}

/**
 * `animaltypes.ini` `hitpoints_baby`, or null without an animal record. Read straight rather than
 * derived: the source carries the two pools independently and they diverge.
 */
export function animalBabyHitpoints(content: ContentSet, tribeType: number): number | null {
  const animal = animalRecord(content, tribeType);
  return animal === null ? null : animal.hitpointsBaby;
}

/** The `jobtypes.ini` job of a young animal; the adult's grows from it. */
const YOUNG_ANIMAL_JOB = ANIMAL_AGE_JOBS.young;

/** Whether `jobType` is the age a young animal holds, which a script spawns an animal at. */
export function isYoungAnimalJob(content: ContentSet, jobType: number): boolean {
  return contentIndex(content).jobs.get(jobType)?.id === YOUNG_ANIMAL_JOB;
}

/** Verbatim `animaltypes.ini` herd and spawn params. The three distances are half-cell node Manhattan. */
interface HerdParams {
  /** `maximumgroupsize`, 0 when solitary or omitted by the source. */
  readonly maxGroupSize: number;
  /** `searchforleader`: the member follows a herd leader instead of roaming solo. */
  readonly searchForLeader: boolean;
  /** `maximumleaderdistance` */
  readonly leaderDistance: number;
  /** `maximumdistancetobirthpoint` */
  readonly birthPointRange: number;
  /** `maximumdistancetostaypoint` */
  readonly stayPointRange: number;
}

export function herdParams(content: ContentSet, tribeType: number): HerdParams | null {
  const animal = animalRecord(content, tribeType);
  if (animal === null) return null;
  return {
    maxGroupSize: animal.maximumGroupSize,
    searchForLeader: animal.searchForLeader,
    leaderDistance: animal.maximumLeaderDistance,
    birthPointRange: animal.maximumDistanceToBirthPoint,
    stayPointRange: animal.maximumDistanceToStayPoint,
  };
}

interface Locomotion {
  /** `movespeed`, 8 when omitted by the source. */
  readonly walkSpeed: number;
  /** `runspeed`, 0 when omitted by the source. */
  readonly runSpeed: number;
}

export function locomotionOf(content: ContentSet, tribeType: number): Locomotion | null {
  const animal = animalRecord(content, tribeType);
  if (animal === null) return null;
  return { walkSpeed: animal.moveSpeed, runSpeed: animal.runSpeed };
}

/**
 * `animaltypes.ini` `warrantable`: game. Original behavior: the hunter's own prey search takes only wild
 * animals of a warrantable type; predators, decorative fauna and the rest are hunted only on an order.
 */
export function isHuntablePrey(content: ContentSet, tribeType: number): boolean {
  return animalRecord(content, tribeType)?.warrantable ?? false;
}
