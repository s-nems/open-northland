import {
  type CustomRuleName,
  type DayNightMode,
  type PeaceMinutes,
  type ResourceYieldFactor,
  type SessionRules,
  STANDARD_CHILD_FOOD_UNITS,
  type WeatherMode,
} from '@open-northland/lockstep';
import { components, FOG_MODE, type FogSettings, fogSettings } from '@open-northland/sim';
import { formatMessage, formatNumber } from '../../i18n/index.js';
import { STANDARD_PRESET_RULES } from './presets.js';

const { isFogMode } = components;

/** The map setting: `classic` starts black, `recon` knows the terrain from the start. */
export type MapModeName = 'classic' | 'recon';

export const MAP_MODES: readonly MapModeName[] = ['classic', 'recon'];

export function isMapMode(value: string): value is MapModeName {
  return MAP_MODES.some((mode) => mode === value);
}

/** Every rule the match settings show, by the name the groups list it under. */
export type MatchRuleName =
  | CustomRuleName
  | 'map'
  | 'fogOfWar'
  | 'alliedVision'
  | 'peace'
  | 'progression'
  | 'needs'
  | 'papers'
  | 'storage'
  | 'basicYield'
  | 'oreYield'
  | 'weather'
  | 'dayNight';

/** The rules the settings card holds beside the advanced window. */
type CardRuleName = 'map' | 'fogOfWar' | 'alliedVision' | 'peace';

/** The rules the advanced window holds. */
export type AdvancedRuleName = Exclude<MatchRuleName, CardRuleName>;

export type RuleGroupName = 'settlers' | 'families' | 'economy' | 'combat' | 'world';

export interface RuleGroup<Rule extends MatchRuleName = MatchRuleName> {
  readonly name: RuleGroupName;
  readonly rules: readonly Rule[];
}

/** The advanced window's tabs and the rules each lists, in order. */
export const ADVANCED_RULE_GROUPS: readonly RuleGroup<AdvancedRuleName>[] = [
  { name: 'settlers', rules: ['progression', 'learningSlowdown', 'needs', 'needsRate'] },
  { name: 'families', rules: ['populationLimit', 'childFood', 'childGrowth'] },
  { name: 'economy', rules: ['buildingCost', 'productionCost', 'workSlowdown', 'storage', 'papers'] },
  {
    name: 'combat',
    rules: [
      'aiDamage',
      'playerDamage',
      'aiHitpoints',
      'playerHitpoints',
      'buildingHitpoints',
      'aiLoot',
      'playerLoot',
    ],
  },
  { name: 'world', rules: ['basicYield', 'oreYield', 'weather', 'dayNight'] },
];

/** The rules the settings card holds beside the window, by the group a whole listing leads with them. */
const CARD_RULES: Readonly<Partial<Record<RuleGroupName, readonly CardRuleName[]>>> = {
  combat: ['peace'],
  world: ['map', 'fogOfWar', 'alliedVision'],
};

/** Every rule under the window's five groups, the card's rules leading the group they belong to. */
export const MATCH_RULE_GROUPS: readonly RuleGroup[] = ADVANCED_RULE_GROUPS.map((group) => ({
  name: group.name,
  rules: [...(CARD_RULES[group.name] ?? []), ...group.rules],
}));

/** The switch each rule plays a part under: while the switch is off, the rule keeps its value and
 *  plays none. */
const RULE_SWITCHES: Readonly<Partial<Record<MatchRuleName, 'progression' | 'needs'>>> = {
  learningSlowdown: 'progression',
  needsRate: 'needs',
};

/** Whether `rule` plays no part under `rules`, its switch being off. */
function ruleInactive(rule: MatchRuleName, rules: Pick<SessionRules, 'progression' | 'needs'>): boolean {
  const on = RULE_SWITCHES[rule];
  return on !== undefined && rules[on] === false;
}

/** The percent a percent rule's null plays, the standard game. */
export const STANDARD_PERCENT = 100;

/** The factor a multiplier rule's null plays: the content's own amounts. */
export const STANDARD_FACTOR = 1;

