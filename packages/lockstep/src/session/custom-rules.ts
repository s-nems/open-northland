import { components } from '@open-northland/sim';

const {
  CHILD_FOOD_UNITS,
  MAX_BUILDING_COST_FACTOR,
  MAX_CHILD_FOOD_UNITS,
  MAX_CHILD_GROWTH_PCT,
  MAX_DAMAGE_PCT,
  MAX_HITPOINTS_PCT,
  MAX_LEARNING_SLOWDOWN_FACTOR,
  MAX_NEEDS_RATE_PCT,
  MAX_POPULATION_LIMIT,
  MAX_PRODUCTION_COST_FACTOR,
  MAX_WORK_SLOWDOWN_FACTOR,
  MIN_CHILD_FOOD_UNITS,
  MIN_CHILD_GROWTH_PCT,
  MIN_POPULATION_LIMIT,
  MIN_RULE_PCT,
  STANDARD_RULE_PCT,
} = components;

/** The step between two percents a session may choose for a scaling rule. */
export const RULE_PERCENT_STEP = 10;

/** The percents from {@link MIN_RULE_PCT} to `most` in {@link RULE_PERCENT_STEP}s, the standard left
 *  out: a session names it as null. */
function percentChoices(most: number): readonly number[] {
  const choices: number[] = [];
  for (let pct = MIN_RULE_PCT; pct <= most; pct += RULE_PERCENT_STEP) {
    if (pct !== STANDARD_RULE_PCT) choices.push(pct);
  }
  return choices;
}

/** The ranges a session's percent rules take, which the lobby's sliders span. */
export const PERCENT_RULE_RANGES = {
  damage: { least: MIN_RULE_PCT, most: MAX_DAMAGE_PCT },
  hitpoints: { least: MIN_RULE_PCT, most: MAX_HITPOINTS_PCT },
  needsRate: { least: MIN_RULE_PCT, most: MAX_NEEDS_RATE_PCT },
} as const;

export const DAMAGE_PERCENTS = percentChoices(PERCENT_RULE_RANGES.damage.most);
export const HITPOINT_PERCENTS = percentChoices(PERCENT_RULE_RANGES.hitpoints.most);
export const NEEDS_RATE_PERCENTS = percentChoices(PERCENT_RULE_RANGES.needsRate.most);

export const BUILDING_COST_FACTORS = [2, 3, 5, MAX_BUILDING_COST_FACTOR] as const;
export type BuildingCostFactor = (typeof BUILDING_COST_FACTORS)[number];

export const WORK_SLOWDOWN_FACTORS = [2, 3, MAX_WORK_SLOWDOWN_FACTOR] as const;
export type WorkSlowdownFactor = (typeof WORK_SLOWDOWN_FACTORS)[number];

export const LEARNING_SLOWDOWN_FACTORS = [2, 3, 5, MAX_LEARNING_SLOWDOWN_FACTOR] as const;
export type LearningSlowdownFactor = (typeof LEARNING_SLOWDOWN_FACTORS)[number];

export const PRODUCTION_COST_FACTORS = [2, MAX_PRODUCTION_COST_FACTOR] as const;
export type ProductionCostFactor = (typeof PRODUCTION_COST_FACTORS)[number];

/** The food a child costs in the standard game, which a session names as null. */
export const STANDARD_CHILD_FOOD_UNITS = CHILD_FOOD_UNITS;

/** The food units a child may cost: every whole number in the sim's range but the standard. */
export const CHILD_FOOD_CHOICES: readonly number[] = Array.from(
  { length: MAX_CHILD_FOOD_UNITS - MIN_CHILD_FOOD_UNITS + 1 },
  (_, i) => MIN_CHILD_FOOD_UNITS + i,
).filter((units) => units !== STANDARD_CHILD_FOOD_UNITS);

