import type { HumanJobExperienceType } from '@open-northland/data';
import { SettlerProgress } from '../../components/index.js';
import { type Fixed, fx, ONE } from '../../core/fixed.js';
import type { Entity, World } from '../../ecs/world.js';
import type { SystemContext } from '../context.js';
import { personJobOf } from '../readviews/people/stage.js';
import { isCarrierJob } from '../stores/index.js';
import {
  FIGHT_EXPERIENCE_FULL_UNITS,
  FIGHT_EXPERIENCE_TYPE,
  FIGHT_EXPERIENCE_UNITS_PER_POINT,
  fightExperienceTypeFor,
  generalTrackFor,
  trackFor,
} from './experience.js';

/**
 * The original's experience curve. A track accrues its `experienceFactor` per completed work and the curve
 * reads that total in hundredths ("points"), so the factor is the track's learning rate: a factor-100
 * trade climbs one point per work, wood collection (250) two and a half, the builder (5) one per twenty.
 *
 *   pct(points) = trunc((10000 - 100 * trunc(10000 / (20 * points + 100))) / 98), clamped to [0, 100]
 *
 * a diminishing-returns hyperbola in integer arithmetic: 17/29/38/45/51 percent at points 1..5, 68 at
 * 10, 97 at 100, and 100 from 162 on. Original behavior, matching a bonus table observed on the running
 * original at points 1..11.
 */

/** Raw XP per curve point. */
export const EXPERIENCE_XP_PER_POINT = 100;

/** Curve points raw XP `xp` on any track stands at; partial credit truncates. */
export function experiencePoints(xp: number): number {
  return xp > 0 ? Math.trunc(xp / EXPERIENCE_XP_PER_POINT) : 0;
}

/** The points at which {@link experiencePercent} first reaches 100. */
export const EXPERIENCE_MASTERY_POINTS = 162;

const PERCENT = 100;
/** The curve's fixed-point scale: percent in hundredths. */
const CURVE_SCALE = 10_000;
/** Hundredths one point adds to the hyperbola's denominator. */
const CURVE_POINT_WEIGHT = 20;
/** The denominator's offset, so zero points reads as zero percent. */
const CURVE_OFFSET = 100;
/** The spread the hundredths are divided over, which is what lets the curve reach 100 rather than only
 *  approach it. */
const CURVE_SPREAD = 98;

/** The experience percent at `points`, in [0, 100], monotonically increasing to the plateau. */
export function experiencePercent(points: number): number {
  const p = Math.trunc(points);
  if (p <= 0) return 0;
  const inverse = Math.trunc(CURVE_SCALE / (CURVE_POINT_WEIGHT * p + CURVE_OFFSET));
  const pct = Math.trunc((CURVE_SCALE - CURVE_OFFSET * inverse) / CURVE_SPREAD);
  return Math.min(PERCENT, Math.max(0, pct));
}

/** The experience percent at `points` as a fraction in [0, ONE]. */
export function experienceBonus(points: number): Fixed {
  const pct = experiencePercent(points);
  if (pct >= PERCENT) return ONE;
  return fx.div(fx.fromInt(pct), fx.fromInt(PERCENT));
}

/**
 * Completed-work repeats a settler's raw XP on `track` represents: accrual adds `experienceFactor` per
 * completed work, so dividing it back out recovers the count the `needfor*` requirement gates and the
 * experience rows are stated in. Partial credit truncates, and a rate-0 track represents no repeats.
 */
export function experienceRepeats(xp: number, track: HumanJobExperienceType): number {
  return track.experienceFactor > 0 ? Math.trunc(xp / track.experienceFactor) : 0;
}

/** Requirements sum only the named tracks; XP retains the saved factor-scaled encoding. */
export function requirementRepeats(
  tracks: readonly HumanJobExperienceType[],
  experience: ReadonlyMap<number, number>,
  expTypes: readonly number[],
): number {
  let repeats = 0;
  // Plain loops: the gate is asked per settler per good, and a closure per track adds up.
  for (let i = 0; i < expTypes.length; i++) {
    const id = expTypes[i] as number;
    let track: HumanJobExperienceType | undefined;
    for (let t = 0; t < tracks.length && track === undefined; t++) {
      if (tracks[t]?.typeId === id) track = tracks[t];
    }
    const xp = experience.get(id) ?? 0;
    repeats += track === undefined ? xp : experienceRepeats(xp, track);
  }
  return repeats;
}

/** The raw XP worth `repeats` on an optional track - {@link experienceRepeats}' inverse. */
export function rawXpForRepeats(track: HumanJobExperienceType | undefined, repeats: number): number {
  return repeats * (track?.experienceFactor ?? 1);
}

/**
 * A worker's experience percent for working `goodType`, read on the `(job, good)` track its work accrues
 * into: the product's specialization when content carries one, the profession-general track otherwise
 * and for a good-less work (`null`, the builder's). 0 for a gone or jobless worker, a pairing with no
 * track, or a carrier: a carrier's delivery-earned XP is display-only and must not speed any work.
 */
