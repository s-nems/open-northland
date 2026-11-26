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
 * A graphic's name for an author: its family's word with the graphic's number („Buk 1” for
 * `beech 01`), the word alone for a graphic without a number; null for a family without a word, which
 * keeps the graphic's own name.
 */
export function familyLabel(graphic: string, words: FamilyWords): string | null {
  const word = familyWord(familyOf(graphic), words);
  if (word === null) return null;
  const number = graphic.match(NUMBERS)?.at(-1);
  return number === undefined ? word : formatMessage(words.numbered, { name: word, number: Number(number) });
}