/** How long a childhood may last, in percent of the standard. */
export const CHILD_GROWTH_PERCENTS = [MIN_CHILD_GROWTH_PCT, 75, 200, MAX_CHILD_GROWTH_PCT] as const;
export type ChildGrowthPercent = (typeof CHILD_GROWTH_PERCENTS)[number];

/** The population limits a session may choose: any whole number in this range. */
export const POPULATION_LIMIT_RANGE = { least: MIN_POPULATION_LIMIT, most: MAX_POPULATION_LIMIT } as const;

/**
 * The host's custom rules a room or a single game may set; null plays the standard game. The sim holds
 * them in `CustomRules`, which defines what each one covers, and the world sets them before the map
 * places its units.
 */
export interface CustomSessionRules {
  /** The damage of the machine seats' units, a percent of {@link DAMAGE_PERCENTS}. */
  readonly aiDamage: number | null;
  /** The damage of every other seat's units, a percent of {@link DAMAGE_PERCENTS}. */
  readonly playerDamage: number | null;
  readonly buildingCost: BuildingCostFactor | null;
  /** A percent of {@link HITPOINT_PERCENTS}. */
  readonly buildingHitpoints: number | null;
  /** The hitpoints of the machine seats' units, a percent of {@link HITPOINT_PERCENTS}. */
  readonly aiHitpoints: number | null;
  /** The hitpoints of every other seat's units, a percent of {@link HITPOINT_PERCENTS}. */
  readonly playerHitpoints: number | null;
  /** How fast needs drop, a percent of {@link NEEDS_RATE_PERCENTS}. */
  readonly needsRate: number | null;
  readonly workSlowdown: WorkSlowdownFactor | null;
  /** The most people a seat may hold, within {@link POPULATION_LIMIT_RANGE}; null limits nothing. */
  readonly populationLimit: number | null;
  readonly learningSlowdown: LearningSlowdownFactor | null;
  readonly productionCost: ProductionCostFactor | null;
  /** The food units a child costs, one of {@link CHILD_FOOD_CHOICES}. */
  readonly childFood: number | null;
  readonly childGrowth: ChildGrowthPercent | null;
  /** Whether fallen people of the machine seats drop carried goods and gear; null drops as standard. */
  readonly aiLoot: false | null;
  /** Whether fallen people of every other seat drop carried goods and gear; null drops as standard. */
  readonly playerLoot: false | null;
}

export type CustomRuleName = keyof CustomSessionRules;

/** The `CustomRules` field each session rule sets. */
export const CUSTOM_RULE_SIM_FIELDS: Readonly<Record<CustomRuleName, components.CustomRuleField>> = {
  aiDamage: 'aiDamagePct',
  playerDamage: 'playerDamagePct',
  buildingCost: 'buildingCostFactor',
  buildingHitpoints: 'buildingHitpointsPct',
  aiHitpoints: 'aiHitpointsPct',
  playerHitpoints: 'playerHitpointsPct',
  needsRate: 'needsRatePct',
  workSlowdown: 'workSlowdownFactor',
  populationLimit: 'populationLimit',
  learningSlowdown: 'learningSlowdownFactor',
  productionCost: 'productionCostFactor',
  childFood: 'childFoodUnits',
  childGrowth: 'childGrowthPct',
  aiLoot: 'aiLoot',
  playerLoot: 'playerLoot',
};

export const CUSTOM_RULE_NAMES = Object.keys(CUSTOM_RULE_SIM_FIELDS) as readonly CustomRuleName[];

/** The choices of every listed rule; the population limit takes its range and the loot flags are switches. */
export const CUSTOM_RULE_CHOICES: Readonly<
  Record<Exclude<CustomRuleName, 'populationLimit' | 'aiLoot' | 'playerLoot'>, readonly number[]>
