import {
  BUILDING_COST_FACTORS,
  CHILD_FOOD_CHOICES,
  CHILD_GROWTH_PERCENTS,
  CUSTOM_RULE_NAMES,
  type CustomRuleName,
  type CustomSessionRules,
  DAY_NIGHT_MODES,
  type DayNightMode,
  DEFAULT_DAY_NIGHT_MODE,
  DEFAULT_WEATHER_MODE,
  LEARNING_SLOWDOWN_FACTORS,
  offersCustomRule,
  PEACE_MINUTES,
  PERCENT_RULE_RANGES,
  type PeaceMinutes,
  POPULATION_LIMIT_RANGE,
  PRODUCTION_COST_FACTORS,
  RESOURCE_YIELD_FACTORS,
  type ResourceYieldFactor,
  RULE_PERCENT_STEP,
  STANDARD_CHILD_FOOD_UNITS,
  STANDARD_CUSTOM_RULES,
  STORAGE_CAPACITY_FACTORS,
  type StorageCapacityFactor,
  WEATHER_MODES,
  type WeatherMode,
  WORK_SLOWDOWN_FACTORS,
} from '@open-northland/lockstep';
import { FOG_MODE, type FogSettings } from '@open-northland/sim';
import { formatMessage, formatNumber } from '../../../i18n/index.js';
import { segControl } from '../../../view/settings/controls.js';
import {
  PRESET_RULE_NAMES,
  type PresetRules,
  STANDARD_PRESET_RULES,
} from '../../../view/settings/rule-presets.js';
import { type AdvancedText, advancedSettings } from './advanced.js';
import { limitField, percentSlider } from './number-rules.js';
import { type PresetText, presetBar, presetStore } from './presets.js';
import { fogRuleComposer, isMapMode, MAP_MODES, type MapModeName, ruleChoiceState } from './rules-state.js';
import { selectControl, showChoiceDetail } from './select.js';
import { switchRow } from './switch-row.js';

/** The rules the card and its window show; each custom rule's null plays the standard game. */
export interface GameRules extends CustomSessionRules {
  /** A `FOG_MODE` id, as the session and room descriptors carry it. */
  readonly fog: number | null;
  readonly progression: boolean | null;
  readonly needs: boolean | null;
  /** Null plays the default weather mode. */
  readonly weather: WeatherMode | null;
  /** Null plays the default day and night mode. */
  readonly dayNight: DayNightMode | null;
  readonly alliedVision: boolean | null;
  /** Null plays without a peace. */
  readonly peace: PeaceMinutes | null;
  /** Null keeps the storage buildings' own sizes. */
  readonly storageCapacity: StorageCapacityFactor | null;
  /** Null keeps the authored stock of the map's wood, mushrooms, clay and stone. */
  readonly basicYield: ResourceYieldFactor | null;
  /** Null keeps the authored stock of the map's iron and gold. */
  readonly oreYield: ResourceYieldFactor | null;
  /** Null keeps papers, as every world allows them. */
  readonly papers: boolean | null;
}
interface RuleText {
  readonly label: string;
  readonly detail?: string;
}
interface BooleanRuleText extends RuleText {
  readonly on: string;
  readonly off: string;
}
export interface GameRuleControlOptions {
  /** Offers progression and needs a "keep the world's own" choice; the fog pair is always explicit. */
  readonly inheritedLabel?: string;
  /** A dropdown rule's field on the card; absent stands it in the lobby's label-and-control row. */
  readonly fieldClassName?: string;
  /** The map setting; absent offers none, so the game plays the map the rules already hold. */
  readonly map?: {
    readonly label: string;
    readonly modes: Readonly<Record<MapModeName, RuleText>>;
    /** What a saved rule with no fog at all reads as; absent leaves the map unselected. */
    readonly revealed?: string;
  };
  readonly fogOfWar: BooleanRuleText;
  readonly progression: BooleanRuleText;
  readonly needs: BooleanRuleText;
  readonly alliedVision: BooleanRuleText;
  readonly weather: {
    readonly label: string;
    readonly modes: Readonly<Record<WeatherMode, RuleText>>;
  };
  readonly dayNight: {
    readonly label: string;
    readonly modes: Readonly<Record<DayNightMode, RuleText>>;
  };
  readonly storage: FactorRuleText;
  readonly basicYield: FactorRuleText;
  readonly oreYield: FactorRuleText;
  readonly papers: BooleanRuleText;
  /** The ore richness the window's reset restores, read at each change; absent restores the authored
   *  stock. */
  readonly standardOreYield?: () => ResourceYieldFactor | null;
  /** Holds the card's rules in the window too, first under the game rules, for a screen that shows only
   *  the entry. Its summary and reset then cover them, with fog of war and the allies' shared map off as
   *  the standard. */
  readonly everyRuleInWindow?: boolean;
  /** Offers the peace choice; absent for a map that plays without one. */
  readonly peace?: PeaceRuleText;
  /** Offers the host's custom rules; absent for a screen whose games play them standard. */
  readonly custom?: CustomRuleTexts;
  /** Offers the player's presets of every advanced rule, beside the custom rules. */
  readonly presets?: PresetText & {
    /** The entry's summary while one of the player's presets holds the rules, with `{name}`. */
    readonly summary: string;
  };
  readonly advanced: AdvancedText;
  readonly onChange: (change: Partial<GameRules>) => void;
}
interface PeaceRuleText {
  readonly label: string;
  /** Every choice's hover detail. */
  readonly detail: string;
  readonly off: string;
  /** A length's label, with `{minutes}`. */
  readonly minutes: string;
}
/** A multiplier rule's text. */
interface FactorRuleText {
  readonly label: string;
  readonly detail: string;
  /** A factor's label, with `{factor}`. */
  readonly factor: string;
}
/** The custom rules a segment strip holds. */
const STRIP_RULES = [
  'buildingCost',
  'productionCost',
  'workSlowdown',
  'learningSlowdown',
  'childFood',
  'childGrowth',
] as const satisfies readonly CustomRuleName[];
type StripRuleName = (typeof STRIP_RULES)[number];
/** The custom rules a slider holds. */
const PERCENT_RULES = [
  'aiDamage',
  'playerDamage',
  'buildingHitpoints',
  'aiHitpoints',
  'playerHitpoints',
  'needsRate',
] as const satisfies readonly CustomRuleName[];
type PercentRuleName = (typeof PERCENT_RULES)[number];
/** A percent rule's text. */
interface PercentRuleText {
  readonly label: string;
  readonly detail: string;
}
/** The population limit's text. */
interface LimitRuleText {
  readonly label: string;
  readonly detail: string;
  /** What no limit reads as. */
  readonly off: string;
}
export interface CustomRuleTexts {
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
  /** A percent's label, with `{percent}`. */
  readonly percent: string;
}
let ruleIds = 0;

