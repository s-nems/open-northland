import type { ContentSet, WeaponType } from '@open-northland/data';
import { contentIndex } from '../../core/content-index.js';
import { intSqrt } from '../../core/fixed.js';
import { TICKS_PER_MINUTE } from '../../core/loop.js';
import { attackClipTiming } from '../../systems/conflict/weapons.js';
import { personHitpoints } from '../../systems/lifecycle/unit-health.js';
import {
  dealtDamageFactor,
  FIGHT_EXPERIENCE_FACTOR_SCALE,
  fightExperienceTakenFactor,
} from '../../systems/progression/bonus.js';
import { FIGHT_EXPERIENCE_UNITS_PER_POINT } from '../../systems/progression/experience.js';
import { resolvedAtomicLength } from '../../systems/readviews/animations.js';
import {
  ARMOR_MATERIAL,
  armorMaterialForGood,
  isRangedWeapon,
  isSoldierJob,
  playableTribes,
  playedIdentity,
  productionAtomic,
  weaponDamageVsMaterial,
} from '../../systems/readviews/index.js';
import { workerPostsOf } from '../../systems/stores/workplace.js';
import { RANGED_RATE_PCT_PER_REACH, UNARMED_KIT_POINTS } from './tuning.js';

// A kit's strength, its weapon's damage rate times its armor's endurance, both read off the same inputs
// a landed blow is: the weapon's damage column for the armor's material less the armor's blocking, and
// the blows per attack clip the trade binds. A weapon good is averaged over the soldier rows of every
// nation that arm a man with it. Left out: hit direction, amulets, the match's damage and hitpoint
// rules, and the reach of a shot beyond RANGED_RATE_PCT_PER_REACH.

const PERCENT = 100;
/** A kit's points are kept in tenths, so a kit between two whole points still weighs its difference. */
export const KIT_POINT_TENTHS = 10;
/** Fixed-point scale of an endurance, in parts of a minute. */
const ENDURANCE_PARTS_PER_MINUTE = 10_000;
/** Fixed-point scale of the strength ratio a kit's points take the square root of. */
const RATIO_SCALE = 10_000;
const RATIO_SQRT_SCALE = intSqrt(RATIO_SCALE);

/** What content weighs in the score, derived once per content. */
export interface ScoreWeights {
  /** A fighter of the kit, in {@link KIT_POINT_TENTHS} of a point: {@link UNARMED_KIT_POINTS} bare. */
  kitTenths(weaponGood: number | undefined, armorGood: number | undefined): number;
  /** Percent a fighter of the kit is worth at `meanFightPoints` of personal fight experience: 100 at none,
   *  rising with the damage experience adds to his blows and takes off the blows he is dealt. */
  experiencePct(weaponGood: number | undefined, meanFightPoints: number): number;
  /** A building type's hit points, the mean over its looks; 0 for a type with none. */
  buildingHitpoints(buildingType: number): number;
  /** Percent of a standard production cycle one unit of the good costs its own step: its craft clip
   *  over its recipe's ticks, every raw good 100. */
  goodLabourPct(goodType: number): number;
}

interface Armor {
  readonly material: number;
  readonly blocking: number;
}

/** A weapon row with the blows its trade's attack clip lands and the clip's ticks. */
interface ArmedRow {
  readonly weapon: WeaponType;
  readonly blows: number;
  readonly clipTicks: number;
}

const UNARMORED: Armor = { material: ARMOR_MATERIAL.NONE, blocking: 0 };

function meanFloor(values: readonly number[], fallback: number): number {
  if (values.length === 0) return fallback;
  let sum = 0;
  for (const value of values) sum += value;
  return Math.floor(sum / values.length);
}

function armorOfGood(content: ContentSet, armorGood: number | undefined): Armor {
  if (armorGood === undefined) return UNARMORED;
  const material = armorMaterialForGood(content, armorGood);
  if (material === null) return UNARMORED;
  return { material, blocking: contentIndex(content).armorByGoodType.get(armorGood)?.blockingValue ?? 0 };
}

/** Damage per minute `row` lands on `armor`. */
function damagePerMinute(row: ArmedRow, armor: Armor): number {
  const blow = Math.max(0, weaponDamageVsMaterial(row.weapon, armor.material) - armor.blocking);
  return Math.floor((blow * row.blows * TICKS_PER_MINUTE) / row.clipTicks);
}

function armedRow(content: ContentSet, weapon: WeaponType, tribe: number): ArmedRow {
  const clip = attackClipTiming(content, playedIdentity(tribe, weapon.jobType ?? null));
  return { weapon, blows: clip.blows, clipTicks: Math.max(1, clip.length) };
}

class ContentScoreWeights implements ScoreWeights {
  /** Bare and every armor good's protection, the mix a weapon's rate is averaged over. */
  private readonly armors: readonly Armor[];
  /** Weapon good -> the soldier rows that arm a man with it. */
  private readonly rowsByGood = new Map<number, ArmedRow[]>();
  private readonly soldierRows: readonly ArmedRow[];
  private readonly fistRows: readonly ArmedRow[];
  private readonly unarmedStrength: number;
  private readonly kits = new Map<string, number>();
  private readonly buildings = new Map<number, number>();
  /** Good -> labour percent, filled on the first ask. */
  private labour: ReadonlyMap<number, number> | null = null;

