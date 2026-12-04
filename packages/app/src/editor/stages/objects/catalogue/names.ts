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

/** Graphics, by name in lower case, whose art is of another family than their name says: the two ship
 *  hulls among the Saracen ruins. Editor design values, from the art. */
const FAMILY_BY_ART: Readonly<Record<string, string>> = {
  'ruin saracen 08': 'broken hull',
  'ruin saracen 14': 'broken hull',
};

/** A graphic's family: its name in lower case, underscores as spaces, without its numbers, or the
 *  family its art belongs to. */
export function familyOf(graphic: string): string {
  const name = graphic.toLowerCase();
  return FAMILY_BY_ART[name] ?? name.replace(NUMBERS, ' ').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
}

/** The word of the family of `graphic`, or null for a family without a word. */
export function familyWordOf(graphic: string, words: FamilyWords): string | null {
  return familyWord(familyOf(graphic), words);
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
 * The graphics' names for an author, in their order: each family's word with the graphic's place in its
 * family, counted from one by variant and then by the graphic's own number („Buk 1” for `beech 01`,
 * „Kwiaty 13” for `grass flower_3 01`), and the word alone for a family of one; null for a family without
 * a word, which keeps the graphic's own name.
 */
export function familyLabels(graphics: readonly string[], words: FamilyWords): (string | null)[] {
  const named = graphics.map((graphic, at) => {
    const word = familyWord(familyOf(graphic), words);
    const numbers = graphic.match(NUMBERS);
    const number = numbers?.at(-1);
    // The name without its last number keeps a family's variants apart: `grass flower` before
    // `grass flower_2`.
    const variant = number === undefined ? graphic : graphic.slice(0, graphic.lastIndexOf(number));
    return { at, variant, word, number: number === undefined ? Number.POSITIVE_INFINITY : Number(number) };
  });
  const members = new Map<string, (typeof named)[number][]>();
  for (const member of named) {
    if (member.word === null) continue;
    const family = members.get(member.word) ?? [];
    family.push(member);
    members.set(member.word, family);
  }
  const labels: (string | null)[] = graphics.map(() => null);
  for (const [word, family] of members) {
    if (family.length === 1) {
      labels[family[0]?.at ?? 0] = word;
      continue;
    }
    family.sort((a, b) => (a.variant < b.variant ? -1 : a.variant > b.variant ? 1 : a.number - b.number));
    for (const [place, member] of family.entries())
      labels[member.at] = formatMessage(words.numbered, { name: word, number: place + 1 });
  }
  return labels;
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
