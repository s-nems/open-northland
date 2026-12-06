import type { ArmorType, EquipClass } from '@open-northland/data';
import { CIVILIZATIONS } from '../../catalog/civilizations.js';
import { CREATURE_WEAPONS, NATURAL_WEAPON_TYPE } from '../../catalog/creatures.js';
import {
  JOB_ARCHER,
  JOB_ARCHER_LONG,
  JOB_HUNTER,
  JOB_SOLDIER_BROADSWORD,
  JOB_SOLDIER_SPEAR,
  JOB_SOLDIER_SPEAR_WOODEN,
  JOB_SOLDIER_SWORD,
  JOB_SOLDIER_UNARMED,
} from '../../catalog/jobs.js';
import { PRIMARY_TRIBE } from '../rules.js';
import {
  EQUIP_GOODS,
  GOOD_ARMOR_CHAIN,
  GOOD_ARMOR_LEATHER,
  GOOD_ARMOR_PLATE,
  GOOD_ARMOR_WOOL,
  GOOD_BOW_LONG,
  GOOD_BOW_SHORT,
  GOOD_SPEAR_IRON,
  GOOD_SPEAR_WOODEN,
  GOOD_SWORD_LONG,
  GOOD_SWORD_SHORT,
  JOB_VEHICLE_CATAPULT,
  WEAPON_BROADSWORD,
  WEAPON_CATAPULT,
  WEAPON_FISTS,
  WEAPON_HOUSE_BOW,
  WEAPON_HUNTER_BOW,
  WEAPON_LONG_BOW,
  WEAPON_SHORT_BOW,
  WEAPON_SPEAR,
  WEAPON_SWORD,
  WEAPON_WOODEN_SPEAR,
} from './ids/index.js';

const ARROW_MUNITION = 1;
const ROCK_MUNITION = 2;
const CATAPULT_MAIN_TYPE = 7;
const SIEGE_DAMAGE_TYPE = 2;
/** The catapult's `weapons.ini` type 21 row as the data pack sets it: the pack's balance raises the far
 *  reach from 24 and the stone's speed from 3, and every damage column to 125%, rounded down. Extracted
 *  damage columns: bare, wool, leather, chain, plate, vehicle/wood, house. */
export const CATAPULT_MIN_RANGE = 8;
export const CATAPULT_MAX_RANGE = 26;
const CATAPULT_SPEED = 4;
const EXTRACTED_CATAPULT_DAMAGE = {
  '0': 8000,
  '1': 4000,
  '2': 6000,
  '3': 2000,
  '4': 2000,
  '6': 350,
  '7': 3625,
};
const CATAPULT_DAMAGE_PERCENT = 125;
const PERCENT = 100;
const CATAPULT_DAMAGE: Readonly<Record<string, number>> = Object.fromEntries(
  Object.entries(EXTRACTED_CATAPULT_DAMAGE).map(([column, value]) => [
    column,
    Math.floor((value * CATAPULT_DAMAGE_PERCENT) / PERCENT),
  ]),
);
/** The `logicdefines.inc` `WEAPON_MAIN_TYPE_*` classes the viking rows carry. */
const UNARMED_MAIN_TYPE = 1;
const SPEAR_MAIN_TYPE = 2;
const SWORD_MAIN_TYPE = 3;
const RANGED_MAIN_TYPE = 6;
/** The real short/long-bow projectile speed. */
const BOW_SPEED = 8;
/** The `atomicanimations.ini` event code marking the frame a blow lands or an arrow looses. */
export const ATTACK_EVENT_TYPE = 25;
// Extracted from each `viking_soldier_attack_*` record's length and `event <frame> 25`. A swing
// duration must equal the decoded gfx frame-list length or the drawn swing truncates mid-animation.
export const FIST_SWING_LENGTH = 12; // viking_soldier_attack_unarmed
export const FIST_HIT_FRAME = 6;
export const SWORD_SWING_LENGTH = 12; // viking_soldier_attack_sword_short
export const SWORD_HIT_FRAME = 9;
export const SPEAR_SWING_LENGTH = 27; // viking_soldier_attack_spear_iron
export const SPEAR_HIT_FRAME = 17;
export const BROADSWORD_SWING_LENGTH = 29; // viking_soldier_attack_sword_long
export const BROADSWORD_HIT_FRAME = 16;
export const SHORT_BOW_DRAW_LENGTH = 12; // viking_soldier_attack_bow_short
export const SHORT_BOW_RELEASE_FRAME = 10;
export const LONG_BOW_DRAW_LENGTH = 28; // viking_soldier_attack_bow_long
export const LONG_BOW_RELEASE_FRAME = 22;
/** The soldier classes the sandbox binds an attack clip for: bare hands, the iron spear, the short and the
 *  long sword, the short and the long bow. The wooden spear is left out: a swing here lands one blow, while
 *  the pack's Byzantine wooden spear clip lands five over 59 ticks (`byzantine_soldier_attack_spear_wooden`),
 *  so a sandbox wooden spearman swings the fist clip at the wooden spear's damage. */