/** The fraction digits a childhood's length shows as a factor of the standard one. */
const CHILD_GROWTH_FACTOR_DIGITS = 2;

export interface RuleText {
  readonly label: string;
  readonly detail?: string;
}
export interface BooleanRuleText extends RuleText {
  readonly on: string;
  readonly off: string;
}
/** A multiplier rule's text. */
export interface FactorRuleText {
  readonly label: string;
  readonly detail: string;
  /** A factor's label, with `{factor}`. */
  readonly factor: string;
}
export interface PeaceRuleText {
  readonly label: string;
  /** Every choice's hover detail. */
  readonly detail: string;
  readonly off: string;
  /** A length's label, with `{minutes}`. */
  readonly minutes: string;
}
/** A percent rule's text. */
export interface PercentRuleText {
  readonly label: string;
  readonly detail: string;
}
/** The population limit's text. */
export interface LimitRuleText {
  readonly label: string;
  readonly detail: string;
  /** What no limit reads as. */
  readonly off: string;
}
/** Each custom rule's text, by the control it stands in. */
interface CustomRuleTextKinds {
  readonly aiDamage: PercentRuleText;
  readonly playerDamage: PercentRuleText;
  readonly buildingCost: FactorRuleText;
  readonly buildingHitpoints: PercentRuleText;
  readonly aiHitpoints: PercentRuleText;
  readonly playerHitpoints: PercentRuleText;
  readonly needsRate: PercentRuleText;
  readonly workSlowdown: FactorRuleText;
  readonly populationLimit: LimitRuleText;
  readonly learningSlowdown: FactorRuleText;
  readonly productionCost: FactorRuleText;
  readonly childFood: { readonly label: string; readonly detail: string };
  readonly childGrowth: FactorRuleText;
  readonly aiLoot: BooleanRuleText;
  readonly playerLoot: BooleanRuleText;
}
export type CustomRuleTexts = { readonly [K in CustomRuleName]: CustomRuleTextKinds[K] } & {
  /** A percent's label, with `{percent}`. */
  readonly percent: string;
};

/** The words the rules are named and read in. A rule whose text is absent is not offered: the map
 *  setting and the peace on a multiplayer map, the custom rules outside the campaigns. */
export interface MatchRuleTexts {
  /** What a rule kept at the world's own reads as; absent reads it as the rule's off. */
  readonly inheritedLabel?: string;
  readonly map?: {
    readonly label: string;
    readonly modes: Readonly<Record<MapModeName, RuleText>>;
    /** What a rule with no fog at all reads as. */
    readonly revealed?: string;
  };
  readonly fogOfWar: BooleanRuleText;
  readonly alliedVision: BooleanRuleText;
  readonly peace?: PeaceRuleText;
  readonly progression: BooleanRuleText;
  readonly needs: BooleanRuleText;
  readonly papers: BooleanRuleText;
  readonly storage: FactorRuleText;
  readonly basicYield: FactorRuleText;
  readonly oreYield: FactorRuleText;
  readonly weather: { readonly label: string; readonly modes: Readonly<Record<WeatherMode, RuleText>> };
  readonly dayNight: { readonly label: string; readonly modes: Readonly<Record<DayNightMode, RuleText>> };
  readonly custom?: CustomRuleTexts;
}

/** What the played map and the kind of match count as the standard game. */
export interface MatchRuleScope {
  /** The ore richness the played map starts at; null for the authored stock. */
  readonly standardOreYield: ResourceYieldFactor | null;
  readonly standardAlliedVision: boolean;
}

/** One rule as a viewer reads it. */
export interface RuleReading {
  readonly rule: MatchRuleName;
  readonly label: string;
  readonly value: string;
  /** The standard game plays it otherwise, and it plays a part. */
  readonly changed: boolean;
  /** It plays no part while the switch it depends on is off; it keeps its value. */
  readonly inactive: boolean;
  /** The rule's line in a list of changes: its label and value, or its label alone for a rule
   *  switched on. */
  readonly line: string;
  readonly detail?: string;
}