/** What the summary reads of one rule: whether the standard game plays it otherwise, and as what; a
 *  switched-on rule without a `choice` reads as its name alone. */
interface RuleRead {
  readonly changed: boolean;
  readonly label: string;
  readonly choice?: string;
}

/** The rules the advanced window can hold, by the name its groups list them under. */
type WindowRuleName =
  | CustomRuleName
  | 'fogOfWar'
  | 'alliedVision'
  | 'progression'
  | 'needs'
  | 'papers'
  | 'storage'
  | 'basicYield'
  | 'oreYield'
  | 'weather'
  | 'dayNight';

/** One group of the advanced window: its rows and the rules whose changes it counts. */
interface WindowGroup {
  readonly title: string;
  readonly rows: readonly HTMLElement[];
  readonly rules: readonly WindowRuleName[];
}

/** The percent a percent rule's null plays, the standard game. */
const STANDARD_PERCENT = 100;

/** The fraction digits a childhood's length shows as a factor of the standard one. */
const CHILD_GROWTH_FACTOR_DIGITS = 2;

/** The population limit the switch starts at when it is turned on. */
const FIRST_POPULATION_LIMIT = 200;

/** The peace choice's id for no peace; a length's id is its minutes. */
const NO_PEACE = 'off';

const peaceChoiceId = (peace: PeaceMinutes | null): string => (peace === null ? NO_PEACE : String(peace));

/** The factor a multiplier rule's null plays: the content's own amounts. */
const STANDARD_FACTOR = 1;

const factorChoiceId = (factor: number | null): string => String(factor ?? STANDARD_FACTOR);

/** The lobby's label-and-control row, which every rule in the advanced window stands in. */
const OPTION_ROW_CLASS = 'main-menu__lobby-option-row';

/** The advanced rules as the standard game plays them, which the window's reset restores. */
const STANDARD_ADVANCED = {
  progression: true,
  needs: true,
  papers: true,
  storageCapacity: null,
  basicYield: null,
  weather: DEFAULT_WEATHER_MODE,
  dayNight: DEFAULT_DAY_NIGHT_MODE,
} as const satisfies Partial<GameRules>;

interface Choice<T> extends RuleText {
  readonly value: T;
}

/** The map a fog rule shows: a lobby pair's map, `revealed` for no fog at all, null for the world's
 *  own rule. */
type ShownMap = MapModeName | 'revealed' | null;

function shownMapOf(fog: number | null, settings: FogSettings | null): ShownMap {
  if (settings !== null) return settings.terrainKnown ? 'recon' : 'classic';
  return fog === FOG_MODE.OFF ? 'revealed' : null;
}

/** The custom rules of `rules`, without the rest. */
function customRulesOf(rules: CustomSessionRules): CustomSessionRules {
  const picked: { -readonly [K in CustomRuleName]: CustomSessionRules[K] } = { ...STANDARD_CUSTOM_RULES };
  const copy = <K extends CustomRuleName>(rule: K): void => {
    picked[rule] = rules[rule];
  };
  for (const rule of CUSTOM_RULE_NAMES) copy(rule);
  return picked;
}

/** A rule's detail as its row's tip on hover and keyboard focus, and as its controls' description. */
function describeRow(row: HTMLElement, detail: string | undefined): void {
  if (detail === undefined) return;
  row.classList.add('main-menu__tip-host');
  row.dataset.tip = detail;
  for (const control of row.querySelectorAll('button, input'))
    control.setAttribute('aria-description', detail);
}

