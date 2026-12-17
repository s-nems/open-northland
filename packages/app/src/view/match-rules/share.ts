import {
  isRecord,
  offersPresetRule,
  PRESET_RULE_NAMES,
  type PresetRules,
  STANDARD_PRESET_RULES,
} from '@open-northland/client-shell/match-rules/presets';

/** The key that marks a text as shared match rules; its value is the document's version. */
export const SHARED_RULES_MARKER = 'openNorthlandRules';

/** The layout of a shared rules text; a text of any other version is refused whole. */
export const SHARED_RULES_VERSION = 1;

const RULES_KEY = 'rules';

/** Why a text was refused: it holds no shared rules, holds another version's, or names a rule or a
 *  value this build does not offer. */
export type SharedRulesRefusal = 'notRules' | 'version' | 'rule';

export type SharedRulesRead =
  | { readonly ok: true; readonly rules: PresetRules }
  | { readonly ok: false; readonly refusal: SharedRulesRefusal };

/** Backticks a chat wraps code in, a fence's optional language tag included. */
const CODE_WRAP = /^(`+)(?:json\b)?\s*([\s\S]*?)\s*\1$/i;

/**
 * `rules` as one line of JSON a player can send in a chat: the marker with the version, and only the
 * rules the standard game plays otherwise, so the standard game is the marker alone.
 */
export function encodeSharedRules(rules: PresetRules): string {
  const changed = Object.fromEntries(
    PRESET_RULE_NAMES.flatMap((rule) =>
      rules[rule] === STANDARD_PRESET_RULES[rule] ? [] : [[rule, rules[rule]]],
    ),
  );
  return JSON.stringify({ [SHARED_RULES_MARKER]: SHARED_RULES_VERSION, [RULES_KEY]: changed });
}

/** The rules a shared text names, every one it leaves out at the standard game's. Surrounding
 *  whitespace and a chat's code backticks are read past; anything else this build does not offer
 *  refuses the whole text. */
export function decodeSharedRules(text: string): SharedRulesRead {
  const trimmed = text.trim();
  const body = CODE_WRAP.exec(trimmed)?.[2] ?? trimmed;
  let document: unknown;
  try {
    document = JSON.parse(body);
  } catch {
    return { ok: false, refusal: 'notRules' };
  }
  if (!isRecord(document) || !(SHARED_RULES_MARKER in document)) return { ok: false, refusal: 'notRules' };
  if (document[SHARED_RULES_MARKER] !== SHARED_RULES_VERSION) return { ok: false, refusal: 'version' };
  const raw = document[RULES_KEY];
  const extra = Object.keys(document).some((key) => key !== SHARED_RULES_MARKER && key !== RULES_KEY);
  if (!isRecord(raw) || extra) return { ok: false, refusal: 'notRules' };
  const rules: { -readonly [K in keyof PresetRules]: PresetRules[K] } = { ...STANDARD_PRESET_RULES };
  const take = <K extends keyof PresetRules>(rule: K): boolean => {
    if (!Object.hasOwn(raw, rule)) return true;
    const value = raw[rule];
    if (!offersPresetRule(rule, value)) return false;
    rules[rule] = value;
    return true;
  };
  const named = Object.keys(raw);
  const known = named.every((name) => PRESET_RULE_NAMES.some((rule) => rule === name));
  if (!known || !PRESET_RULE_NAMES.every((rule) => take(rule))) return { ok: false, refusal: 'rule' };
  return { ok: true, rules };
}