export function jobExperiencePercent(
  world: World,
  ctx: SystemContext,
  worker: Entity,
  goodType: number | null,
): number {
  const job = personJobOf(world, ctx.content, worker);
  if (job === null || isCarrierJob(ctx, job)) return 0;
  const track = goodType === null ? generalTrackFor(ctx, job) : trackFor(ctx, job, goodType);
  if (track === undefined) return 0;
  const xp = world.get(worker, SettlerProgress).experience.get(track.typeId) ?? 0;
  return experiencePercent(experiencePoints(xp));
}

/** A person's personal fight counter in its stored units ({@link FIGHT_EXPERIENCE_UNITS_PER_POINT} a
 *  point), at most full. */
export function personalFightUnits(experience: ReadonlyMap<number, number>): number {
  const held = experience.get(FIGHT_EXPERIENCE_TYPE.PERSONAL) ?? 0;
  return Math.min(Math.max(held, 0), FIGHT_EXPERIENCE_FULL_UNITS);
}

/** A person's personal fight counter in whole points, a part of a point truncated. */
export function personalFightPoints(experience: ReadonlyMap<number, number>): number {
  return Math.trunc(personalFightUnits(experience) / FIGHT_EXPERIENCE_UNITS_PER_POINT);
}

/** {@link personalFightUnits} of a settler; 0 for one with no progress. */
export function settlerFightUnits(world: World, e: Entity): number {
  const progress = world.tryGet(e, SettlerProgress);
  return progress === undefined ? 0 : personalFightUnits(progress.experience);
}

/** The fight units a blow with `weaponMainType` draws on: the personal counter for a class that trains
 *  it, 0 for the catapult or no class. */
export function fightUnitsWith(
  experience: ReadonlyMap<number, number>,
  weaponMainType: number | null | undefined,
): number {
  if (weaponMainType == null) return 0;
  return fightExperienceTypeFor(weaponMainType) === FIGHT_EXPERIENCE_TYPE.PERSONAL
    ? personalFightUnits(experience)
    : 0;
}

/** The scale of the fight-experience factors: full experience in units times percent, so each stored unit
 *  is one step of a percent's effect and the bonus grows smoothly within a point. */
export const FIGHT_EXPERIENCE_FACTOR_SCALE = FIGHT_EXPERIENCE_FULL_UNITS * PERCENT;
/** The percent full fight experience adds to the damage a person deals. Our rule. */
export const FIGHT_EXPERIENCE_DEALT_PCT_AT_FULL = 40;
/** The percent full fight experience takes off the damage a person is dealt. Our rule. */
export const FIGHT_EXPERIENCE_TAKEN_PCT_AT_FULL = 40;

/** The dealt-damage factor at fight `units` (stored units, not points), over
 *  {@link FIGHT_EXPERIENCE_FACTOR_SCALE}: linear from x1 at 0 to x1.4 at full. */
function fightExperienceDealtFactor(units: number): number {
  return FIGHT_EXPERIENCE_FACTOR_SCALE + FIGHT_EXPERIENCE_DEALT_PCT_AT_FULL * clampedUnits(units);
}

/** The taken-damage factor at fight `units` (stored units, not points), over
 *  {@link FIGHT_EXPERIENCE_FACTOR_SCALE}: linear from x1 at 0 to x0.6 at full. */
export function fightExperienceTakenFactor(units: number): number {
  return FIGHT_EXPERIENCE_FACTOR_SCALE - FIGHT_EXPERIENCE_TAKEN_PCT_AT_FULL * clampedUnits(units);
}

function clampedUnits(units: number): number {
  return Math.min(Math.max(Math.trunc(units), 0), FIGHT_EXPERIENCE_FULL_UNITS);
}

/**
 * The dealt-damage factor of a striker's fight `units` and his carried `dealtPct`, over
 * {@link FIGHT_EXPERIENCE_FACTOR_SCALE}. Our rule: the two raises add, so full experience (+40%) with a
 * 140 strength amulet (+40%) deals x1.80, not x1.96.
 */
export function dealtDamageFactor(units: number, dealtPct: number = PERCENT): number {
  return fightExperienceDealtFactor(units) + (dealtPct - PERCENT) * (FIGHT_EXPERIENCE_FACTOR_SCALE / PERCENT);
}

/** `damage` raised once by the summed {@link dealtDamageFactor}, truncating. */
export function withDealtBonuses(damage: number, units: number, dealtPct: number = PERCENT): number {
  return Math.trunc((damage * dealtDamageFactor(units, dealtPct)) / FIGHT_EXPERIENCE_FACTOR_SCALE);
}

/**
 * `damage` a person with fight `units` takes under his carried `takenPct`, truncating once. Our rule: the
 * experience cut multiplies with the defence amulet, so full experience under a x0.6 amulet takes x0.36.
 */
export function withTakenBonuses(damage: number, units: number, takenPct: number = PERCENT): number {
  const experienceFactor = fightExperienceTakenFactor(units);
  if (takenPct === PERCENT && experienceFactor === FIGHT_EXPERIENCE_FACTOR_SCALE) return damage;
  return Math.trunc((damage * takenPct * experienceFactor) / (PERCENT * FIGHT_EXPERIENCE_FACTOR_SCALE));
}

/**
 * `base` weapon damage raised by the striker's fight `units` alone, truncating, so full experience adds
 * 40%. Our rule, a departure from the original's `base * 200 / (200 - hits)`.
 */
export function withFightExperience(base: number, units: number): number {
  if (base <= 0) return base;
  return withDealtBonuses(base, units);
}
