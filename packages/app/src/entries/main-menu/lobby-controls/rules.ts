import {
  PRESET_RULE_NAMES,
  type PresetRules,
  presetOfRules,
  STANDARD_PRESET_RULES,
} from '@open-northland/client-shell/match-rules/presets';
import { formatMessage } from '@open-northland/i18n';
import {
  BUILDING_COST_FACTORS,
  CHILD_FOOD_CHOICES,
  CHILD_GROWTH_PERCENTS,
  CUSTOM_RULE_NAMES,
  type CustomRuleName,
  type CustomSessionRules,
  DAY_NIGHT_MODES,
  type DayNightMode,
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
  type SessionRules,
  STANDARD_CHILD_FOOD_UNITS,
  STORAGE_CAPACITY_FACTORS,
  WEATHER_MODES,
  type WeatherMode,
  WORK_SLOWDOWN_FACTORS,
} from '@open-northland/lockstep';
import {
  ADVANCED_RULE_GROUPS,
  type AdvancedRuleName,
  childFoodLabel,
  childGrowthLabel,
  isMapMode,
  MAP_MODES,
  type MapModeName,
  type MatchRuleName,
  type MatchRuleTexts,
  type PercentRuleText,
  peaceLabel,
  percentLabel,
  populationLimitLabel,
  type RuleGroupName,
  type RuleReading,
  readMatchRules,
  type ShownMap,
  STANDARD_PERCENT,
  shownMapOf,
} from '../../../view/match-rules/readout.js';
import { type AdvancedText, advancedSettings } from './advanced.js';
import { limitField, percentSlider } from './number-rules.js';
import { type PresetText, presetBar, presetStore } from './presets.js';
import {
  type Choice,
  controlRow,
  factorRule,
  type RuleRowLook,
  ruleRows,
  segmentedRule,
  setInert,
  stripRule,
} from './rule-rows.js';
import { fogRuleComposer, ruleChoiceState } from './rules-state.js';

export interface GameRuleControlOptions extends MatchRuleTexts, RuleRowLook {
  /** The ore richness this screen counts as the standard game, read at each change; absent counts the
   *  authored stock. */
  readonly standardOreYield?: () => ResourceYieldFactor | null;
  /** Holds the card's rules in the window too, first under the game rules, for a screen that shows only
   *  the entry. Its summary and the standard preset then cover them, with fog of war and the allies'
   *  shared map on as the standard. */
  readonly everyRuleInWindow?: boolean;
  /** The words of the player's presets, which hold every advanced rule. */
  readonly presets: PresetText & {
    /** The entry's summary while one of the player's presets holds the rules, with `{name}`. */
    readonly summary: string;
  };
  readonly advanced: AdvancedText;
  readonly onChange: (change: Partial<SessionRules>) => void;
}
/** A preset's rules as a screen plays them, the ore richness at the played map's. */
interface PlayedRules extends Omit<PresetRules, 'oreYield'> {
  readonly oreYield: ResourceYieldFactor | null;
}

/** The custom rules a slider holds. */
type PercentRuleName =
  | 'aiDamage'
  | 'playerDamage'
  | 'buildingHitpoints'
  | 'aiHitpoints'
  | 'playerHitpoints'
  | 'needsRate';

/** What the update and a change read of a custom rule's control. */
interface CustomControl<K extends CustomRuleName> {
  readonly elements: readonly HTMLElement[];
  update(value: CustomSessionRules[K], disabled: boolean, changed: boolean): void;
  /** Takes `value` as requested without sending it; false when it is no new request. */
  claim(value: CustomSessionRules[K]): boolean;
}

/** Every custom rule's control. */
type CustomControls = { readonly [K in CustomRuleName]: CustomControl<K> };

const isCustomRule = (rule: AdvancedRuleName): rule is CustomRuleName =>
  CUSTOM_RULE_NAMES.some((name) => name === rule);