export const factorLabel = (text: FactorRuleText, factor: number | null): string =>
  formatMessage(text.factor, { factor: factor ?? STANDARD_FACTOR });

export const percentLabel = (text: CustomRuleTexts, percent: number | null): string =>
  formatMessage(text.percent, { percent: percent ?? STANDARD_PERCENT });

export const childGrowthLabel = (text: FactorRuleText, percent: number | null): string =>
  formatMessage(text.factor, {
    factor: formatNumber((percent ?? STANDARD_PERCENT) / STANDARD_PERCENT, CHILD_GROWTH_FACTOR_DIGITS),
  });

export const childFoodLabel = (units: number | null): string => String(units ?? STANDARD_CHILD_FOOD_UNITS);

export const populationLimitLabel = (text: LimitRuleText, limit: number | null): string =>
  limit === null ? text.off : String(limit);

export const peaceLabel = (text: PeaceRuleText, peace: PeaceMinutes | null): string =>
  peace === null ? text.off : formatMessage(text.minutes, { minutes: peace });

/** The map a fog rule shows: a lobby pair's map, `revealed` for no fog at all, null for the world's
 *  own rule. */
export type ShownMap = MapModeName | 'revealed' | null;

/** The map and fog-of-war settings a session's fog rule holds; null for no fog and the world's own. */
export function fogRuleSettings(fog: number | null): FogSettings | null {
  return fog !== null && isFogMode(fog) ? fogSettings(fog) : null;
}

export function shownMapOf(fog: number | null): ShownMap {
  const settings = fogRuleSettings(fog);
  if (settings !== null) return settings.terrainKnown ? 'recon' : 'classic';
  return fog === FOG_MODE.OFF ? 'revealed' : null;
}

/** Each offered rule of `rules` as a viewer reads it, flagged where the standard game plays it
 *  otherwise. A rule kept at the world's own, or playing no part, reads as standard. */
