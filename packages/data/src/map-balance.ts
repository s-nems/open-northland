import { z } from 'zod';

/** The most weapon rows one map's balance may override. */
export const MAX_BALANCE_WEAPONS = 256;
/** The most building rows one map's balance may override. */
export const MAX_BALANCE_BUILDINGS = 128;
/** The most weapon damage columns one override may name (armour classes 0 to 9). */
export const MAX_BALANCE_DAMAGE_COLUMNS = 10;
/** The most materials one building's construction override may name. */
export const MAX_BALANCE_CONSTRUCTION = 32;
/** The highest hit points or damage value a balance override may set. */
export const MAX_BALANCE_VALUE = 1_000_000;

/** One weapon damage column: the armour material class it lands on and the whole hit points it deals. */
export const BalanceDamage = z.strictObject({
  armor: z
    .number()
    .int()
    .min(0)
    .max(MAX_BALANCE_DAMAGE_COLUMNS - 1),
  value: z.number().int().nonnegative().max(MAX_BALANCE_VALUE),
});
export type BalanceDamage = z.infer<typeof BalanceDamage>;

/** One weapon row of one people whose damage columns the map replaces. Columns left out keep the
 *  content's value. */
export const BalanceWeapon = z.strictObject({
  tribe: z.string().min(1).max(64),
  weapon: z.string().min(1).max(64),
  damage: z.array(BalanceDamage).max(MAX_BALANCE_DAMAGE_COLUMNS).optional(),
});
export type BalanceWeapon = z.infer<typeof BalanceWeapon>;

/** One material of a building's construction bill. */
export const BalanceGoodQuantity = z.strictObject({
  good: z.string().min(1).max(64),
  amount: z.number().int().positive().max(MAX_BALANCE_VALUE),
});
export type BalanceGoodQuantity = z.infer<typeof BalanceGoodQuantity>;

/** One building type whose hit points or construction bill the map replaces. Hit points apply to every
 *  look of the building type. An empty construction bill makes the building free to build. */
export const BalanceBuilding = z.strictObject({
  house: z.string().min(1).max(64),
  hitpoints: z.number().int().positive().max(MAX_BALANCE_VALUE).optional(),
  construction: z.array(BalanceGoodQuantity).max(MAX_BALANCE_CONSTRUCTION).optional(),
});
export type BalanceBuilding = z.infer<typeof BalanceBuilding>;

/**
 * A map's own balancing: absolute values that replace the standard content for this map alone. A field
 * left out keeps the standard value. Names are content slugs: a people, a weapon of that people, a
 * building type and its goods. The map format refuses a list that names the same row twice.
 */
export const MapBalance = z.strictObject({
  /** Hit points every person of the map starts with, every people included. */
  personHitpoints: z.number().int().positive().max(MAX_BALANCE_VALUE).optional(),
  weapons: z.array(BalanceWeapon).max(MAX_BALANCE_WEAPONS).optional(),
  buildings: z.array(BalanceBuilding).max(MAX_BALANCE_BUILDINGS).optional(),
});
export type MapBalance = z.infer<typeof MapBalance>;
