import type { DeepReadonly, World } from '../ecs/world.js';
import { defineWorldSingleton } from '../ecs/world-singleton.js';
import { CHILD_FOOD_UNITS } from './family.js';
import { isValidPlayer } from './players/ownership.js';

/** The percent a scaling rule plays the standard game at. */
export const STANDARD_RULE_PCT = 100;
/** The factor a cost or slowdown rule plays the standard game at. */
export const STANDARD_RULE_FACTOR = 1;
/** The lowest percent any scaling rule takes. */
export const MIN_RULE_PCT = 10;
export const MAX_DAMAGE_PCT = 300;
export const MAX_HITPOINTS_PCT = 500;
export const MAX_NEEDS_RATE_PCT = 300;
export const MAX_BUILDING_COST_FACTOR = 10;
export const MAX_WORK_SLOWDOWN_FACTOR = 5;
export const MAX_LEARNING_SLOWDOWN_FACTOR = 10;
export const MAX_PRODUCTION_COST_FACTOR = 3;
export const MIN_CHILD_FOOD_UNITS = 1;
export const MAX_CHILD_FOOD_UNITS = 5;
/** The shortest childhood the growing-up rule takes, in percent of the standard. */
export const MIN_CHILD_GROWTH_PCT = 50;
export const MAX_CHILD_GROWTH_PCT = 300;
export const MIN_POPULATION_LIMIT = 1;
export const MAX_POPULATION_LIMIT = 9999;
/** The stored population limit that limits nothing. */
export const NO_POPULATION_LIMIT = 0;

/** The host's custom match rules as the world holds them: whole percents and whole factors. */
export interface CustomRuleValues {
  /** The damage the units of the {@link aiSeats} deal, in percent of the standard. */
  aiDamagePct: number;
  /** The damage every other seat's units deal, in percent of the standard. */
  playerDamagePct: number;
  /** What a building's construction materials are multiplied by. */
  buildingCostFactor: number;
  /** Every building's hitpoints, in percent of the standard. */
  buildingHitpointsPct: number;
  /** The hitpoints of the {@link aiSeats}' units, in percent of the standard. */
  aiHitpointsPct: number;
  /** The hitpoints of every other seat's units, in percent of the standard. */
  playerHitpointsPct: number;
  /** How fast the settlers' needs drop, in percent of the standard. */
  needsRatePct: number;
  /** What the time of a work step is multiplied by. */
  workSlowdownFactor: number;
  /** The most people a seat may hold; {@link NO_POPULATION_LIMIT} for no limit. */
  populationLimit: number;
  /** What the experience a profession needs is multiplied by. */
  learningSlowdownFactor: number;
  /** What every input of a workshop recipe is multiplied by. */
  productionCostFactor: number;
  /** The food units a couple spends on a child. */
  childFoodUnits: number;
  /** How long a settler's childhood lasts, in percent of the standard. */
  childGrowthPct: number;
  /** Whether fallen people of the {@link aiSeats} drop their carried goods and gear. */
  aiLoot: boolean;
  /** Whether fallen people of every other seat drop their carried goods and gear. */
  playerLoot: boolean;
  /** The slot bits of the machine seats, whose units the AI rules cover. Set at setup, so it already holds
   *  when the map's own units are placed, then kept to the seats' control (`setAiRulesCover`). */
  aiSeats: number;
}

export type CustomRuleBoolean = 'aiLoot' | 'playerLoot';

export type CustomRuleNumber = Exclude<keyof CustomRuleValues, 'aiSeats' | CustomRuleBoolean>;

export type CustomRuleField = CustomRuleNumber | CustomRuleBoolean;

export const CUSTOM_RULE_BOOLEANS: readonly CustomRuleBoolean[] = ['aiLoot', 'playerLoot'];

/** A `setCustomRules` change: each field it names replaces that rule, the rest stay. */
export type CustomRulesPatch = {
  readonly [K in CustomRuleNumber]?: number;
} & {
  readonly [K in CustomRuleBoolean]?: boolean;
} & {
  /** The machine seats, replacing the earlier set; an invalid slot is dropped. */
  readonly aiSeats?: readonly number[];
};

