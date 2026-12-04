import type { RuleVocabulary } from '@open-northland/editor/rules';
import { MASK_BITS } from '@open-northland/map-format';

/** Marks the bits of a mask no trait names, which a sentence prints by the names the JSON holds. Two
 *  private-use characters, which no map text or template holds. */
const UNNAMED_OPEN = '';
const UNNAMED_CLOSE = '';
const UNNAMED_MARKED = new RegExp(`${UNNAMED_OPEN}(\\d+)${UNNAMED_CLOSE}`, 'g');

/** What the format knows of a bit it names no trait for. */
export const UNNAMED_BITS_NOTE = 'no trait name: the game keeps it as written, what it does is not known';

/** `label: {field}` in a template, whose label a sentence writes as the field's JSON key where the two
 *  differ only by British spelling (`behaviour: {behavior}`). */
const SPELT_LABEL = /\b([a-z]+our[a-z]*): \{([a-zA-Z]+)\}/g;

function agentTemplate(text: string): string {
  return text.replace(SPELT_LABEL, (whole, label: string, field: string) =>
    label.replace(/our/g, 'or') === field ? `${field}: {${field}}` : whole,
  );
}

function agentWords(value: unknown): unknown {
  if (typeof value === 'string') return agentTemplate(value);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, agentWords(each)]));
}

const MADE = new WeakMap<RuleVocabulary, RuleVocabulary>();

/** A named rule as a sentence names it: by its name alone, its id following, as no JSON holds a run
 *  number. */
const NAMED_RULE = '{name}';

/** The host's English rule words as the agent reads them: a field's label spelt as its JSON key, a
 *  named rule by its name, and the bits of a mask no trait names marked for {@link unnamedBitsText}.
 *  Made once per vocabulary. */
export function agentVocabulary(vocabulary: RuleVocabulary): RuleVocabulary {
  const made = MADE.get(vocabulary);
  if (made !== undefined) return made;
  // A walk over the host's words keeps their shape; only the strings change.
  const words = agentWords(vocabulary) as RuleVocabulary;
  const agent: RuleVocabulary = {
    ...words,
    values: {
      ...words.values,
      namedRule: NAMED_RULE,
      otherTraits: `${UNNAMED_OPEN}{mask}${UNNAMED_CLOSE}`,
    },
  };
  MADE.set(vocabulary, agent);
  return agent;
}

/** `bit10, bit12`: the names the JSON writes the set bits of `mask` by. */
function bitNames(mask: number): string {
  const names: string[] = [];
  for (let position = 0; position < MASK_BITS; position++)
    if (Math.floor(mask / 2 ** position) % 2 === 1) names.push(`bit${position}`);
  return names.join(', ');
}

/** `text`, a sentence of {@link agentVocabulary}, with each mask's unnamed bits by their JSON names. */
export const unnamedBitsText = (text: string): string =>
  text.replace(UNNAMED_MARKED, (_, mask: string) => `${bitNames(Number(mask))} (${UNNAMED_BITS_NOTE})`);