export const SWING_CLASSES = ['fist', 'spear', 'sword', 'broadsword', 'bow', 'bow_long'] as const;
export type SwingClass = (typeof SWING_CLASSES)[number];
/** One soldier attack clip: its length and the frame its blow lands or its arrow leaves on. */
export interface SoldierSwing {
  readonly length: number;
  readonly hit: number;
}
/** The other civilizations' soldier attack clips, extracted as the vikings' are from each
 *  `<nation>_soldier_attack_*` record (`unarmed`, `spear_iron`, `sword_short`, `sword_long`, `bow_short`,
 *  `bow_long`): every length is the vikings', the hit frames are each nation's own. */
export const NATION_SOLDIER_SWINGS: Readonly<Record<string, Readonly<Record<SwingClass, SoldierSwing>>>> = {
  frank: {
    fist: { length: FIST_SWING_LENGTH, hit: 6 },
    spear: { length: SPEAR_SWING_LENGTH, hit: 12 },
    sword: { length: SWORD_SWING_LENGTH, hit: 9 },
    broadsword: { length: BROADSWORD_SWING_LENGTH, hit: 16 },
    bow: { length: SHORT_BOW_DRAW_LENGTH, hit: 6 },
    bow_long: { length: LONG_BOW_DRAW_LENGTH, hit: 22 },
  },
  byzantine: {
    fist: { length: FIST_SWING_LENGTH, hit: 6 },
    spear: { length: SPEAR_SWING_LENGTH, hit: 12 },
    sword: { length: SWORD_SWING_LENGTH, hit: 8 },
    broadsword: { length: BROADSWORD_SWING_LENGTH, hit: 15 },
    bow: { length: SHORT_BOW_DRAW_LENGTH, hit: 6 },
    bow_long: { length: LONG_BOW_DRAW_LENGTH, hit: 22 },
  },
  saracen: {
    fist: { length: FIST_SWING_LENGTH, hit: 6 },
    spear: { length: SPEAR_SWING_LENGTH, hit: 17 },
    sword: { length: SWORD_SWING_LENGTH, hit: 8 },
    broadsword: { length: BROADSWORD_SWING_LENGTH, hit: 15 },
    bow: { length: SHORT_BOW_DRAW_LENGTH, hit: 9 },
    bow_long: { length: LONG_BOW_DRAW_LENGTH, hit: 22 },
  },
  egypt: {
    fist: { length: FIST_SWING_LENGTH, hit: 6 },
    spear: { length: SPEAR_SWING_LENGTH, hit: 12 },
    sword: { length: SWORD_SWING_LENGTH, hit: 8 },
    broadsword: { length: BROADSWORD_SWING_LENGTH, hit: 23 },
    bow: { length: SHORT_BOW_DRAW_LENGTH, hit: 6 },
    bow_long: { length: LONG_BOW_DRAW_LENGTH, hit: 22 },
  },
};
/** The sandbox's name of a soldier attack clip of `nation`'s `swing` class, as the vikings' are named. */
export const soldierSwingClip = (nation: string, swing: SwingClass): string => `${nation}_${swing}_attack`;
export const CATAPULT_SHOT_LENGTH = 96; // viking_catapult_attack, as the data pack lengthens it
export const CATAPULT_SHOT_FRAME = 1;
// Bare-target damage per weapon, extracted from `weapons.ini` `damagevalue 0`, so sandbox combat
// resolves on the same scale as real content.
const FIST_DAMAGE = 400; // fist
const WOODEN_SPEAR_DAMAGE = 2400; // wooden_spear
const SWORD_DAMAGE = 1600; // short_sword
const SPEAR_DAMAGE = 3800; // iron_spear
const BROADSWORD_DAMAGE = 3800; // long_sword
const BOW_DAMAGE = 500; // short_bow
const LONG_BOW_DAMAGE = 700; // long_bow
// The hunter bow, extracted from the mod `weapons.ini` type 19: band and the damage columns by target
// material (bare, wool, leather, chain, plate, wood, house).
const HUNTER_BOW_MIN_RANGE = 3;
const HUNTER_BOW_MAX_RANGE = 17;
const HUNTER_BOW_DAMAGE: Readonly<Record<string, number>> = {
  '0': 700,
  '1': 350,
  '2': 525,
  '3': 175,
  '4': 175,
  '6': 100,
  '7': 100,
};
// The house bow, extracted from the mod `weapons.ini` type 20: band, speed and the damage columns by
// target material (bare, wool, leather, chain, plate, wood, house).
const HOUSE_BOW_MIN_RANGE = 0;
const HOUSE_BOW_MAX_RANGE = 29;
const HOUSE_BOW_SPEED = 7;
const HOUSE_BOW_DAMAGE: Readonly<Record<string, number>> = {
  '0': 375,
  '1': 240,
  '2': 300,
  '3': 150,
  '4': 150,
  '6': 9,
  '7': 50,
};
// The weapon's HOUSE column (`weapons.ini` `damagevalue 7`). A named sandbox approximation, not
// extracted: sized so a warband razes a home, watchtower or HQ in a watchable siege.
const FIST_VS_BUILDING = 120;
const SWORD_VS_BUILDING = 1000;
const SPEAR_VS_BUILDING = 1400;
/** The wooden spear shares the iron spear's: the approximation does not tell the spears apart. */
const WOODEN_SPEAR_VS_BUILDING = SPEAR_VS_BUILDING;
const BROADSWORD_VS_BUILDING = 2000;
const SHORT_BOW_VS_BUILDING = 140;
const LONG_BOW_VS_BUILDING = 200;

