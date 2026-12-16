import type { RoomDefaults } from '@open-northland/data';
import { RESOURCE_YIELD_GOODS } from '@open-northland/data';
import {
  type CustomRuleName,
  type CustomSessionRules,
  customRulesPatch,
  DAY_NIGHT_MODES,
  type DayNightMode,
  offersCustomRule,
  PEACE_MINUTES,
  type PeaceMinutes,
  RESOURCE_YIELD_FACTORS,
  type ResourceYieldFactor,
  type SessionRules,
  STORAGE_CAPACITY_FACTORS,
  type StorageCapacityFactor,
  WEATHER_MODES,
  type WeatherMode,
} from '@open-northland/lockstep';
import { diag } from '@open-northland/platform/log';
import { choiceParam } from '@open-northland/platform/url-params';
import type { Command } from '@open-northland/sim';
import { fogModeParam } from '../fog.js';
import type { WorldSetup } from '../world/setup.js';

/** Parse an `on`/`off` rule URL flag; null for absent or unrecognized, which keeps the world's rule. */
export function onOffParam(params: URLSearchParams, name: string): boolean | null {
  const value = choiceParam(params, name, ['on', 'off']);
  return value === null ? null : value === 'on';
}

/** `?weathermode=<map|variable|winter|off>`; null for absent or unrecognized, which plays the default. */
export function weatherModeParam(params: URLSearchParams): WeatherMode | null {
  return choiceParam(params, 'weathermode', WEATHER_MODES);
}

/** `?daynight=<map|on|off>`; null for absent or unrecognized, which plays the default. */
export function dayNightModeParam(params: URLSearchParams): DayNightMode | null {
  return choiceParam(params, 'daynight', DAY_NIGHT_MODES);
}

/** `?peace=<minutes>`, one of `PEACE_MINUTES`; null for absent or unrecognized, which opens no peace. */
export function peaceParam(params: URLSearchParams): PeaceMinutes | null {
  return choiceParam(params, 'peace', PEACE_MINUTES);
}

/** `?storage=<factor>`, one of `STORAGE_CAPACITY_FACTORS`; null for absent or unrecognized, which keeps the
 *  content's storage sizes. */
export function storageCapacityParam(params: URLSearchParams): StorageCapacityFactor | null {
  return choiceParam(params, 'storage', STORAGE_CAPACITY_FACTORS);
}

export type ResourceYieldRule = 'basicYield' | 'oreYield';

/** The launch param that carries each resource richness rule. */
export const RESOURCE_YIELD_PARAMS: Readonly<Record<ResourceYieldRule, string>> = {
  basicYield: 'basicyield',
  oreYield: 'oreyield',
};

/** `?basicyield=` and `?oreyield=`, one of `RESOURCE_YIELD_FACTORS` each; null for absent or unrecognized,
 *  which keeps the authored stock. */
export function resourceYieldParam(
  params: URLSearchParams,
  rule: ResourceYieldRule,
): ResourceYieldFactor | null {
  return choiceParam(params, RESOURCE_YIELD_PARAMS[rule], RESOURCE_YIELD_FACTORS);
}

/** Owner ruling: the campaigns play with doubled iron and gold deposits until the person picks otherwise. */
export const CAMPAIGN_ORE_YIELD: ResourceYieldFactor = 2;

/** Allies share explored ground once they have met on the map, in campaigns as in every other lobby. */
export const CAMPAIGN_ALLIED_VISION = true;

/** A network room starts with allies sharing the map once they have met, whatever the map's kind. */
export const ROOM_ALLIED_VISION = true;

/** The factor of the authored stock, which a session names as null. */
const AUTHORED_YIELD = 1;

/** The room defaults whose unmet wish the log has said, so each map's listing says it once. */
const toldWishes = new WeakSet<RoomDefaults>();

/** The ore richness a lobby starts at for a map with these room defaults, and counts as its standard:
 *  of the room's offers and the authored stock the one nearest the map's wish, the smaller of two as
 *  near. A wish no offer meets is said in the log once, never refused. Null keeps the authored stock. */
export function mapOreYield(defaults: RoomDefaults | undefined): ResourceYieldFactor | null {
  const wish = defaults?.oreYield;
  if (wish === undefined) return null;
  let nearest: ResourceYieldFactor | null = null;
  for (const offer of RESOURCE_YIELD_FACTORS) {
    if (Math.abs(offer - wish) < Math.abs((nearest ?? AUTHORED_YIELD) - wish)) nearest = offer;
  }
  if (defaults !== undefined && (nearest ?? AUTHORED_YIELD) !== wish && !toldWishes.has(defaults)) {
    toldWishes.add(defaults);
    diag.info('lobby', `the map's ore yield ${wish} starts the room at ${nearest ?? AUTHORED_YIELD}`);
  }
  return nearest;
}

/** A new room's `rules` with the ore richness its map starts at, where the launch names none. */
export function withMapOreYield(rules: SessionRules, defaults: RoomDefaults | undefined): SessionRules {
  return { ...rules, oreYield: rules.oreYield ?? mapOreYield(defaults) };
}

