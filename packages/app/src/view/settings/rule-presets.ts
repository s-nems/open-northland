import {
  CUSTOM_RULE_NAMES,
  type CustomRuleName,
  type CustomSessionRules,
  DAY_NIGHT_MODES,
  type DayNightMode,
  DEFAULT_DAY_NIGHT_MODE,
  DEFAULT_WEATHER_MODE,
  offersCustomRule,
  RESOURCE_YIELD_FACTORS,
  type ResourceYieldFactor,
  STANDARD_CUSTOM_RULES,
  STORAGE_CAPACITY_FACTORS,
  type StorageCapacityFactor,
  WEATHER_MODES,
  type WeatherMode,
} from '@open-northland/lockstep';

/** The layout of the stored presets; the store reads a record of any other version as no presets. */
export const RULE_PRESETS_VERSION = 1;

/** The player's own preset slots, beside the standard game. */
export const RULE_PRESET_SLOTS = 3;

/** The most characters a preset's name holds. */
export const RULE_PRESET_NAME_LENGTH = 16;

/** The ore richness a preset holds: a factor, the authored stock, or what the played map counts as
 *  standard, which follows the map a preset is applied on. */
export type PresetOreYield = ResourceYieldFactor | 'authored' | 'standard';

/** Every rule of the advanced match settings, as a preset holds it. */
export interface PresetRules extends CustomSessionRules {
  /** Null keeps the map's own rule. */
  readonly progression: boolean | null;
  /** Null keeps the map's own rule. */
  readonly needs: boolean | null;
  readonly papers: boolean;
  readonly storageCapacity: StorageCapacityFactor | null;
  readonly basicYield: ResourceYieldFactor | null;
  readonly oreYield: PresetOreYield;
  readonly weather: WeatherMode;
  readonly dayNight: DayNightMode;
}

export interface RulePreset {
  /** The player's name for it; empty reads as the slot's own name. */
  readonly name: string;
  readonly rules: PresetRules;
}

/** The presets the player keeps on this device, one entry per slot, null for an empty one. */
export interface RulePresets {
  readonly version: typeof RULE_PRESETS_VERSION;
  readonly slots: readonly (RulePreset | null)[];
}

/** Every rule a preset holds. */
export const PRESET_RULE_NAMES: readonly (keyof PresetRules)[] = [
  ...CUSTOM_RULE_NAMES,
  'progression',
  'needs',
  'papers',
  'storageCapacity',
  'basicYield',
  'oreYield',
  'weather',
  'dayNight',
];

export const STANDARD_PRESET_RULES = {
  ...STANDARD_CUSTOM_RULES,
  progression: true,
  needs: true,
  papers: true,
  storageCapacity: null,
  basicYield: null,
  oreYield: 'standard',
  weather: DEFAULT_WEATHER_MODE,
  dayNight: DEFAULT_DAY_NIGHT_MODE,
} as const satisfies PresetRules;

export const NO_RULE_PRESETS: RulePresets = {
  version: RULE_PRESETS_VERSION,
  slots: Array.from({ length: RULE_PRESET_SLOTS }, () => null),
};

/** `name` cut to the longest a preset takes, whole characters only. */
export function presetName(name: string): string {
  return Array.from(name.trim()).slice(0, RULE_PRESET_NAME_LENGTH).join('');
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** One of `choices`, else `fallback`. */
function oneOf<T>(choices: readonly T[], value: unknown, fallback: T): T {
  return choices.find((choice) => choice === value) ?? fallback;
}

/** A stored preset's rules; a value this build does not offer reads as the standard game's, rule by
 *  rule, so the rest of the preset stays. */
function parsePresetRules(raw: Readonly<Record<string, unknown>>): PresetRules {
  const standard = STANDARD_PRESET_RULES;
  const custom: { -readonly [K in CustomRuleName]: CustomSessionRules[K] } = { ...STANDARD_CUSTOM_RULES };
  const offered = <K extends CustomRuleName>(rule: K): void => {
    const value = raw[rule];
    if (offersCustomRule(rule, value)) custom[rule] = value;
  };
  for (const rule of CUSTOM_RULE_NAMES) offered(rule);
  const mapOwn = (value: unknown, fallback: boolean): boolean | null =>
    value === null || typeof value === 'boolean' ? value : fallback;
  return {
    ...custom,
    progression: mapOwn(raw.progression, standard.progression),
    needs: mapOwn(raw.needs, standard.needs),
    papers: typeof raw.papers === 'boolean' ? raw.papers : standard.papers,
    storageCapacity: oneOf<StorageCapacityFactor | null>(STORAGE_CAPACITY_FACTORS, raw.storageCapacity, null),
    basicYield: oneOf<ResourceYieldFactor | null>(RESOURCE_YIELD_FACTORS, raw.basicYield, null),
    oreYield: oneOf<PresetOreYield>([...RESOURCE_YIELD_FACTORS, 'authored'], raw.oreYield, standard.oreYield),
    weather: oneOf(WEATHER_MODES, raw.weather, standard.weather),
    dayNight: oneOf(DAY_NIGHT_MODES, raw.dayNight, standard.dayNight),
  };
}

/** The stored presets; a record of another version, or none, reads as no presets. */
export function parseRulePresets(value: unknown): RulePresets {
  if (!isRecord(value) || value.version !== RULE_PRESETS_VERSION || !Array.isArray(value.slots))
    return NO_RULE_PRESETS;
  const stored: readonly unknown[] = value.slots;
  return {
    version: RULE_PRESETS_VERSION,
    slots: NO_RULE_PRESETS.slots.map((_, at) => {
      const slot = stored[at];
      if (!isRecord(slot) || !isRecord(slot.rules)) return null;
      return {
        name: typeof slot.name === 'string' ? presetName(slot.name) : '',
        rules: parsePresetRules(slot.rules),
      };
    }),
  };
}