export function readMatchRules(
  rules: SessionRules,
  scope: MatchRuleScope,
  texts: MatchRuleTexts,
): Partial<Record<MatchRuleName, RuleReading>> {
  const read = (
    rule: MatchRuleName,
    text: { readonly label: string; readonly detail?: string },
    value: string,
    changed: boolean,
    detail = text.detail,
  ): RuleReading => {
    const inactive = ruleInactive(rule, rules);
    return {
      rule,
      label: text.label,
      value,
      changed: changed && !inactive,
      inactive,
      line: `${text.label}: ${value}`,
      ...(detail === undefined ? {} : { detail }),
    };
  };
  const inherited = (text: BooleanRuleText): string => texts.inheritedLabel ?? text.off;
  const flag = (rule: MatchRuleName, text: BooleanRuleText, value: boolean | null, standard: boolean) =>
    read(
      rule,
      text,
      value === null ? inherited(text) : value ? text.on : text.off,
      value !== null && value !== standard,
    );
  const fog = fogRuleSettings(rules.fog);
  const revealed = rules.fog === FOG_MODE.OFF;
  const map = shownMapOf(rules.fog);
  const weather = rules.weather ?? STANDARD_PRESET_RULES.weather;
  const dayNight = rules.dayNight ?? STANDARD_PRESET_RULES.dayNight;
  const allied = flag('alliedVision', texts.alliedVision, rules.alliedVision, scope.standardAlliedVision);
  const reads: Partial<Record<MatchRuleName, RuleReading>> = {
    fogOfWar: flag('fogOfWar', texts.fogOfWar, revealed ? false : (fog?.fogOfWar ?? null), true),
    // A switched-on shared map names itself.
    alliedVision: rules.alliedVision === true ? { ...allied, line: allied.label } : allied,
    progression: flag('progression', texts.progression, rules.progression, true),
    needs: flag('needs', texts.needs, rules.needs, true),
    papers: flag('papers', texts.papers, rules.papers !== false, true),
    storage: read(
      'storage',
      texts.storage,
      factorLabel(texts.storage, rules.storageCapacity),
      rules.storageCapacity !== null,
    ),
    basicYield: read(
      'basicYield',
      texts.basicYield,
      factorLabel(texts.basicYield, rules.basicYield),
      rules.basicYield !== null,
    ),
    oreYield: read(
      'oreYield',
      texts.oreYield,
      factorLabel(texts.oreYield, rules.oreYield),
      rules.oreYield !== scope.standardOreYield,
    ),
    weather: read(
      'weather',
      texts.weather,
      texts.weather.modes[weather].label,
      weather !== STANDARD_PRESET_RULES.weather,
      texts.weather.modes[weather].detail,
    ),
    dayNight: read(
      'dayNight',
      texts.dayNight,
      texts.dayNight.modes[dayNight].label,
      dayNight !== STANDARD_PRESET_RULES.dayNight,
      texts.dayNight.modes[dayNight].detail,
    ),
  };
  const mapText = texts.map;
  if (mapText !== undefined) {
    const shown = map === null ? null : map === 'revealed' ? null : mapText.modes[map];
    const value =
      map === 'revealed' ? (mapText.revealed ?? '') : (shown?.label ?? texts.inheritedLabel ?? '');
    reads.map = read('map', mapText, value, map === 'recon' || map === 'revealed', shown?.detail);
  }
  const peace = texts.peace;
  if (peace !== undefined)
    reads.peace = read('peace', peace, peaceLabel(peace, rules.peace), rules.peace !== null);
  const custom = texts.custom;
  if (custom !== undefined) {
    const percent = (
      rule:
        | 'aiDamage'
        | 'playerDamage'
        | 'aiHitpoints'
        | 'playerHitpoints'
        | 'buildingHitpoints'
        | 'needsRate',
    ) => read(rule, custom[rule], percentLabel(custom, rules[rule]), rules[rule] !== null);
    const factor = (rule: 'buildingCost' | 'productionCost' | 'workSlowdown' | 'learningSlowdown') =>
      read(rule, custom[rule], factorLabel(custom[rule], rules[rule]), rules[rule] !== null);
    Object.assign(reads, {
      aiDamage: percent('aiDamage'),
      playerDamage: percent('playerDamage'),
      aiHitpoints: percent('aiHitpoints'),
      playerHitpoints: percent('playerHitpoints'),
      buildingHitpoints: percent('buildingHitpoints'),
      needsRate: percent('needsRate'),
      buildingCost: factor('buildingCost'),
      productionCost: factor('productionCost'),
      workSlowdown: factor('workSlowdown'),
      learningSlowdown: factor('learningSlowdown'),
      populationLimit: read(
        'populationLimit',
        custom.populationLimit,
        populationLimitLabel(custom.populationLimit, rules.populationLimit),
        rules.populationLimit !== null,
      ),
      childFood: read(
        'childFood',
        custom.childFood,
        childFoodLabel(rules.childFood),
        rules.childFood !== null,
      ),
      childGrowth: read(
        'childGrowth',
        custom.childGrowth,
        childGrowthLabel(custom.childGrowth, rules.childGrowth),
        rules.childGrowth !== null,
      ),
      aiLoot: flag('aiLoot', custom.aiLoot, rules.aiLoot !== false, true),
      playerLoot: flag('playerLoot', custom.playerLoot, rules.playerLoot !== false, true),
    } satisfies Record<CustomRuleName, RuleReading>);
  }
  return reads;
}

/** `groups` with the readings of their offered rules, in order; a group with none is left out. */
export function groupedReadings(
  reads: Partial<Record<MatchRuleName, RuleReading>>,
  groups: readonly RuleGroup[],
): readonly { readonly name: RuleGroupName; readonly readings: readonly RuleReading[] }[] {
  return groups.flatMap((group) => {
    const readings = group.rules.flatMap((rule) => {
      const reading = reads[rule];
      return reading === undefined ? [] : [reading];
    });
    return readings.length === 0 ? [] : [{ name: group.name, readings }];
  });
}