/** Greys a rule out that plays no part while another rule is off; it keeps its value. */
function setInert(elements: readonly HTMLElement[], inert: boolean): void {
  for (const element of elements) {
    element.toggleAttribute('inert', inert);
    element.classList.toggle('is-inert', inert);
  }
}

/** The value a read-only viewer reads in place of a row's control, shown under `.is-readonly`; a
 *  `changed` row is a rule the standard game plays otherwise. */
function readout(row: HTMLElement): (text: string, changed: boolean) => void {
  const value = document.createElement('span');
  value.className = 'main-menu__rule-value';
  row.append(value);
  return (text, changed) => {
    value.textContent = text;
    row.classList.toggle('is-changed', changed);
  };
}

/**
 * The match rules as the card shows them: the settings every match sets, then the advanced entry,
 * whose window holds the rules most games keep standard.
 */
export function gameRuleControls(options: GameRuleControlOptions) {
  const inherited = options.inheritedLabel;
  /** A dropdown rule; the held choice's detail is its row's tip. */
  function select<T extends string | boolean | null>(
    label: string,
    choices: readonly Choice<T>[],
    change: (value: T) => void,
    placement: 'card' | 'advanced' = 'card',
  ) {
    const state = ruleChoiceState(
      choices.map((choice) => choice.value),
      change,
    );
    const control = selectControl(
      label,
      choices.map((choice) => ({ id: String(choice.value ?? ''), label: choice.label })),
      (id) => {
        const choice = choices.find((choice) => String(choice.value ?? '') === id);
        if (choice !== undefined) state.request(choice.value);
      },
      placement === 'advanced' ? OPTION_ROW_CLASS : (options.fieldClassName ?? OPTION_ROW_CLASS),
    );
    const show = readout(control.root);
    return {
      elements: [control.root],
      state,
      update(value: T, disabled: boolean, label?: string, changed = false): void {
        state.update(value, disabled);
        control.update(String(value ?? ''), disabled, label);
        const held = choices.find((choice) => choice.value === value);
        showChoiceDetail(control.root, held?.detail);
        show(held?.label ?? label ?? '', changed);
      },
    };
  }
  function booleanRule(
    text: BooleanRuleText,
    inheritable: boolean,
    change: (value: boolean | null) => void,
    placement: 'card' | 'advanced' = 'card',
  ) {
    const { detail } = text;
    const choices: Choice<boolean | null>[] = [
      { value: true, label: text.on, ...(detail === undefined ? {} : { detail }) },
      { value: false, label: text.off, ...(detail === undefined ? {} : { detail }) },
    ];
    if (inheritable && inherited !== undefined)
      choices.unshift({ value: null, label: inherited, ...(detail === undefined ? {} : { detail }) });
    const state = ruleChoiceState(
      choices.map((choice) => choice.value),
      change,
    );
    const { row, paint, pill } = switchRow(text.label, () => state.request(!state.value()));
    describeRow(row, detail);
    // Any rule can arrive as the world's own; the room shows it in a dropdown naming the map default.
    const fallback = inherited !== undefined ? select(text.label, choices, change, placement) : null;
    const show = readout(row);
    return {
      elements: [row, ...(fallback?.elements ?? [])],
      state,
      update(value: boolean | null, disabled: boolean, changed = false): void {
        state.update(value, disabled);
        paint(value === true, disabled);
        // A rule without a detail names its state in the pill's title.
        if (detail === undefined) pill.title = value === true ? text.on : text.off;
        show(value === true ? text.on : text.off, changed);
        if (fallback !== null) {
          row.hidden = value === null;
          fallback.update(value, disabled, value === null ? inherited : undefined);
          for (const element of fallback.elements) element.hidden = value !== null;
        }
      },
    };
  }

  /** A compact multi-value rule: one row of label and segment strip. A choice's own detail is the tip
   *  while it is hovered or focused, else the rule's `detail`. */
  function segmentedRule<T extends string>(
    label: string,
    choices: readonly Choice<T>[],
    change: (value: T) => void,
    detail?: string,
  ) {
    const state = ruleChoiceState<T | null>(
      choices.map((choice) => choice.value),
      (value) => {
        if (value !== null) change(value);
      },
    );
    const title = document.createElement('span');
    const name = document.createElement('span');
    name.id = `lobby-rule-${++ruleIds}`;
    name.textContent = label;
    title.append(name);
    const segments = segControl<string>(
      choices.map((choice) => ({ id: choice.value, label: choice.label })),
      '',
      (id) => {
        const choice = choices.find((choice) => choice.value === id);
        if (choice !== undefined) state.request(choice.value);
      },
    );
    segments.root.classList.add('main-menu__lobby-map');
    segments.root.setAttribute('role', 'group');
    segments.root.setAttribute('aria-labelledby', name.id);
    const row = detailTipRow(title, segments.root, choices, detail);
    if (detail !== undefined) segments.root.setAttribute('aria-description', detail);
    const show = readout(row);
    return {
      elements: [row],
      state,
      /** `unlisted` is read in place of a value no segment stands for. */
      update(value: T | null, disabled: boolean, changed = false, unlisted = ''): void {
        state.update(value, disabled);
        show(choices.find((choice) => choice.value === value)?.label ?? unlisted, changed);
        segments.setActive(value ?? '');
        for (const button of segments.root.querySelectorAll('button')) button.disabled = disabled;
      },
    };
  }

  /** A label beside a control, the row a percent or a limit rule stands in. */
  function controlRow(text: { readonly label: string; readonly detail: string }, control: HTMLElement) {
    const row = document.createElement('div');
    row.className = OPTION_ROW_CLASS;
    row.append(document.createElement('span'), control);
    row.firstElementChild?.append(text.label);
    describeRow(row, text.detail);
    return { row, show: readout(row) };
  }

  /** A percent rule: a slider from its least to its most percent, the standard at null. */
  function percentRule(
    rule: PercentRuleName,
    text: PercentRuleText,
    range: { readonly least: number; readonly most: number },
    percentLabel: (percent: number) => string,
  ) {
    const state = ruleChoiceState<number | null>(
      (value) => offersCustomRule(rule, value),
      (value) => options.onChange({ [rule]: value }),
    );
    const slider = percentSlider(text.label, { ...range, step: RULE_PERCENT_STEP }, percentLabel, (percent) =>
      state.request(percent === STANDARD_PERCENT ? null : percent),
    );
    const { row, show } = controlRow(text, slider.root);
    return {
      elements: [row],
      state,
      update(value: number | null, disabled: boolean): void {
        state.update(value, disabled);
        slider.update(value ?? STANDARD_PERCENT, disabled);
        show(percentLabel(value ?? STANDARD_PERCENT), value !== null);
      },
    };
  }

  const fog = fogRuleComposer();
  const map = (() => {
    const text = options.map;
    if (text === undefined) return null;
    const mapChoices: Choice<MapModeName>[] = MAP_MODES.map((mode) => ({ value: mode, ...text.modes[mode] }));
    const change = (mode: ShownMap) => {
      if (mode !== null && isMapMode(mode))
        options.onChange({ fog: fog.request({ terrainKnown: mode === 'recon' }) });
    };
    const control = segmentedRule<MapModeName>(text.label, mapChoices, change);
    const inheritedMap = document.createElement('p');
    inheritedMap.className = 'main-menu__rule-note';
    return {
      elements: [...control.elements, inheritedMap],
      update(shown: ShownMap, disabled: boolean): void {
        // Neither segment stands for the map's own rule or no fog: the note says which, and a
        // read-only viewer reads it as the row's value.
        const note = shown === 'revealed' ? (text.revealed ?? '') : (inherited ?? '');
        control.update(shown === 'revealed' ? null : shown, disabled, false, note);
        inheritedMap.textContent = note;
        inheritedMap.hidden = shown !== null && shown !== 'revealed';
      },
    };
  })();
  const mapElements = map?.elements ?? [];
  const fogOfWar = booleanRule(options.fogOfWar, false, (value) => {
    options.onChange({ fog: fog.request({ fogOfWar: value === true }) });
  });
  const alliedVision = booleanRule(options.alliedVision, false, (value) =>
    options.onChange({ alliedVision: value === true }),
  );
  const peace = (() => {
    const text = options.peace;
    if (text === undefined) return null;
    const choices: Choice<string>[] = [
      { value: NO_PEACE, label: text.off, detail: text.detail },
      ...PEACE_MINUTES.map((minutes) => ({
        value: peaceChoiceId(minutes),
        label: formatMessage(text.minutes, { minutes }),
        detail: text.detail,
      })),
    ];
    const change = (id: string) =>
      options.onChange({ peace: PEACE_MINUTES.find((minutes) => peaceChoiceId(minutes) === id) ?? null });
    // The lengths overflow a segment strip.
    return select(text.label, choices, change);
  })();
  const peaceElements = peace?.elements ?? [];

  const progression = booleanRule(
    options.progression,
    true,
    (value) => options.onChange({ progression: value }),
    'advanced',
  );
  const needs = booleanRule(options.needs, true, (value) => options.onChange({ needs: value }), 'advanced');
  // No world sets a paper rule of its own, so the window offers no "map's own" choice.
  const papers = booleanRule(
    options.papers,
    false,
    (value) => options.onChange({ papers: value }),
    'advanced',
  );
  /** A segment strip over `offered` and the `standard` value, ascending; null stands for the standard.
   *  `label` names a value, and `id` is the segment a value stands in. */
  function stripRule<V extends number>(
    text: { readonly label: string; readonly detail: string },
    offered: readonly V[],
    standard: number,
    label: (value: number) => string,
    change: (value: V | null) => void,
  ) {
    const id = (value: V | null): string => String(value ?? standard);
    const ordered = [null, ...offered].sort((a, b) => (a ?? standard) - (b ?? standard));
    const choices: Choice<string>[] = ordered.map((value) => ({
      value: id(value),
      label: label(value ?? standard),
    }));
    const control = segmentedRule(
      text.label,
      choices,
      (picked) => change(offered.find((value) => id(value) === picked) ?? null),
      text.detail,
    );
    return { ...control, id, label: (value: V | null): string => label(value ?? standard) };
  }

  /** A multiplier rule: one segment per factor, the standard one for null, the content's own amounts. */
  function factorRule<F extends number>(
    text: FactorRuleText,
    factors: readonly F[],
    change: (factor: F | null) => void,
  ) {
    return stripRule(
      text,
      factors,
      STANDARD_FACTOR,
      (factor) => formatMessage(text.factor, { factor }),
      change,
    );
  }
  const storage = factorRule(options.storage, STORAGE_CAPACITY_FACTORS, (storageCapacity) =>
    options.onChange({ storageCapacity }),
  );
  const basicYield = factorRule(options.basicYield, RESOURCE_YIELD_FACTORS, (basicYield) =>
    options.onChange({ basicYield }),
  );
  const oreYield = factorRule(options.oreYield, RESOURCE_YIELD_FACTORS, (oreYield) =>
    options.onChange({ oreYield }),
  );
  const custom = (() => {
    const text = options.custom;
    if (text === undefined) return null;
    const percentLabel = (percent: number): string => formatMessage(text.percent, { percent });
    const percent = (rule: PercentRuleName, range: keyof typeof PERCENT_RULE_RANGES) =>
      percentRule(rule, text[rule], PERCENT_RULE_RANGES[range], percentLabel);
    const populationLimit = (() => {
      const limit = text.populationLimit;
      const state = ruleChoiceState<number | null>(
        (value) => offersCustomRule('populationLimit', value),
        (value) => options.onChange({ populationLimit: value }),
      );
      const field = limitField(limit.label, POPULATION_LIMIT_RANGE, FIRST_POPULATION_LIMIT, (value) =>
        state.request(value),
      );
      const { row, show } = controlRow(limit, field.root);
      return {
        elements: [row],
        state,
        label: (value: number | null): string => (value === null ? limit.off : String(value)),
        update(value: number | null, disabled: boolean): void {
          state.update(value, disabled);
          field.update(value, disabled);
          show(value === null ? limit.off : String(value), value !== null);
        },
      };
    })();
    return {
      percentLabel,
      aiDamage: percent('aiDamage', 'damage'),
      playerDamage: percent('playerDamage', 'damage'),
      buildingHitpoints: percent('buildingHitpoints', 'hitpoints'),
      aiHitpoints: percent('aiHitpoints', 'hitpoints'),
      playerHitpoints: percent('playerHitpoints', 'hitpoints'),
      needsRate: percent('needsRate', 'needsRate'),
      buildingCost: factorRule(text.buildingCost, BUILDING_COST_FACTORS, (buildingCost) =>
        options.onChange({ buildingCost }),
      ),
      workSlowdown: factorRule(text.workSlowdown, WORK_SLOWDOWN_FACTORS, (workSlowdown) =>
        options.onChange({ workSlowdown }),
      ),
      learningSlowdown: factorRule(text.learningSlowdown, LEARNING_SLOWDOWN_FACTORS, (learningSlowdown) =>
        options.onChange({ learningSlowdown }),
      ),
      productionCost: factorRule(text.productionCost, PRODUCTION_COST_FACTORS, (productionCost) =>
        options.onChange({ productionCost }),
      ),
      childFood: stripRule(
        text.childFood,
        CHILD_FOOD_CHOICES,
        STANDARD_CHILD_FOOD_UNITS,
        String,
        (childFood) => options.onChange({ childFood }),
      ),
      childGrowth: stripRule(
        text.childGrowth,
        CHILD_GROWTH_PERCENTS,
        STANDARD_PERCENT,
        (percent) =>
          formatMessage(text.childGrowth.factor, {
            factor: formatNumber(percent / STANDARD_PERCENT, CHILD_GROWTH_FACTOR_DIGITS),
          }),
        (childGrowth) => options.onChange({ childGrowth }),
      ),
      populationLimit,
    };
  })();
  const standardOreYield = (): ResourceYieldFactor | null => options.standardOreYield?.() ?? null;
  const weatherModes = options.weather.modes;
  const weatherChoices: Choice<WeatherMode>[] = WEATHER_MODES.map((mode) => ({
    value: mode,
    ...weatherModes[mode],
  }));
  const weather = select(
    options.weather.label,
    weatherChoices,
    (weather) => options.onChange({ weather }),
    'advanced',
  );
  const dayNightModes = options.dayNight.modes;
  const dayNightChoices: Choice<DayNightMode>[] = DAY_NIGHT_MODES.map((mode) => ({
    value: mode,
    ...dayNightModes[mode],
  }));
  const dayNight = select(
    options.dayNight.label,
    dayNightChoices,
    (dayNight) => options.onChange({ dayNight }),
    'advanced',
  );

  const inWindow = options.everyRuleInWindow === true;
  const basicElements = [...mapElements, ...fogOfWar.elements, ...alliedVision.elements, ...peaceElements];

  /** The advanced rules as `rules` holds them, each flagged when the standard game plays it otherwise; a
   *  rule kept at the world's own reads standard. */
  function advancedRead(
    rules: GameRules,
    settings: FogSettings | null,
  ): Record<Exclude<WindowRuleName, CustomRuleName>, RuleRead> & {
    readonly weatherMode: WeatherMode;
    readonly dayNightMode: DayNightMode;
  } {
    const weatherMode = rules.weather ?? STANDARD_ADVANCED.weather;
    const dayNightMode = rules.dayNight ?? STANDARD_ADVANCED.dayNight;
    return {
      weatherMode,
      dayNightMode,
      fogOfWar: {
        changed: inWindow && settings?.fogOfWar === false,
        label: options.fogOfWar.label,
        choice: options.fogOfWar.off,
      },
      alliedVision: { changed: inWindow && rules.alliedVision === true, label: options.alliedVision.label },
      progression: {
        changed: rules.progression === false,
        label: options.progression.label,
        choice: options.progression.off,
      },
      needs: { changed: rules.needs === false, label: options.needs.label, choice: options.needs.off },
      papers: { changed: rules.papers === false, label: options.papers.label, choice: options.papers.off },
      storage: {
        changed: rules.storageCapacity !== null,
        label: options.storage.label,
        choice: storage.label(rules.storageCapacity),
      },
      basicYield: {
        changed: rules.basicYield !== null,
        label: options.basicYield.label,
        choice: basicYield.label(rules.basicYield),
      },
      oreYield: {
        changed: rules.oreYield !== standardOreYield(),
        label: options.oreYield.label,
        choice: oreYield.label(rules.oreYield),
      },
      weather: {
        changed: weatherMode !== STANDARD_ADVANCED.weather,
        label: options.weather.label,
        choice: weatherModes[weatherMode].label,
      },
      dayNight: {
        changed: dayNightMode !== STANDARD_ADVANCED.dayNight,
        label: options.dayNight.label,
        choice: dayNightModes[dayNightMode].label,
      },
    };
  }

  type CustomControls = NonNullable<typeof custom>;
  /** What the summary and the reset read of a strip rule's control, whatever its values. */
  type StripControl = {
    readonly state: { claim(id: string): boolean };
    id(value: number | null): string;
    label(value: number | null): string;
    update(id: string, disabled: boolean, changed: boolean): void;
  };
  /** Shows `rules` on the custom controls and reads each one as the summary names it. */
  function customUpdate(
    controls: CustomControls,
    rules: GameRules,
    disabled: boolean,
  ): Partial<Record<CustomRuleName, RuleRead>> {
    const texts = options.custom;
    if (texts === undefined) return {};
    const percent = (rule: PercentRuleName): RuleRead => {
      controls[rule].update(rules[rule], disabled);
      return {
        changed: rules[rule] !== null,
        label: texts[rule].label,
        choice: controls.percentLabel(rules[rule] ?? STANDARD_PERCENT),
      };
    };
    const strip = (rule: StripRuleName): RuleRead => {
      const value = rules[rule];
      const control: StripControl = controls[rule];
      control.update(control.id(value), disabled, value !== null);
      return { changed: value !== null, label: texts[rule].label, choice: control.label(value) };
    };
    controls.populationLimit.update(rules.populationLimit, disabled);
    // A rule that plays no part while another is off greys out and keeps its value.
    setInert(controls.needsRate.elements, rules.needs === false);
    setInert(controls.learningSlowdown.elements, rules.progression === false);
    return {
      learningSlowdown: strip('learningSlowdown'),
      needsRate: percent('needsRate'),
      populationLimit: {
        changed: rules.populationLimit !== null,
        label: texts.populationLimit.label,
        choice: controls.populationLimit.label(rules.populationLimit),
      },
      childFood: strip('childFood'),
      childGrowth: strip('childGrowth'),
      buildingCost: strip('buildingCost'),
      productionCost: strip('productionCost'),
      workSlowdown: strip('workSlowdown'),
      aiDamage: percent('aiDamage'),
      playerDamage: percent('playerDamage'),
      aiHitpoints: percent('aiHitpoints'),
      playerHitpoints: percent('playerHitpoints'),
      buildingHitpoints: percent('buildingHitpoints'),
    };
  }

  /** The custom rules' share of a change to `target`: the rules it sets otherwise than requested. */
  function customRequest(controls: CustomControls, target: CustomSessionRules): Partial<GameRules> {
    const change: { -readonly [K in CustomRuleName]?: CustomSessionRules[K] } = {};
    const take = <K extends CustomRuleName>(rule: K, claimed: boolean): void => {
      if (claimed) change[rule] = target[rule];
    };
    for (const rule of PERCENT_RULES) take(rule, controls[rule].state.claim(target[rule]));
    for (const rule of STRIP_RULES) {
      const control: StripControl = controls[rule];
      take(rule, control.state.claim(control.id(target[rule])));
    }
    take('populationLimit', controls.populationLimit.state.claim(target.populationLimit));
    return change;
  }

  const text = options.advanced;
  const rulesOf = (elements: readonly { readonly elements: readonly HTMLElement[] }[]): HTMLElement[] =>
    elements.flatMap((rule) => rule.elements);
  const basicGroup: WindowGroup = {
    title: text.rulesGroup,
    rows: basicElements,
    rules: ['fogOfWar', 'alliedVision'],
  };
  const groups: readonly WindowGroup[] =
    custom === null
      ? [
          {
            title: text.rulesGroup,
            rows: [...(inWindow ? basicElements : []), ...rulesOf([progression, needs, storage, papers])],
            rules: ['fogOfWar', 'alliedVision', 'progression', 'needs', 'storage', 'papers'],
          },
          {
            title: text.resourcesGroup,
            rows: rulesOf([basicYield, oreYield]),
            rules: ['basicYield', 'oreYield'],
          },
          { title: text.worldGroup, rows: rulesOf([weather, dayNight]), rules: ['weather', 'dayNight'] },
        ]
      : [
          ...(inWindow ? [basicGroup] : []),
          {
            title: text.settlersGroup,
            rows: rulesOf([progression, custom.learningSlowdown, needs, custom.needsRate]),
            rules: ['progression', 'learningSlowdown', 'needs', 'needsRate'],
          },
          {
            title: text.familiesGroup,
            rows: rulesOf([custom.populationLimit, custom.childFood, custom.childGrowth]),
            rules: ['populationLimit', 'childFood', 'childGrowth'],
          },
          {
            title: text.economyGroup,
            rows: rulesOf([custom.buildingCost, custom.productionCost, custom.workSlowdown, storage, papers]),
            rules: ['buildingCost', 'productionCost', 'workSlowdown', 'storage', 'papers'],
          },
          {
            title: text.combatGroup,
            rows: rulesOf([
              custom.aiDamage,
              custom.playerDamage,
              custom.aiHitpoints,
              custom.playerHitpoints,
              custom.buildingHitpoints,
            ]),
            rules: ['aiDamage', 'playerDamage', 'aiHitpoints', 'playerHitpoints', 'buildingHitpoints'],
          },
          {
            title: text.worldGroup,
            rows: rulesOf([basicYield, oreYield, weather, dayNight]),
            rules: ['basicYield', 'oreYield', 'weather', 'dayNight'],
          },
        ];

  /** Every advanced rule back to the standard game, in one change. A rule kept at the map's own
   *  already plays as the map meant; only one switched off, or being switched off, goes back. */
  function restoreStandard(): void {
    const standard = STANDARD_ADVANCED;
    const restores = (rule: typeof progression): boolean =>
      rule.state.pending() === false && rule.state.claim(true);
    const change: Partial<GameRules> = {
      ...(inWindow && fogOfWar.state.claim(true) ? { fog: fog.request({ fogOfWar: true }) } : {}),
      ...(inWindow && alliedVision.state.claim(false) ? { alliedVision: false } : {}),
      ...(restores(progression) ? { progression: standard.progression } : {}),
      ...(restores(needs) ? { needs: standard.needs } : {}),
      ...(papers.state.claim(standard.papers) ? { papers: standard.papers } : {}),
      ...(storage.state.claim(factorChoiceId(standard.storageCapacity))
        ? { storageCapacity: standard.storageCapacity }
        : {}),
      ...(basicYield.state.claim(factorChoiceId(standard.basicYield))
        ? { basicYield: standard.basicYield }
        : {}),
      ...(oreYield.state.claim(factorChoiceId(standardOreYield())) ? { oreYield: standardOreYield() } : {}),
      ...(weather.state.claim(standard.weather) ? { weather: standard.weather } : {}),
      ...(dayNight.state.claim(standard.dayNight) ? { dayNight: standard.dayNight } : {}),
      ...(custom === null ? {} : customRequest(custom, STANDARD_CUSTOM_RULES)),
    };
    if (Object.keys(change).length > 0) options.onChange(change);
  }

  /** The rules the window last showed, which a preset is saved from and compared with, and whether and
   *  why they could not be changed. */
  let shown: GameRules | null = null;
  let frozen = false;
  let why = '';

  /** The rules `preset` plays on this screen: its map's own rule where the screen offers one, else the
   *  standard game's, and its ore richness as the played map counts it. */
  function presetPlays(preset: PresetRules) {
    const mapOwn = (value: boolean | null, standard: boolean): boolean | null =>
      value === null && inherited === undefined ? standard : value;
    const ore = preset.oreYield;
    return {
      ...preset,
      progression: mapOwn(preset.progression, STANDARD_ADVANCED.progression),
      needs: mapOwn(preset.needs, STANDARD_ADVANCED.needs),
      oreYield: ore === 'standard' ? standardOreYield() : ore === 'authored' ? null : ore,
    };
  }

  /** The window's rules as a preset holds them; ore at the map's standard keeps following the map. */
  function presetOf(rules: GameRules): PresetRules {
    return {
      ...customRulesOf(rules),
      progression: rules.progression,
      needs: rules.needs,
      papers: rules.papers !== false,
      storageCapacity: rules.storageCapacity,
      basicYield: rules.basicYield,
      oreYield: rules.oreYield === standardOreYield() ? 'standard' : (rules.oreYield ?? 'authored'),
      weather: rules.weather ?? STANDARD_ADVANCED.weather,
      dayNight: rules.dayNight ?? STANDARD_ADVANCED.dayNight,
    };
  }

  const presetText = options.presets;
  const presets =
    custom === null || presetText === undefined
      ? null
      : presetBar({
          text: presetText,
          store: presetStore,
          current: () => (shown === null ? STANDARD_PRESET_RULES : presetOf(shown)),
          shows(preset) {
            if (shown === null) return false;
            const plays = presetPlays(preset);
            const now = presetPlays(presetOf(shown));
            return PRESET_RULE_NAMES.every((rule) => plays[rule] === now[rule]);
          },
          applyStandard: restoreStandard,
          saved: () => {
            if (shown !== null) update(shown, frozen, why);
          },
          apply(preset) {
            const plays = presetPlays(preset);
            const change: Partial<GameRules> = {
              ...(progression.state.claim(plays.progression) ? { progression: plays.progression } : {}),
              ...(needs.state.claim(plays.needs) ? { needs: plays.needs } : {}),
              ...(papers.state.claim(plays.papers) ? { papers: plays.papers } : {}),
              ...(storage.state.claim(factorChoiceId(plays.storageCapacity))
                ? { storageCapacity: plays.storageCapacity }
                : {}),
              ...(basicYield.state.claim(factorChoiceId(plays.basicYield))
                ? { basicYield: plays.basicYield }
                : {}),
              ...(oreYield.state.claim(factorChoiceId(plays.oreYield)) ? { oreYield: plays.oreYield } : {}),
              ...(weather.state.claim(plays.weather) ? { weather: plays.weather } : {}),
              ...(dayNight.state.claim(plays.dayNight) ? { dayNight: plays.dayNight } : {}),
              ...customRequest(custom, plays),
            };
            if (Object.keys(change).length > 0) options.onChange(change);
          },
        });

  const advanced = advancedSettings({
    text,
    groups,
    layout: custom === null ? 'column' : 'tabs',
    // The presets' standard game stands in for the reset.
    ...(presets === null ? { reset: restoreStandard } : { toolbar: presets.root }),
  });

  return {
    /** The card's rows: the map, fog of war, the allies' shared map and the peace; none while the window
     *  holds them. */
    basicElements: inWindow ? [] : basicElements,
    /** The advanced entry: its button and the line naming what differs from the standard game. */
    advancedElements: advanced.elements,
    update,
    /** The room refused the last settings change; drop what the fog pair composed on top of it. */
    rejected: fog.reject,
    dispose: advanced.dispose,
  };

  /** `note` says, while `disabled`, why nothing here can be changed. */
  function update(rules: GameRules, disabled: boolean, note = ''): void {
    const settings = fog.show(rules.fog);
    map?.update(shownMapOf(rules.fog, settings), disabled);
    fogOfWar.update(settings?.fogOfWar ?? null, disabled);
    alliedVision.update(rules.alliedVision, disabled);
    peace?.update(peaceChoiceId(rules.peace), disabled);
    const { weatherMode, dayNightMode, ...read } = advancedRead(rules, settings);
    progression.update(rules.progression, disabled, read.progression.changed);
    needs.update(rules.needs, disabled, read.needs.changed);
    papers.update(rules.papers !== false, disabled, read.papers.changed);
    storage.update(factorChoiceId(rules.storageCapacity), disabled, read.storage.changed);
    basicYield.update(factorChoiceId(rules.basicYield), disabled, read.basicYield.changed);
    oreYield.update(factorChoiceId(rules.oreYield), disabled, read.oreYield.changed);
    weather.update(weatherMode, disabled, undefined, read.weather.changed);
    dayNight.update(dayNightMode, disabled, undefined, read.dayNight.changed);
    const reads: Partial<Record<WindowRuleName, RuleRead>> = {
      ...read,
      ...(custom === null ? {} : customUpdate(custom, rules, disabled)),
    };
    const changedIn = (group: WindowGroup): RuleRead[] =>
      group.rules.flatMap((rule) => {
        const ruleRead = reads[rule];
        return ruleRead?.changed === true ? [ruleRead] : [];
      });
    const changes = groups
      .flatMap(changedIn)
      .map((rule) => (rule.choice === undefined ? rule.label : `${rule.label}: ${rule.choice}`));
    shown = rules;
    frozen = disabled;
    why = note;
    const preset = presets?.update(changes.length === 0, disabled) ?? null;
    advanced.update({
      changes,
      groupChanges: groups.map((group) => changedIn(group).length),
      frozen: disabled,
      why: note,
      resettable: changes.length > 0,
      ...(preset === null || presetText === undefined
        ? {}
        : { summary: formatMessage(presetText.summary, { name: preset }) }),
    });
  }
}

/** The hovered or focused segment's detail in the shared menu bubble, else the rule's: the segment
 *  strip clips its own overflow, so the row hosts it. */
function detailTipRow(
  label: HTMLElement,
  segments: HTMLElement,
  choices: readonly RuleText[],
  ruleDetail: string | undefined,
): HTMLDivElement {
  const host = document.createElement('div');
  host.className = 'main-menu__lobby-option-row main-menu__lobby-map-field main-menu__tip-host';
  host.append(label, segments);
  const buttons = [...segments.querySelectorAll('button')];
  const tip = (detail: string | undefined): void => {
    if (detail === undefined) delete host.dataset.tip;
    else host.dataset.tip = detail;
  };
  const show = (event: Event): void => {
    const index = event.target instanceof HTMLButtonElement ? buttons.indexOf(event.target) : -1;
    tip((index === -1 ? undefined : choices[index]?.detail) ?? ruleDetail);
  };
  const hide = (): void => tip(ruleDetail);
  tip(ruleDetail);
  host.addEventListener('mouseover', show);
  host.addEventListener('focusin', show);
  host.addEventListener('mouseleave', hide);
  host.addEventListener('focusout', hide);
  return host;
}
