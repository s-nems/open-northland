import type { ContentSet, WeaponType } from '@open-northland/data';
import {
  Health,
  ownerOf,
  Person,
  Settler,
  SettlerProgress,
  unitDamagePct,
  Weapon,
} from '../../../components/index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { attackerWeapon, targetBlocking, targetMaterial } from '../../conflict/weapons.js';
import type { SystemContext } from '../../context.js';
import { carriedCombatEffects, healingReserveOf } from '../../equipment/effects.js';
import { HUMAN_HITPOINTS } from '../../lifecycle/unit-health.js';
import { ruledUnitPool, scaledByRulePct } from '../../match/strength-rules.js';
import { ownedFightersOf } from '../../movement/collision/owned-fighters.js';
import {
  dealtDamageFactor,
  FIGHT_EXPERIENCE_FACTOR_SCALE,
  fightExperienceTakenFactor,
  fightUnitsWith,
  settlerFightUnits,
} from '../../progression/bonus.js';
import {
  ARMOR_MATERIAL,
  isRangedWeapon,
  WEAPON_MAIN_TYPE,
  weaponDamageVsMaterial,
} from '../../readviews/index.js';

// A fighter's combat value in points, derived from content (owner ruling: strength counts each visible
// unit by its weapon and its armour; short sword, short bow and wooden spear rank low, the advanced
// weapons high; armour none < leather < tunic < chain = plate). Attack: the weapon's damage averaged over
// the armour columns a soldier can wear, ranked within its weapon class: the class's strongest member
// scores the strongest class's top, the others in proportion. That puts a bow's top level with a
// sword's and stands in for its reach; within a class reach and damage rise together. Survival: his
// hitpoints over the damage he takes per blow, averaged over every soldier's weapon, after his armour's
// blocking. Points are attack times survival, the duel value a square law weighs. Approximation: blind
// to the swing rate (the attack clip the trade binds, not the weapon record) and the hit direction. His
// fight experience scales his dealt and taken shares as it scales his blows, and so do the match's damage
// rule and, through his hitpoints, its hitpoint rule.

/** The armour columns a weapon's attack is averaged over, equally: bare and the four base armours. */
const REFERENCE_ARMOUR_MATERIALS: readonly number[] = [
  ARMOR_MATERIAL.NONE,
  ARMOR_MATERIAL.WOOL,
  ARMOR_MATERIAL.LEATHER,
  ARMOR_MATERIAL.CHAIN,
  ARMOR_MATERIAL.PLATE,
];

/** Chain and plate are a counter pair in the content (spears hit plate as hard as swords hit chain), and
 *  the owner ranks them equal: a man in either is weighed against both columns averaged, as if the
 *  reference mix held every weapon and its mirror with the two columns swapped. */
const HEAVY_ARMOUR_PAIR: ReadonlySet<number> = new Set([ARMOR_MATERIAL.CHAIN, ARMOR_MATERIAL.PLATE]);

/** Weapon classes left out of the reference mix a man's survival is weighed against: fists and siege. */
const NON_SOLDIER_CLASSES: ReadonlySet<number> = new Set([
  WEAPON_MAIN_TYPE.NONE,
  WEAPON_MAIN_TYPE.UNARMED,
  WEAPON_MAIN_TYPE.CATAPULT,
]);

/** Scales attack times survival into points (authored): a bare man with a viking short sword at full
 *  hitpoints scores about 17, one in chain with a long sword about 140. */
const POINTS_DIVISOR = 100;

const PERCENT = 100;

/** What a fighter carries beyond his weapon and armour, each read off the unit where the sim exposes it. */
export interface FighterBuffs {
  /** Percent of its damage a blow deals: the strength amulet, and the critical-hit amulet's expected share. */
  readonly dealtPct: number;
  /** Percent of a blow's damage he takes: the defence amulet. */
  readonly takenPct: number;
  /** His hitpoints now, a temple's blessing above the max included, plus his healing potions' reserve. */
  readonly hitpoints: number;
}

/** A fresh man at the human pool with nothing carried. */
export const UNBUFFED: FighterBuffs = { dealtPct: PERCENT, takenPct: PERCENT, hitpoints: HUMAN_HITPOINTS };

/** A fresh man of `owner` with nothing carried, at his side's damage and hitpoint match rules. */
export function unbuffedOf(world: World, owner: number | undefined): FighterBuffs {
  return {
    dealtPct: scaledByRulePct(PERCENT, unitDamagePct(world, owner)),
    takenPct: PERCENT,
    hitpoints: ruledUnitPool(world, owner, HUMAN_HITPOINTS),
  };
}

