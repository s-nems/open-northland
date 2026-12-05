import { describe, expect, it } from 'vitest';
import {
  NO_RULE_PRESETS,
  PRESET_RULE_NAMES,
  parseRulePresets,
  RULE_PRESET_NAME_LENGTH,
  RULE_PRESETS_VERSION,
  STANDARD_PRESET_RULES,
} from '../../../src/view/match-rules/presets.js';
import { parseStoredSettings } from '../../../src/view/settings/store.js';

const QUICK_GAME = {
  name: 'Quick game',
  rules: {
    ...STANDARD_PRESET_RULES,
    buildingCost: 2,
    needs: false,
    progression: null,
    oreYield: 'authored',
    weather: 'winter',
  },
} as const;

describe('the stored match presets', () => {
  it('names every rule a preset holds once', () => {
    expect([...PRESET_RULE_NAMES].sort()).toEqual(Object.keys(STANDARD_PRESET_RULES).sort());
  });

  it('reads its own version back slot by slot, an empty slot as none', () => {
    const stored = { version: RULE_PRESETS_VERSION, slots: [null, QUICK_GAME] };
    expect(parseRulePresets(JSON.parse(JSON.stringify(stored)))).toEqual({
      version: RULE_PRESETS_VERSION,
      slots: [null, QUICK_GAME, null],
    });
  });

  it('refuses a record of another version or shape as no presets', () => {
    expect(parseRulePresets({ version: RULE_PRESETS_VERSION + 1, slots: [QUICK_GAME] })).toEqual(
      NO_RULE_PRESETS,
    );
    expect(parseRulePresets({ slots: [QUICK_GAME] })).toEqual(NO_RULE_PRESETS);
    expect(parseRulePresets('presets')).toEqual(NO_RULE_PRESETS);
    // The settings store keeps them under its own record, refused the same way.
    const settings = JSON.stringify({
      rulePresets: { version: RULE_PRESETS_VERSION + 1, slots: [QUICK_GAME] },
    });
    expect(parseStoredSettings(settings).rulePresets).toEqual(NO_RULE_PRESETS);
  });

  it('drops a value this build does not offer to the standard game, keeping the rest of the preset', () => {
    const [slot] = parseRulePresets({
      version: RULE_PRESETS_VERSION,
      slots: [
        { name: 'Old', rules: { ...QUICK_GAME.rules, buildingCost: 7, weather: 'storm', aiDamage: 'high' } },
      ],
    }).slots;
    expect(slot?.rules).toEqual({
      ...QUICK_GAME.rules,
      buildingCost: STANDARD_PRESET_RULES.buildingCost,
      weather: STANDARD_PRESET_RULES.weather,
    });
  });

  it('cuts a name to the longest a preset takes and reads a missing one as empty', () => {
    const long = 'Ż'.repeat(RULE_PRESET_NAME_LENGTH + 4);
    const [named, unnamed] = parseRulePresets({
      version: RULE_PRESETS_VERSION,
      slots: [{ name: long, rules: {} }, { rules: {} }],
    }).slots;
    expect(named?.name).toBe('Ż'.repeat(RULE_PRESET_NAME_LENGTH));
    expect(unnamed).toEqual({ name: '', rules: STANDARD_PRESET_RULES });
  });
});
