import { STANDARD_PRESET_RULES } from '@open-northland/client-shell/match-rules/presets';
import { describe, expect, it } from 'vitest';
import {
  decodeSharedRules,
  encodeSharedRules,
  SHARED_RULES_MARKER,
  SHARED_RULES_VERSION,
} from '../../../src/view/match-rules/share.js';

/** A setup touching every kind of rule: a custom factor and percent, a map's own switch, a switch
 *  off, a storage and yield factor, ore at the authored stock, the weather and the day. */
const SETUP = {
  ...STANDARD_PRESET_RULES,
  buildingCost: 3,
  aiDamage: 150,
  populationLimit: 250,
  progression: null,
  needs: false,
  papers: false,
  storageCapacity: 2,
  basicYield: 5,
  oreYield: 'authored',
  weather: 'winter',
  dayNight: 'off',
} as const;

const shared = (rules: Readonly<Record<string, unknown>>, version: unknown = SHARED_RULES_VERSION): string =>
  JSON.stringify({ [SHARED_RULES_MARKER]: version, rules });

describe('the shared rules text', () => {
  it('reads back every rule it was written from, on one line', () => {
    const text = encodeSharedRules(SETUP);
    expect(text).not.toContain('\n');
    expect(decodeSharedRules(text)).toEqual({ ok: true, rules: SETUP });
  });

  it('writes only the rules the standard game plays otherwise', () => {
    expect(encodeSharedRules(STANDARD_PRESET_RULES)).toBe(shared({}));
    expect(encodeSharedRules({ ...STANDARD_PRESET_RULES, needs: false, buildingCost: 2 })).toBe(
      shared({ buildingCost: 2, needs: false }),
    );
    expect(decodeSharedRules(shared({}))).toEqual({ ok: true, rules: STANDARD_PRESET_RULES });
  });

  it('reads past whitespace and the backticks a chat wraps code in', () => {
    const text = encodeSharedRules(SETUP);
    for (const wrapped of [
      `  ${text}\n`,
      `\`${text}\``,
      `\`\`\`${text}\`\`\``,
      `\`\`\`json\n${text}\n\`\`\`\n`,
    ])
      expect(decodeSharedRules(wrapped)).toEqual({ ok: true, rules: SETUP });
  });

  it('refuses the whole text over anything it does not offer', () => {
    const refusal = (text: string) => {
      const read = decodeSharedRules(text);
      return read.ok ? null : read.refusal;
    };
    expect(refusal('hello')).toBe('notRules');
    expect(refusal('[1]')).toBe('notRules');
    expect(refusal(JSON.stringify({ rules: { needs: false } }))).toBe('notRules');
    expect(refusal(JSON.stringify({ [SHARED_RULES_MARKER]: SHARED_RULES_VERSION }))).toBe('notRules');
    expect(refusal(JSON.stringify({ [SHARED_RULES_MARKER]: SHARED_RULES_VERSION, rules: {}, fog: 1 }))).toBe(
      'notRules',
    );
    expect(refusal(shared({ needs: false }, SHARED_RULES_VERSION + 1))).toBe('version');
    // An unknown rule, a value off a strip's steps or a slider's, or past a range: a valid rule beside
    // it does not apply alone.
    expect(refusal(shared({ needs: false, storm: true }))).toBe('rule');
    expect(refusal(shared({ needs: false, buildingCost: 4 }))).toBe('rule');
    expect(refusal(shared({ aiDamage: 155 }))).toBe('rule');
    expect(refusal(shared({ populationLimit: 100000 }))).toBe('rule');
    expect(refusal(shared({ papers: null }))).toBe('rule');
    expect(refusal(shared({ weather: 'storm' }))).toBe('rule');
  });
});