interface PointsTable {
  readonly reference: readonly WeaponType[];
  /** The highest raw attack among the soldier weapons of each class (`mainType`). */
  readonly classTop: ReadonlyMap<number, number>;
  /** The highest class top: what every class's strongest member scores. */
  readonly top: number;
  readonly attack: Map<WeaponType, number>;
  /** By `material * BLOCKING_KEY_SPAN + blocking`. */
  readonly taken: Map<number, number>;
}

/** Packs a blocking value beside its material; content blocking values sit far below it. */
const BLOCKING_KEY_SPAN = 1 << 16;

/** The class key of a weapon record without a `mainType`. */
const NO_CLASS = -1;

const tables = new WeakMap<ContentSet, PointsTable>();

function classOf(weapon: WeaponType): number {
  return weapon.mainType ?? NO_CLASS;
}

function isSoldierWeapon(weapon: WeaponType): boolean {
  return weapon.goodType !== undefined && !NON_SOLDIER_CLASSES.has(classOf(weapon));
}

/** `weapon`'s damage per blow averaged over {@link REFERENCE_ARMOUR_MATERIALS}. */
function rawAttack(weapon: WeaponType): number {
  let sum = 0;
  for (const material of REFERENCE_ARMOUR_MATERIALS) sum += weaponDamageVsMaterial(weapon, material);
  return Math.floor(sum / REFERENCE_ARMOUR_MATERIALS.length);
}

function tableOf(content: ContentSet): PointsTable {
  let table = tables.get(content);
  if (table === undefined) {
    const soldiers = content.weapons.filter(isSoldierWeapon);
    const classTop = new Map<number, number>();
    let top = 0;
    for (const weapon of soldiers) {
      const raw = rawAttack(weapon);
      const mainType = classOf(weapon);
      if (raw > (classTop.get(mainType) ?? 0)) classTop.set(mainType, raw);
      if (raw > top) top = raw;
    }
    table = {
      reference: soldiers.length > 0 ? soldiers : content.weapons,
      classTop,
      top,
      attack: new Map(),
      taken: new Map(),
    };
    tables.set(content, table);
  }
  return table;
}

/** `weapon`'s attack: its raw damage ranked within its class against the strongest class's top. A weapon
 *  of a class no soldier carries (fists, claws, siege) keeps its raw damage. Memoized per content. */
function weaponAttackScore(content: ContentSet, weapon: WeaponType): number {
  const table = tableOf(content);
  const held = table.attack.get(weapon);
  if (held !== undefined) return held;
  const raw = rawAttack(weapon);
  const classTop = table.classTop.get(classOf(weapon));
  const score = classTop === undefined || classTop <= 0 ? raw : Math.floor((raw * table.top) / classTop);
  table.attack.set(weapon, score);
  return score;
}

/** The damage per blow `weapon` lands on armour `material` after `blocking`. */
function blowTaken(weapon: WeaponType, material: number, blocking: number): number {
  return Math.max(0, weaponDamageVsMaterial(weapon, material) - blocking);
}

/** The damage per blow a man of armour `material` and `blocking` takes, averaged over every soldier's
 *  weapon in the content, at least 1. Memoized per content. */
function armourTakenScore(content: ContentSet, material: number, blocking: number): number {
  const table = tableOf(content);
  const key = material * BLOCKING_KEY_SPAN + blocking;
  const held = table.taken.get(key);
  if (held !== undefined) return held;
  const heavy = HEAVY_ARMOUR_PAIR.has(material);
  let sum = 0;
  for (const weapon of table.reference) {
    sum += heavy
      ? Math.floor(
          (blowTaken(weapon, ARMOR_MATERIAL.CHAIN, blocking) +
            blowTaken(weapon, ARMOR_MATERIAL.PLATE, blocking)) /
            HEAVY_ARMOUR_PAIR.size,
        )
      : blowTaken(weapon, material, blocking);
  }
  const score = Math.max(1, Math.floor(sum / Math.max(1, table.reference.length)));
  table.taken.set(key, score);
  return score;
}

/** One fighter's points, at least 1 for any live man so a body of fist fighters still weighs. */
export function fighterPoints(
  content: ContentSet,
  weapon: WeaponType | null,
  material: number,
  blocking: number,
  buffs: FighterBuffs = UNBUFFED,
): number {
  const attack = weapon === null ? 0 : weaponAttackScore(content, weapon);
  const taken = armourTakenScore(content, material, blocking) * Math.max(1, buffs.takenPct);
  return Math.max(1, Math.floor((attack * buffs.dealtPct * buffs.hitpoints) / (taken * POINTS_DIVISOR)));
}