interface RuleBounds {
  readonly least: number;
  readonly most: number;
}

/** What each rule accepts; a value outside, or not whole, is a bad input the setter skips. The
 *  population limit also takes {@link NO_POPULATION_LIMIT}. */
export const CUSTOM_RULE_BOUNDS: Readonly<Record<CustomRuleNumber, RuleBounds>> = {
  aiDamagePct: { least: MIN_RULE_PCT, most: MAX_DAMAGE_PCT },
  playerDamagePct: { least: MIN_RULE_PCT, most: MAX_DAMAGE_PCT },
  buildingCostFactor: { least: STANDARD_RULE_FACTOR, most: MAX_BUILDING_COST_FACTOR },
  buildingHitpointsPct: { least: MIN_RULE_PCT, most: MAX_HITPOINTS_PCT },
  aiHitpointsPct: { least: MIN_RULE_PCT, most: MAX_HITPOINTS_PCT },
  playerHitpointsPct: { least: MIN_RULE_PCT, most: MAX_HITPOINTS_PCT },
  needsRatePct: { least: MIN_RULE_PCT, most: MAX_NEEDS_RATE_PCT },
  workSlowdownFactor: { least: STANDARD_RULE_FACTOR, most: MAX_WORK_SLOWDOWN_FACTOR },
  populationLimit: { least: MIN_POPULATION_LIMIT, most: MAX_POPULATION_LIMIT },
  learningSlowdownFactor: { least: STANDARD_RULE_FACTOR, most: MAX_LEARNING_SLOWDOWN_FACTOR },
  productionCostFactor: { least: STANDARD_RULE_FACTOR, most: MAX_PRODUCTION_COST_FACTOR },
  childFoodUnits: { least: MIN_CHILD_FOOD_UNITS, most: MAX_CHILD_FOOD_UNITS },
  childGrowthPct: { least: MIN_CHILD_GROWTH_PCT, most: MAX_CHILD_GROWTH_PCT },
};

export const CUSTOM_RULE_NUMBERS = Object.keys(CUSTOM_RULE_BOUNDS) as readonly CustomRuleNumber[];

/** Whether `value` is a setting `rule` accepts. */
export function isCustomRuleValue(rule: CustomRuleNumber, value: number): boolean {
  if (!Number.isInteger(value)) return false;
  if (rule === 'populationLimit' && value === NO_POPULATION_LIMIT) return true;
  const { least, most } = CUSTOM_RULE_BOUNDS[rule];
  return value >= least && value <= most;
}

/** Every rule as the standard game plays it, which a world that never set one reads. */
export function standardCustomRules(): CustomRuleValues {
  return {
    aiDamagePct: STANDARD_RULE_PCT,
    playerDamagePct: STANDARD_RULE_PCT,
    buildingCostFactor: STANDARD_RULE_FACTOR,
    buildingHitpointsPct: STANDARD_RULE_PCT,
    aiHitpointsPct: STANDARD_RULE_PCT,
    playerHitpointsPct: STANDARD_RULE_PCT,
    needsRatePct: STANDARD_RULE_PCT,
    workSlowdownFactor: STANDARD_RULE_FACTOR,
    populationLimit: NO_POPULATION_LIMIT,
    learningSlowdownFactor: STANDARD_RULE_FACTOR,
    productionCostFactor: STANDARD_RULE_FACTOR,
    childFoodUnits: CHILD_FOOD_UNITS,
    childGrowthPct: STANDARD_RULE_PCT,
    aiLoot: true,
    playerLoot: true,
    aiSeats: 0,
  };
}

const customRules = defineWorldSingleton<CustomRuleValues>('CustomRules', 'players', standardCustomRules);

/** The match rules a host may change from the standard game in a room or a single game. A world that
 *  never sets one has no carrier and plays every rule standard. */
export const CustomRules = customRules.component;

export function customRulesOf(world: World): DeepReadonly<CustomRuleValues> {
  return customRules.read(world);
}

/** Apply each valid field of `patch`; a bad field is skipped alone. A patch with no valid field writes
 *  nothing. */