// Extracted per-material columns (`damagevalue <material> <value>`, materials 1..4 are wool, leather,
// chain, plate; 6 is the vehicle column). The iron spear vs long sword chain/plate flip is the source's own
// data, not a typo. The bows' vehicle column is the data pack's: 80% of the extracted 40 and 125.
const FIST_VS_MATERIALS = { '1': 80, '2': 300, '3': 40, '4': 40, '6': 15 };
const WOODEN_SPEAR_VS_MATERIALS = { '1': 1200, '2': 1530, '3': 360, '4': 360, '6': 125 };
const SPEAR_VS_MATERIALS = { '1': 1900, '2': 2850, '3': 950, '4': 2090, '6': 125 };
const SWORD_VS_MATERIALS = { '1': 800, '2': 1200, '3': 400, '4': 400, '6': 40 };
const BROADSWORD_VS_MATERIALS = { '1': 1900, '2': 2850, '3': 2090, '4': 950, '6': 125 };
const SHORT_BOW_VS_MATERIALS = { '1': 128, '2': 400, '3': 100, '4': 100, '6': 32 };
const LONG_BOW_VS_MATERIALS = { '1': 448, '2': 560, '3': 360, '4': 360, '6': 100 };

export const EQUIP_CLASS_BY_TYPE: ReadonlyMap<number, EquipClass> = new Map(
  EQUIP_GOODS.map(({ typeId, id: _id, ...equip }) => [typeId, equip]),
);