> = {
  aiDamage: DAMAGE_PERCENTS,
  playerDamage: DAMAGE_PERCENTS,
  buildingCost: BUILDING_COST_FACTORS,
  buildingHitpoints: HITPOINT_PERCENTS,
  aiHitpoints: HITPOINT_PERCENTS,
  playerHitpoints: HITPOINT_PERCENTS,
  needsRate: NEEDS_RATE_PERCENTS,
  workSlowdown: WORK_SLOWDOWN_FACTORS,
  learningSlowdown: LEARNING_SLOWDOWN_FACTORS,
  productionCost: PRODUCTION_COST_FACTORS,
  childFood: CHILD_FOOD_CHOICES,
  childGrowth: CHILD_GROWTH_PERCENTS,
};

/** Whether a session may hold `value` for `rule`; null, the standard game, is always allowed. */
export function offersCustomRule<K extends CustomRuleName>(
  rule: K,
  value: unknown,
): value is CustomSessionRules[K] {
  if (value === null) return true;
  if (rule === 'aiLoot' || rule === 'playerLoot') return value === false;
  if (typeof value !== 'number' || !Number.isInteger(value)) return false;
  if (rule === 'populationLimit')
    return value >= POPULATION_LIMIT_RANGE.least && value <= POPULATION_LIMIT_RANGE.most;
  return CUSTOM_RULE_CHOICES[
    rule as Exclude<CustomRuleName, 'populationLimit' | 'aiLoot' | 'playerLoot'>
  ].includes(value);
}

/** Rules that play the standard game throughout. */
export const STANDARD_CUSTOM_RULES: CustomSessionRules = Object.freeze({
  aiDamage: null,
  playerDamage: null,
  buildingCost: null,
  buildingHitpoints: null,
  aiHitpoints: null,
  playerHitpoints: null,
  needsRate: null,
  workSlowdown: null,
  populationLimit: null,
  learningSlowdown: null,
  productionCost: null,
  childFood: null,
  childGrowth: null,
  aiLoot: null,
  playerLoot: null,
});

/** Every custom rule at what `read` gives for it. */
export function customRulesFrom(
  read: <K extends CustomRuleName>(rule: K) => CustomSessionRules[K],
): CustomSessionRules {
  return {
    aiDamage: read('aiDamage'),
    playerDamage: read('playerDamage'),
    buildingCost: read('buildingCost'),
    buildingHitpoints: read('buildingHitpoints'),
    aiHitpoints: read('aiHitpoints'),
    playerHitpoints: read('playerHitpoints'),
    needsRate: read('needsRate'),
    workSlowdown: read('workSlowdown'),
    populationLimit: read('populationLimit'),
    learningSlowdown: read('learningSlowdown'),
    productionCost: read('productionCost'),
    childFood: read('childFood'),
    childGrowth: read('childGrowth'),
    aiLoot: read('aiLoot'),
    playerLoot: read('playerLoot'),
  };
}

/** Read the custom rules of a session's `rules` record; throws on a value no session may hold. */
export function parseCustomRules(raw: Readonly<Record<string, unknown>>): CustomSessionRules {
  return customRulesFrom((rule) => {
    const value = raw[rule];
    if (!offersCustomRule(rule, value))
      throw new Error(`rules.${rule} must name an offered value or be null`);
    return value;
  });
}

/** The `setCustomRules` change that sets `rules` in a world whose `aiSeats` are machine players; null
 *  while every rule plays the standard game, so a standard world enqueues nothing. */
export function customRulesPatch(
  rules: CustomSessionRules,
  aiSeats: readonly number[],
): components.CustomRulesPatch | null {
  const patch: { -readonly [K in components.CustomRuleNumber]?: number } & {
    -readonly [K in components.CustomRuleBoolean]?: boolean;
  } = {};
  for (const rule of CUSTOM_RULE_NAMES) {
    const value = rules[rule];
    if (value !== null) {
      if (typeof value === 'boolean') patch[rule as components.CustomRuleBoolean] = value;
      else patch[CUSTOM_RULE_SIM_FIELDS[rule] as components.CustomRuleNumber] = value;
    }
  }
  return Object.keys(patch).length === 0 ? null : { ...patch, aiSeats };
}
