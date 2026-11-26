import { formatMessage } from '../../../../i18n/index.js';

/** The words that name a family of landscape graphics, and how a family's word takes a variant and a
 *  number. */
export interface FamilyWords {
  /** By family: the graphic's name in lower case without its numbers. */
  readonly families: Readonly<Record<string, string>>;
  /** `{name}` and `{number}`: „Buk 1”. */
  readonly numbered: string;
  /** `{name}` of a family covered in snow: „Buk w śniegu”. */
  readonly snowy: string;
  /** `{name}` of what is left of it: „Skała szara, resztki”. */
  readonly remains: string;
  /** Everyday words search finds a family by too, by family: „świerk” for the firs. */
  readonly synonyms: Readonly<Record<string, string>>;
}

/** The words of a graphic's name that make a variant of its family, not a family of its own. */
const SNOW = 'snow';
const REST = 'rest';
/** A number that ends a word of a graphic's name (`beech 01`, `norne fat00`, `wall_h_01`), not one
 *  inside it (`wonder 8th blue`). */
const NUMBERS = /\d+(?=[\s_]|$)/g;

/** A graphic's family: its name in lower case, underscores as spaces, without its numbers. */
export function familyOf(graphic: string): string {
  return graphic.toLowerCase().replace(NUMBERS, ' ').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
}

/** The word of `family`, from its own entry or from the family it is a snowy or a left-over variant of;
 *  null for a family without a word. */
function familyWord(family: string, words: FamilyWords): string | null {
  const own = words.families[family];
  if (own !== undefined) return own;
  const parts = family.split(' ');
  for (const [variant, form] of [
    [SNOW, words.snowy],
    [REST, words.remains],
  ] as const) {
    if (!parts.includes(variant)) continue;
    const base = familyWord(parts.filter((part) => part !== variant).join(' '), words);
    if (base !== null) return formatMessage(form, { name: base });
  }
  return null;
}

/**
 * The graphics' names for an author, in their order: each family's word with the graphic's number
 * („Buk 1” for `beech 01`), the word alone for a graphic without one; null for a family without a word,
 * which keeps the graphic's own name. A family whose graphics' numbers repeat, as variants under one
 * word do (`grass flower 01`, `grass flower_2 01`), numbers them from one in their order instead.
 */
export function familyLabels(graphics: readonly string[], words: FamilyWords): (string | null)[] {
  const named = graphics.map((graphic) => {
    const word = familyWord(familyOf(graphic), words);
    const number = graphic.match(NUMBERS)?.at(-1);
    return { word, number: number === undefined ? null : Number(number) };
  });
  const numbersOf = new Map<string, (number | null)[]>();
  for (const { word, number } of named) {
    if (word === null) continue;
    const numbers = numbersOf.get(word) ?? [];
    numbers.push(number);
    numbersOf.set(word, numbers);
  }
  const repeating = new Set(
    [...numbersOf].filter(([, numbers]) => new Set(numbers).size < numbers.length).map(([word]) => word),
  );
  const counted = new Map<string, number>();
  return named.map(({ word, number }) => {
    if (word === null) return null;
    if (repeating.has(word)) {
      const next = (counted.get(word) ?? 0) + 1;
      counted.set(word, next);
      return formatMessage(words.numbered, { name: word, number: next });
    }
    return number === null ? word : formatMessage(words.numbered, { name: word, number });
  });
}

/** The everyday words of a graphic's family, or of the family it is a snowy or a left-over variant of;
 *  empty for none. */
export function familySynonyms(graphic: string, words: FamilyWords): string {
  const family = familyOf(graphic);
  const plain = family
    .split(' ')
    .filter((part) => part !== SNOW && part !== REST)
    .join(' ');
  return words.synonyms[family] ?? words.synonyms[plain] ?? '';
}