export function setCustomRules(world: World, patch: CustomRulesPatch): void {
  const validNumbers = CUSTOM_RULE_NUMBERS.filter((rule) => {
    const value = patch[rule];
    return value !== undefined && isCustomRuleValue(rule, value);
  });
  const validBooleans = CUSTOM_RULE_BOOLEANS.filter((rule) => typeof patch[rule] === 'boolean');
  const seats = patch.aiSeats;
  if (validNumbers.length === 0 && validBooleans.length === 0 && seats === undefined) return;
  customRules.write(world, (rules) => {
    for (const rule of validNumbers) rules[rule] = patch[rule] ?? rules[rule];
    for (const rule of validBooleans) rules[rule] = patch[rule] ?? rules[rule];
    if (seats !== undefined) {
      let bits = 0;
      for (const seat of seats) if (isValidPlayer(seat)) bits |= 1 << seat;
      rules.aiSeats = bits;
    }
  });
}

/** Whether the AI rules cover `player`'s units: a seat the session started as a machine player. */
export function aiRulesCover(world: World, player: number): boolean {
  return isValidPlayer(player) && (customRules.read(world).aiSeats & (1 << player)) !== 0;
}

/** Cover `player`'s units by the AI rules or release them, as the seat passes to the computer or to a
 *  person; true when that changed the set. A world without custom rules keeps no set and writes nothing. */
export function setAiRulesCover(world: World, player: number, covered: boolean): boolean {
  if (!isValidPlayer(player) || world.lowestEntityWith(CustomRules) === null) return false;
  if (aiRulesCover(world, player) === covered) return false;
  const bit = 1 << player;
  customRules.write(world, (rules) => {
    rules.aiSeats = covered ? rules.aiSeats | bit : rules.aiSeats & ~bit;
  });
  return true;
}

/** The percent of the standard damage a unit of `owner` deals; standard for an ownerless one. */
export function unitDamagePct(world: World, owner: number | undefined): number {
  if (owner === undefined || !isValidPlayer(owner)) return STANDARD_RULE_PCT;
  const rules = customRules.read(world);
  return aiRulesCover(world, owner) ? rules.aiDamagePct : rules.playerDamagePct;
}

/** The percent of the standard hitpoints a unit of `owner` has; standard for an ownerless one. */
export function unitHitpointsPct(world: World, owner: number | undefined): number {
  if (owner === undefined || !isValidPlayer(owner)) return STANDARD_RULE_PCT;
  const rules = customRules.read(world);
  return aiRulesCover(world, owner) ? rules.aiHitpointsPct : rules.playerHitpointsPct;
}

export function buildingHitpointsPct(world: World): number {
  return customRules.read(world).buildingHitpointsPct;
}

export function buildingCostFactor(world: World): number {
  return customRules.read(world).buildingCostFactor;
}

export function needsRatePct(world: World): number {
  return customRules.read(world).needsRatePct;
}

export function workSlowdownFactor(world: World): number {
  return customRules.read(world).workSlowdownFactor;
}

/** The most people a seat may hold; null for no limit. */
export function populationLimit(world: World): number | null {
  const limit = customRules.read(world).populationLimit;
  return limit === NO_POPULATION_LIMIT ? null : limit;
}

export function learningSlowdownFactor(world: World): number {
  return customRules.read(world).learningSlowdownFactor;
}

export function productionCostFactor(world: World): number {
  return customRules.read(world).productionCostFactor;
}

/** The food units a couple spends on a child, {@link CHILD_FOOD_UNITS} in the standard game. */
export function childFoodUnits(world: World): number {
  return customRules.read(world).childFoodUnits;
}

export function childGrowthPct(world: World): number {
  return customRules.read(world).childGrowthPct;
}

/** Whether a fallen person of `owner` drops carried goods and gear under the match's custom rules;
 *  true for an ownerless one. */
export function unitDropsLoot(world: World, owner: number | undefined): boolean {
  if (owner === undefined || !isValidPlayer(owner)) return true;
  const rules = customRules.read(world);
  return aiRulesCover(world, owner) ? rules.aiLoot : rules.playerLoot;
}