/** The same axis keyed by slug, because typeIds differ across id spaces (`shoes` is 130 here, 30 in
 *  real content). */
export const EQUIP_CLASS_BY_SLUG: ReadonlyMap<string, EquipClass> = new Map(
  EQUIP_GOODS.map(({ typeId: _typeId, id, ...equip }) => [id, equip]),
);

/** The four base tiers extracted from `armortypes.ini`, rebased onto the sandbox armor good ids. */
export function sandboxArmor(): ArmorType[] {
  return [
    {
      typeId: 1,
      id: 'armor_wool',
      mainType: 1,
      goodType: GOOD_ARMOR_WOOL,
      materialType: 1,
      weight: 1,
      blockingValue: 5,
    },
    {
      typeId: 2,
      id: 'armor_leather',
      mainType: 1,
      goodType: GOOD_ARMOR_LEATHER,
      materialType: 2,
      weight: 0,
      blockingValue: 5,
    },
    {
      typeId: 3,
      id: 'armor_chain',
      mainType: 2,
      goodType: GOOD_ARMOR_CHAIN,
      materialType: 3,
      weight: 3,
      blockingValue: 5,
    },
    {
      typeId: 4,
      id: 'armor_plate',
      mainType: 2,
      goodType: GOOD_ARMOR_PLATE,
      materialType: 4,
      weight: 3,
      blockingValue: 5,
    },
  ];
}

/**
 * Bare hands and the six classes' weapons of a soldier of `tribeType`. Every civilization fights with the
 * same rows: the extracted frank, byzantine, saracen and egypt rows of these weapons carry the viking
 * values, but for the byzantine wooden spear and the saracen short bow, which the data pack brings back
 * to the viking ones. Ids are the extracted `weapons.ini` names; `fist` is also how the sim finds a
 * tribe's bare hands.
 */
function soldierWeapons(tribeType: number) {
  return [
    {
      typeId: WEAPON_FISTS,
      id: 'fist',
      tribeType,
      jobType: JOB_SOLDIER_UNARMED,
      mainType: UNARMED_MAIN_TYPE,
      minRange: 1,
      maxRange: 1,
      damage: { '0': FIST_DAMAGE, ...FIST_VS_MATERIALS, '7': FIST_VS_BUILDING },
    },
    // An armed class carries the extracted `goodtype`: a soldier holding the good is played as the class.
    {
      typeId: WEAPON_WOODEN_SPEAR,
      id: 'wooden_spear',
      tribeType,
      jobType: JOB_SOLDIER_SPEAR_WOODEN,
      mainType: SPEAR_MAIN_TYPE,
      goodType: GOOD_SPEAR_WOODEN,
      minRange: 1,
      maxRange: 2, // the original's long-melee band
      damage: { '0': WOODEN_SPEAR_DAMAGE, ...WOODEN_SPEAR_VS_MATERIALS, '7': WOODEN_SPEAR_VS_BUILDING },
    },
    {
      typeId: WEAPON_SPEAR,
      id: 'iron_spear',
      tribeType,
      jobType: JOB_SOLDIER_SPEAR,
      mainType: SPEAR_MAIN_TYPE,
      goodType: GOOD_SPEAR_IRON,
      minRange: 1,
      maxRange: 2, // the original's long-melee band
      damage: { '0': SPEAR_DAMAGE, ...SPEAR_VS_MATERIALS, '7': SPEAR_VS_BUILDING },
    },
    {
      typeId: WEAPON_SWORD,
      id: 'short_sword',
      tribeType,
      jobType: JOB_SOLDIER_SWORD,
      mainType: SWORD_MAIN_TYPE,
      goodType: GOOD_SWORD_SHORT,
      minRange: 1,
      maxRange: 1,
      damage: { '0': SWORD_DAMAGE, ...SWORD_VS_MATERIALS, '7': SWORD_VS_BUILDING },
    },
    {
      typeId: WEAPON_BROADSWORD,
      id: 'long_sword',
      tribeType,
      jobType: JOB_SOLDIER_BROADSWORD,
      mainType: SWORD_MAIN_TYPE,
      goodType: GOOD_SWORD_LONG,
      minRange: 1,
      maxRange: 2, // the original's long-melee band
      damage: { '0': BROADSWORD_DAMAGE, ...BROADSWORD_VS_MATERIALS, '7': BROADSWORD_VS_BUILDING },
    },
    {
      typeId: WEAPON_SHORT_BOW,
      id: 'short_bow',
      tribeType,
      jobType: JOB_ARCHER,
      mainType: RANGED_MAIN_TYPE,
      goodType: GOOD_BOW_SHORT,
      munitionType: ARROW_MUNITION,
      speed: BOW_SPEED,
      minRange: 3,
      maxRange: 15,
      damage: { '0': BOW_DAMAGE, ...SHORT_BOW_VS_MATERIALS, '7': SHORT_BOW_VS_BUILDING },
    },
    {
      typeId: WEAPON_LONG_BOW,
      id: 'long_bow',
      tribeType,
      jobType: JOB_ARCHER_LONG,
      mainType: RANGED_MAIN_TYPE,
      goodType: GOOD_BOW_LONG,
      munitionType: ARROW_MUNITION,
      speed: BOW_SPEED,
      minRange: 4,
      maxRange: 23,
      damage: { '0': LONG_BOW_DAMAGE, ...LONG_BOW_VS_MATERIALS, '7': LONG_BOW_VS_BUILDING },
    },
  ];
}