  constructor(private readonly content: ContentSet) {
    this.armors = [
      UNARMORED,
      ...content.armor.flatMap((armor) =>
        armor.goodType === undefined ? [] : [armorOfGood(content, armor.goodType)],
      ),
    ];
    const nations = new Set(playableTribes(content).map((tribe) => tribe.typeId));
    const soldierRows: ArmedRow[] = [];
    for (const weapon of content.weapons) {
      const { goodType: good, tribeType: tribe } = weapon;
      if (good === undefined || tribe === undefined || !nations.has(tribe)) continue;
      if (!isSoldierJob(content, weapon.jobType ?? null)) continue;
      const row = armedRow(content, weapon, tribe);
      soldierRows.push(row);
      const rows = this.rowsByGood.get(good);
      if (rows === undefined) this.rowsByGood.set(good, [row]);
      else rows.push(row);
    }
    this.soldierRows = soldierRows;
    this.fistRows = [...contentIndex(content).fistsByTribe]
      .filter(([tribe]) => nations.has(tribe))
      .map(([tribe, weapon]) => armedRow(content, weapon, tribe));
    this.unarmedStrength = Math.max(1, this.rate(this.fistRows) * this.endurance(UNARMORED));
  }

  /** Damage per minute `rows` land, each averaged over {@link armors}, then over the rows; a ranged row
   *  gains its reach's share. */
  private rate(rows: readonly ArmedRow[]): number {
    return meanFloor(
      rows.map((row) => {
        const raw = meanFloor(
          this.armors.map((armor) => damagePerMinute(row, armor)),
          0,
        );
        if (!isRangedWeapon(row.weapon)) return raw;
        return Math.floor((raw * (PERCENT + RANGED_RATE_PCT_PER_REACH * row.weapon.maxRange)) / PERCENT);
      }),
      0,
    );
  }

  /** How long a man of `armor` stands, in parts of a minute: his hit points over the damage per minute
   *  the soldier rows land on him on average. */
  private endurance(armor: Armor): number {
    const taken = Math.max(
      1,
      meanFloor(
        this.soldierRows.map((row) => damagePerMinute(row, armor)),
        0,
      ),
    );
    return Math.floor((personHitpoints(this.content) * ENDURANCE_PARTS_PER_MINUTE) / taken);
  }

  private rowsOf(weaponGood: number | undefined): readonly ArmedRow[] {
    return (weaponGood === undefined ? undefined : this.rowsByGood.get(weaponGood)) ?? this.fistRows;
  }

  kitTenths(weaponGood: number | undefined, armorGood: number | undefined): number {
    const key = `${weaponGood ?? ''}:${armorGood ?? ''}`;
    const held = this.kits.get(key);
    if (held !== undefined) return held;
    const strength =
      this.rate(this.rowsOf(weaponGood)) * this.endurance(armorOfGood(this.content, armorGood));
    const root = intSqrt(Math.floor((strength * RATIO_SCALE) / this.unarmedStrength));
    const tenths = Math.round((UNARMED_KIT_POINTS * KIT_POINT_TENTHS * root) / RATIO_SQRT_SCALE);
    this.kits.set(key, tenths);
    return tenths;
  }

  experiencePct(weaponGood: number | undefined, meanFightPoints: number): number {
    const units = Math.max(0, meanFightPoints) * FIGHT_EXPERIENCE_UNITS_PER_POINT;
    // A shot draws on no experience as it lands; the cut on blows taken holds for every fighter.
    const ranged = this.rowsOf(weaponGood).some((row) => isRangedWeapon(row.weapon));
    const dealt = ranged ? FIGHT_EXPERIENCE_FACTOR_SCALE : dealtDamageFactor(units);
    const taken = Math.max(1, fightExperienceTakenFactor(units));
    return intSqrt(Math.floor((PERCENT * PERCENT * dealt) / taken));
  }

  buildingHitpoints(buildingType: number): number {
    const held = this.buildings.get(buildingType);
    if (held !== undefined) return held;
    const pools: number[] = [];
    for (const look of contentIndex(this.content).looks.byId) {
      if (look.typeId === buildingType && look.hitpoints !== undefined) pools.push(look.hitpoints);
    }
    const hitpoints = meanFloor(pools, 0);
    this.buildings.set(buildingType, hitpoints);
    return hitpoints;
  }

  goodLabourPct(goodType: number): number {
    this.labour ??= this.indexLabour();
    return this.labour.get(goodType) ?? PERCENT;
  }

  /** Each recipe output's craft clip over the recipe's ticks, averaged over every nation and post whose
   *  clip resolves, as a batch is timed; a recipe no clip resolves for counts its own ticks. */
  private indexLabour(): ReadonlyMap<number, number> {
    const nations = playableTribes(this.content);
    const shares = new Map<number, number[]>();
    for (const building of this.content.buildings) {
      const posts = workerPostsOf(this.content, building.typeId);
      for (const recipe of building.recipes) {
        for (const output of recipe.outputs) {
          const perUnit = Math.max(1, recipe.ticks * output.amount);
          const own: number[] = [];
          for (const tribe of nations) {
            for (const post of posts) {
              const crafter = playedIdentity(tribe.typeId, post.jobType);
              const atomic = productionAtomic(this.content, crafter, output.goodType);
              const ticks =
                atomic === undefined ? undefined : resolvedAtomicLength(this.content, crafter, atomic);
              if (ticks !== undefined) own.push(Math.floor((ticks * PERCENT) / perUnit));
            }
          }
          if (own.length === 0) own.push(Math.floor((recipe.ticks * PERCENT) / perUnit));
          const held = shares.get(output.goodType);
          if (held === undefined) shares.set(output.goodType, own);
          else held.push(...own);
        }
      }
    }
    return new Map([...shares].map(([good, values]) => [good, meanFloor(values, PERCENT)]));
  }
}

const memo = new WeakMap<ContentSet, ScoreWeights>();

/** The score's weights for `content`, derived once per content object. */
export function scoreWeights(content: ContentSet): ScoreWeights {
  let weights = memo.get(content);
  if (weights === undefined) {
    weights = new ContentScoreWeights(content);
    memo.set(content, weights);
  }
  return weights;
}