/** The factor each map-placed good's stock starts at under `rules`, by content good id; a good left out
 *  keeps its authored stock. */
export function depositYieldOf(
  rules: Pick<SessionRules, 'basicYield' | 'oreYield'>,
): Readonly<Record<string, number>> {
  const groups = [
    [RESOURCE_YIELD_GOODS.basic, rules.basicYield],
    [RESOURCE_YIELD_GOODS.ore, rules.oreYield],
  ] as const;
  return Object.fromEntries(
    groups.flatMap(([goods, factor]) => (factor === null ? [] : goods.map((good) => [good, factor]))),
  );
}

/** The launch param that carries each custom rule, a whole percent or factor, or the population limit. */
export const CUSTOM_RULE_PARAMS: Readonly<Record<CustomRuleName, string>> = {
  aiDamage: 'aidamage',
  playerDamage: 'playerdamage',
  buildingCost: 'buildcost',
  buildingHitpoints: 'buildinghp',
  aiHitpoints: 'aihp',
  playerHitpoints: 'playerhp',
  needsRate: 'needsrate',
  workSlowdown: 'workslowdown',
  populationLimit: 'poplimit',
  learningSlowdown: 'learnslowdown',
  productionCost: 'prodcost',
  childFood: 'childfood',
  childGrowth: 'childgrowth',
  aiLoot: 'ailoot',
  playerLoot: 'playerloot',
};

/** A custom rule's launch param; null for absent or a value the session does not offer, which plays the
 *  standard game. */
export function customRuleParam<K extends CustomRuleName>(
  params: URLSearchParams,
  rule: K,
): CustomSessionRules[K] | null {
  if (rule === 'aiLoot' || rule === 'playerLoot') {
    const flag = onOffParam(params, CUSTOM_RULE_PARAMS[rule]);
    return offersCustomRule(rule, flag) ? flag : null;
  }
  const raw = params.get(CUSTOM_RULE_PARAMS[rule]);
  if (raw === null || !/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return offersCustomRule(rule, value) ? value : null;
}

/** Every custom rule's launch param as the session's custom rules. */
export function customRuleParams(params: URLSearchParams): CustomSessionRules {
  const read = <K extends CustomRuleName>(rule: K) => customRuleParam(params, rule);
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

/** The `?fog=`, `?progression=`, `?needs=`, `?weathermode=`, `?daynight=`, `?alliedvision=`, `?peace=`,
 *  `?storage=`, `?basicyield=`, `?oreyield=`, `?papers=` and {@link CUSTOM_RULE_PARAMS} flags as the
 *  session's rule overrides. */
export function sessionRuleOverrides(params: URLSearchParams): SessionRules {
  return {
    fog: fogModeParam(params),
    progression: onOffParam(params, 'progression'),
    needs: onOffParam(params, 'needs'),
    weather: weatherModeParam(params),
    dayNight: dayNightModeParam(params),
    alliedVision: onOffParam(params, 'alliedvision'),
    peace: peaceParam(params),
    storageCapacity: storageCapacityParam(params),
    basicYield: resourceYieldParam(params, 'basicYield'),
    oreYield: resourceYieldParam(params, 'oreYield'),
    papers: onOffParam(params, 'papers'),
    ...customRuleParams(params),
  };
}

/** The rules the world applies; weather and day and night are presentation only. */
export type SimSessionRules = Omit<SessionRules, 'weather' | 'dayNight'>;

/** The `setCustomRules` setup that plays `rules` with `aiSeats` as the machine seats; null for the
 *  standard game, which enqueues nothing. A map world enqueues it before its first placement, so what a
 *  placement stamps already reads the rules. */
export function customRulesSetup(
  rules: CustomSessionRules,
  aiSeats: readonly number[],
): Extract<Command, { kind: 'setCustomRules' }> | null {
  const patch = customRulesPatch(rules, aiSeats);
  return patch === null ? null : { kind: 'setCustomRules', ...patch };
}

/**
 * Apply the overrides to a freshly built sim. The queue is FIFO and these land after the world's own
 * rules, so a flag wins in either direction; an absent flag enqueues nothing, keeping the command
 * stream byte-identical. The peace needs the seats it binds and a paper ban the starting papers it
 * keeps the headquarters paper of, so the map world sets both.
 */
export function applySessionRuleOverrides(
  sim: WorldSetup,
  overrides: Omit<SimSessionRules, 'peace' | 'basicYield' | 'oreYield' | 'papers' | keyof CustomSessionRules>,
): void {
  if (overrides.fog !== null) sim.enqueueSetup({ kind: 'setFogMode', mode: overrides.fog });
  if (overrides.progression !== null) {
    sim.enqueueSetup({ kind: 'setProfessionProgression', enabled: overrides.progression });
  }
  if (overrides.needs !== null) sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: overrides.needs });
  if (overrides.alliedVision !== null) {
    sim.enqueueSetup({ kind: 'setAlliedVision', enabled: overrides.alliedVision });
  }
  if (overrides.storageCapacity !== null) {
    sim.enqueueSetup({ kind: 'setStorageCapacity', factor: overrides.storageCapacity });
  }
}