/** One group of the advanced window: its rows and the rules whose changes it counts. */
interface WindowGroup {
  readonly title: string;
  readonly rows: readonly HTMLElement[];
  readonly rules: readonly MatchRuleName[];
}

/** The population limit the switch starts at when it is turned on. */
const FIRST_POPULATION_LIMIT = 200;

/** The peace choice's id for no peace; a length's id is its minutes. */
const NO_PEACE = 'off';

const peaceChoiceId = (peace: PeaceMinutes | null): string => (peace === null ? NO_PEACE : String(peace));

/**
 * The match rules as the card shows them: the settings every match sets, then the advanced entry,
 * whose window holds the rules most games keep standard.
 */
export function gameRuleControls(options: GameRuleControlOptions) {
  const inherited = options.inheritedLabel;
  const { select, booleanRule } = ruleRows(options);
  /** A percent rule: a slider from its least to its most percent, the standard at null. */
  function percentRule(
    rule: PercentRuleName,
    text: PercentRuleText,
    range: { readonly least: number; readonly most: number },
    labelOf: (percent: number) => string,
  ) {
    const state = ruleChoiceState<number | null>(
      (value) => offersCustomRule(rule, value),
      (value) => options.onChange({ [rule]: value }),
    );
    const slider = percentSlider(text.label, { ...range, step: RULE_PERCENT_STEP }, labelOf, (percent) =>
      state.request(percent === STANDARD_PERCENT ? null : percent),
    );
    const { row, show } = controlRow(text, slider.root);
    return {
      elements: [row],
      claim: state.claim,
      update(value: number | null, disabled: boolean, changed: boolean): void {
        state.update(value, disabled);
        slider.update(value ?? STANDARD_PERCENT, disabled);
        show(labelOf(value ?? STANDARD_PERCENT), changed);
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
        label: peaceLabel(text, minutes),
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
    const percentOf = (percent: number): string => percentLabel(text, percent);
    const percent = (rule: PercentRuleName, range: keyof typeof PERCENT_RULE_RANGES) =>
      percentRule(rule, text[rule], PERCENT_RULE_RANGES[range], percentOf);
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
        claim: state.claim,
        update(value: number | null, disabled: boolean, changed: boolean): void {
          state.update(value, disabled);
          field.update(value, disabled);
          show(populationLimitLabel(limit, value), changed);
        },
      };
    })();
    const lootSwitch = (rule: 'aiLoot' | 'playerLoot'): CustomControl<typeof rule> => {
      const control = booleanRule(
        text[rule],
        false,
        (value) => options.onChange({ [rule]: value === false ? false : null }),
        'advanced',
      );
      return {
        elements: control.elements,
        claim: (value) => control.state.claim(value !== false),
        update(value, disabled, changed): void {
          control.update(value !== false, disabled, changed);
        },
      };
    };
    return {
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
        childFoodLabel,
        (childFood) => options.onChange({ childFood }),
      ),
      childGrowth: stripRule(
        text.childGrowth,
        CHILD_GROWTH_PERCENTS,
        STANDARD_PERCENT,
        (percent) => childGrowthLabel(text.childGrowth, percent),
        (childGrowth) => options.onChange({ childGrowth }),
      ),
      populationLimit,
      aiLoot: lootSwitch('aiLoot'),
      playerLoot: lootSwitch('playerLoot'),
    } satisfies CustomControls;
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

  /** Shows `rules` on the custom controls as `reads` reads them; a rule that plays no part while
   *  another is off greys out and keeps its value. */
  function customUpdate(
    controls: CustomControls,
    rules: SessionRules,
    reads: Partial<Record<MatchRuleName, RuleReading>>,
    disabled: boolean,
  ): void {
    const show = <K extends CustomRuleName>(rule: K): void => {
      const control: CustomControl<K> = controls[rule];
      control.update(rules[rule], disabled, reads[rule]?.changed === true);
      setInert(control.elements, reads[rule]?.inactive === true);
    };
    for (const rule of CUSTOM_RULE_NAMES) show(rule);
  }

  /** The custom rules' share of a change to `target`: the rules it sets otherwise than requested. */
  function customRequest(controls: CustomControls, target: CustomSessionRules): Partial<SessionRules> {
    const change: { -readonly [K in CustomRuleName]?: CustomSessionRules[K] } = {};
    const take = <K extends CustomRuleName>(rule: K): void => {
      const control: CustomControl<K> = controls[rule];
      if (control.claim(target[rule])) change[rule] = target[rule];
    };
    for (const rule of CUSTOM_RULE_NAMES) take(rule);
    return change;
  }

  const text = options.advanced;
  const groupTitles: Readonly<Record<RuleGroupName, string>> = {
    settlers: text.settlersGroup,
    families: text.familiesGroup,
    economy: text.economyGroup,
    combat: text.combatGroup,
    world: text.worldGroup,
  };
  /** The window's tabs, each with the rows of its rules. */
  function tabGroups(controls: CustomControls): WindowGroup[] {
    const rows: Readonly<Record<Exclude<AdvancedRuleName, CustomRuleName>, readonly HTMLElement[]>> = {
      progression: progression.elements,
      needs: needs.elements,
      papers: papers.elements,
      storage: storage.elements,
      basicYield: basicYield.elements,
      oreYield: oreYield.elements,
      weather: weather.elements,
      dayNight: dayNight.elements,
    };
    const rowsOf = (rule: AdvancedRuleName): readonly HTMLElement[] =>
      isCustomRule(rule) ? controls[rule].elements : rows[rule];
    return ADVANCED_RULE_GROUPS.map((group) => ({
      title: groupTitles[group.name],
      rows: group.rules.flatMap(rowsOf),
      rules: group.rules,
    }));
  }
  const basicGroup: WindowGroup = {
    title: text.rulesGroup,
    rows: basicElements,
    rules: ['fogOfWar', 'alliedVision'],
  };
  const groups: readonly WindowGroup[] = [...(inWindow ? [basicGroup] : []), ...tabGroups(custom)];

  /** The advanced rules as `plays` sets them, those whose controls take a new request: `claimSwitch`
   *  takes the progression and needs switches' share. */
  function claimRules(
    plays: PlayedRules,
    claimSwitch: (rule: typeof progression, value: boolean | null) => boolean,
  ): Partial<SessionRules> {
    return {
      ...(claimSwitch(progression, plays.progression) ? { progression: plays.progression } : {}),
      ...(claimSwitch(needs, plays.needs) ? { needs: plays.needs } : {}),
      ...(papers.state.claim(plays.papers) ? { papers: plays.papers } : {}),
      ...(storage.claim(plays.storageCapacity) ? { storageCapacity: plays.storageCapacity } : {}),
      ...(basicYield.claim(plays.basicYield) ? { basicYield: plays.basicYield } : {}),
      ...(oreYield.claim(plays.oreYield) ? { oreYield: plays.oreYield } : {}),
      ...(weather.state.claim(plays.weather) ? { weather: plays.weather } : {}),
      ...(dayNight.state.claim(plays.dayNight) ? { dayNight: plays.dayNight } : {}),
      ...customRequest(custom, plays),
    };
  }

  /** Sends `change` unless it changes nothing. */
  function send(change: Partial<SessionRules>): void {
    if (Object.keys(change).length > 0) options.onChange(change);
  }

  /** Every advanced rule back to the standard game, in one change. A rule kept at the map's own
   *  already plays as the map meant; only one switched off, or being switched off, goes back. */
  function restoreStandard(): void {
    const restores = (rule: typeof progression, value: boolean | null): boolean =>
      rule.state.pending() === false && rule.state.claim(value);
    send({
      ...(inWindow && fogOfWar.state.claim(true) ? { fog: fog.request({ fogOfWar: true }) } : {}),
      ...(inWindow && alliedVision.state.claim(true) ? { alliedVision: true } : {}),
      ...claimRules(presetPlays(STANDARD_PRESET_RULES), restores),
    });
  }

  /** The rules the window last showed, which a preset is saved from and compared with, and whether and
   *  why they could not be changed. */
  let shown: SessionRules | null = null;
  let frozen = false;
  let why = '';

  /** The rules `preset` plays on this screen: its map's own rule where the screen offers one, else the
   *  standard game's, and its ore richness as the played map counts it. */
  function presetPlays(preset: PresetRules): PlayedRules {
    const mapOwn = (value: boolean | null, standard: boolean): boolean | null =>
      value === null && inherited === undefined ? standard : value;
    const ore = preset.oreYield;
    return {
      ...preset,
      progression: mapOwn(preset.progression, STANDARD_PRESET_RULES.progression),
      needs: mapOwn(preset.needs, STANDARD_PRESET_RULES.needs),
      oreYield: ore === 'standard' ? standardOreYield() : ore === 'authored' ? null : ore,
    };
  }

  /** The window's rules as a preset holds them; ore at the map's standard keeps following the map. */
  const presetOf = (rules: SessionRules): PresetRules => presetOfRules(rules, standardOreYield());

  const presets = presetBar({
    text: options.presets,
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
    apply: (preset) => send(claimRules(presetPlays(preset), (rule, value) => rule.state.claim(value))),
  });

  const advanced = advancedSettings({
    text,
    groups,
    toolbar: presets.root,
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
    dispose(): void {
      presets.dispose();
      advanced.dispose();
    },
  };

  /** `note` says, while `disabled`, why nothing here can be changed. */
  function update(rules: SessionRules, disabled: boolean, note = ''): void {
    const settings = fog.show(rules.fog);
    map?.update(shownMapOf(rules.fog), disabled);
    fogOfWar.update(settings?.fogOfWar ?? null, disabled);
    alliedVision.update(rules.alliedVision, disabled);
    peace?.update(peaceChoiceId(rules.peace), disabled);
    const reads = readMatchRules(rules, standardOreYield(), options);
    const changed = (rule: MatchRuleName): boolean => reads[rule]?.changed === true;
    progression.update(rules.progression, disabled, changed('progression'));
    needs.update(rules.needs, disabled, changed('needs'));
    papers.update(rules.papers !== false, disabled, changed('papers'));
    storage.update(rules.storageCapacity, disabled, changed('storage'));
    basicYield.update(rules.basicYield, disabled, changed('basicYield'));
    oreYield.update(rules.oreYield, disabled, changed('oreYield'));
    weather.update(rules.weather ?? STANDARD_PRESET_RULES.weather, disabled, undefined, changed('weather'));
    dayNight.update(
      rules.dayNight ?? STANDARD_PRESET_RULES.dayNight,
      disabled,
      undefined,
      changed('dayNight'),
    );
    customUpdate(custom, rules, reads, disabled);
    const changedIn = (group: WindowGroup): RuleReading[] =>
      group.rules.flatMap((rule) => {
        const reading = reads[rule];
        return reading?.changed === true ? [reading] : [];
      });
    const changes = groups.flatMap(changedIn).map((reading) => reading.line);
    shown = rules;
    frozen = disabled;
    why = note;
    // A preset holds only the advanced rules, so its name does not cover a changed basic rule.
    const basicGroupChanged = inWindow && changedIn(basicGroup).length > 0;
    const preset = presets.update(changes.length === 0, disabled);
    advanced.update({
      changes,
      groupChanges: groups.map((group) => changedIn(group).length),
      frozen: disabled,
      why: note,
      ...(preset === null || basicGroupChanged
        ? {}
        : { summary: formatMessage(options.presets.summary, { name: preset }) }),
    });
  }
}