/** What `e` carries into a fight: his amulets, his fight experience, his hitpoints now and his healing
 *  potions. Experience raises the blows of a melee `weapon` only, as it does in a swing. */
function fighterBuffsOf(
  world: World,
  content: ContentSet,
  e: Entity,
  weapon: WeaponType | null,
): FighterBuffs {
  const effects = carriedCombatEffects(world, content, e);
  const experience = world.tryGet(e, SettlerProgress)?.experience;
  const dealtUnits =
    experience === undefined || weapon === null || isRangedWeapon(weapon)
      ? 0
      : fightUnitsWith(experience, weapon.mainType);
  // Our rule, as a blow lands: the experience and the amulet raises add.
  let dealtPct = Math.trunc(
    (PERCENT * dealtDamageFactor(dealtUnits, effects.damageDealtPct)) / FIGHT_EXPERIENCE_FACTOR_SCALE,
  );
  const critical = effects.criticalHit;
  if (critical !== undefined) {
    dealtPct = Math.floor(
      (dealtPct * (PERCENT * PERCENT + critical.chancePct * (critical.damagePct - PERCENT))) /
        (PERCENT * PERCENT),
    );
  }
  // The damage rule of his side scales every blow he lands.
  dealtPct = scaledByRulePct(dealtPct, unitDamagePct(world, ownerOf(world, e)));
  const health = world.tryGet(e, Health);
  const hitpoints =
    health === undefined
      ? HUMAN_HITPOINTS
      : health.hitpoints + healingReserveOf(world, content, e, health.max);
  const takenPct = Math.floor(
    ((effects.damageTakenPct ?? PERCENT) * fightExperienceTakenFactor(settlerFightUnits(world, e))) /
      FIGHT_EXPERIENCE_FACTOR_SCALE,
  );
  return { dealtPct, takenPct, hitpoints };
}

/** A live fighter's points as anyone who sees him can read them: weapon, armour, amulets, hitpoints. */
export function unitPoints(world: World, ctx: SystemContext, e: Entity): number {
  const settler = world.get(e, Settler);
  const armed = attackerWeapon(ctx, settler.tribe, settler.jobType, world.tryGet(e, Weapon)?.weaponTypeId);
  return fighterPoints(
    ctx.content,
    armed?.weapon ?? null,
    targetMaterial(world, ctx, e),
    targetBlocking(world, ctx, e),
    fighterBuffsOf(world, ctx.content, e, armed?.weapon ?? null),
  );
}

/** Whether a sighted `e` counts in an army: a person with hitpoints left. */
export function isLiveFighter(world: World, e: Entity): boolean {
  return world.has(e, Person) && hasHitpoints(world, e);
}

/** A fighter at zero hitpoints is a body awaiting removal, not a man. */
function hasHitpoints(world: World, e: Entity): boolean {
  return (world.tryGet(e, Health)?.hitpoints ?? 0) > 0;
}

const EVERY_FIGHTER = (): boolean => true;

/** A posted man's weight when men are counted one to one. */
export const COUNTED_ONCE = 1;

/** A body of fighters: its head count and its points. */
export interface ArmyPoints {
  readonly men: number;
  readonly points: number;
}

/**
 * `player`'s live fighters and their points, tower garrisons and men aboard a vehicle (who have no
 * `Position`) included, each man holding a post weighed `postedWeight` times (`isPosted`), only those
 * `counts` admits. The live read, blind to the fog. Costs `player`'s fighters.
 */
export function armyPointsOf(
  world: World,
  ctx: SystemContext,
  player: number,
  postedWeight: number,
  isPosted: (e: Entity) => boolean,
  counts: (e: Entity) => boolean = EVERY_FIGHTER,
): ArmyPoints {
  let men = 0;
  let points = 0;
  const ownedFighters = ownedFightersOf(world, ctx.content, player);
  for (let i = 0; i < ownedFighters.length; i++) {
    const e = ownedFighters[i] as Entity;
    if (!hasHitpoints(world, e) || !counts(e)) continue;
    men++;
    const value = unitPoints(world, ctx, e);
    points += postedWeight !== COUNTED_ONCE && isPosted(e) ? value * postedWeight : value;
  }
  return { men, points };
}

const NEVER_POSTED = (): boolean => false;

/** The points of every live fighter of `player`'s, fit or not, each counted once. Costs `player`'s
 *  fighters. */
export function everyFighterPoints(world: World, ctx: SystemContext, player: number): number {
  return armyPointsOf(world, ctx, player, COUNTED_ONCE, NEVER_POSTED).points;
}