export function sandboxWeapons() {
  return [
    ...CIVILIZATIONS.flatMap(soldierWeapons),
    // No `goodType`, as the extracted row ships: the hunter's bow is the trade's own implement,
    // outside the equipment economy.
    {
      typeId: WEAPON_HUNTER_BOW,
      id: 'hunter_bow',
      tribeType: PRIMARY_TRIBE,
      jobType: JOB_HUNTER,
      mainType: RANGED_MAIN_TYPE,
      munitionType: ARROW_MUNITION,
      speed: BOW_SPEED,
      minRange: HUNTER_BOW_MIN_RANGE,
      maxRange: HUNTER_BOW_MAX_RANGE,
      damage: { ...HUNTER_BOW_DAMAGE },
    },
    // The bow a civilian shoots from a defence-mode building. It binds by typeId rather than job, so a
    // sheltering farmer keeps its trade, and carries no `goodType`: the bow belongs to the building.
    {
      typeId: WEAPON_HOUSE_BOW,
      id: 'house_bow',
      tribeType: PRIMARY_TRIBE,
      mainType: RANGED_MAIN_TYPE,
      munitionType: ARROW_MUNITION,
      speed: HOUSE_BOW_SPEED,
      minRange: HOUSE_BOW_MIN_RANGE,
      maxRange: HOUSE_BOW_MAX_RANGE,
      damage: { ...HOUSE_BOW_DAMAGE },
    },
    // The catapult's stone, bound to the vehicle's own job and read verbatim from the extracted row
    // (`weapons.ini` type 21): the far band, the slow flight, the rock munition and the whole column
    // table, structures included. `damageType` marks the siege weapon.
    {
      typeId: WEAPON_CATAPULT,
      id: 'catapult',
      tribeType: PRIMARY_TRIBE,
      jobType: JOB_VEHICLE_CATAPULT,
      mainType: CATAPULT_MAIN_TYPE,
      munitionType: ROCK_MUNITION,
      speed: CATAPULT_SPEED,
      damageType: SIEGE_DAMAGE_TYPE,
      minRange: CATAPULT_MIN_RANGE,
      maxRange: CATAPULT_MAX_RANGE,
      damage: { ...CATAPULT_DAMAGE },
    },
    ...CREATURE_WEAPONS.map((weapon) => ({
      typeId: NATURAL_WEAPON_TYPE,
      id: weapon.id,
      tribeType: weapon.tribeType,
      ...('jobType' in weapon ? { jobType: weapon.jobType } : {}),
      mainType: UNARMED_MAIN_TYPE,
      minRange: 1,
      maxRange: 1,
      damage: { ...weapon.damage },
    })),
  ];
}
