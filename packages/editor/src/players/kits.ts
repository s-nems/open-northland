/** The kits a start offers, from the fewest people to the most („Sama kwatera”, „Skromny”,
 *  „Zwykły”, „Bogaty”). */
export const KIT_IDS = ['bare', 'modest', 'usual', 'rich'] as const;
export type KitId = (typeof KIT_IDS)[number];
/** The kit a start is placed with until the author picks another. */
export const DEFAULT_KIT: KitId = 'usual';
/** What a seat starts with: no headquarters, only what the seat owns on the map, or a headquarters
 *  with a kit. */
export const START_CHOICES = ['none', ...KIT_IDS] as const;
export type StartChoice = (typeof START_CHOICES)[number];

/** Two starts nearer than this many hexes cannot both keep the ground round them buildable. An editor
 *  design value. */
export const MIN_START_GAP_HEXES = 36;
/** A start's surroundings: the hexes round its headquarters whose units belong to the start, which
 *  „Okolice startów” rings. An editor design value. */
export const START_SURROUNDINGS_HEXES = 30;

export interface KitStock {
  readonly good: string;
  readonly amount: number;
}

/** A person of a kit: the trade by its slug, which every tribe shares, and the good a gatherer
 *  brings. */
export interface KitPerson {
  readonly job: string;
  readonly gathers?: string;
}

/** A start's buildings, people and stock: the headquarters on the start's node with the kit's stock,
 *  then the people in rings round it. */
export interface Kit {
  /** The ground the start covers and the ring round it that should stay buildable, in hexes from the
   *  headquarters' node. Editor design values. */
  readonly footprint: number;
  readonly ring: number;
  readonly stock: readonly KitStock[];
  readonly people: readonly KitPerson[];
}

/** `count` people of `job`, gathering `gathers`. */
const people = (job: string, count: number, gathers?: string): KitPerson[] =>
  Array.from({ length: count }, () => (gathers === undefined ? { job } : { job, gathers }));

/**
 * The kits. „Sama kwatera” is the headquarters alone, with no stock and no people, its ground and ring
 * those of the headquarters and of „Skromny”: an editor design. The others are each the headquarters'
 * stock and the people of seat 0's start on a shipped multiplayer map: „Zwykły” is `magiczny_las`'s;
 * „Skromny” and „Bogaty” are the starts with the fewest and the most units among the multiplayer maps
 * whose seat 0 starts at a headquarters with its people round it, `oczy_weza` and `mroczny_las` (seat 0
 * of `oasis_o_plenty`, with fewer, holds a headquarters and one soldier 138 hexes from it). Every source
 * start holds one building, its headquarters. The people stand in rings round the headquarters, not
 * where the source map has them, so the kits of two starts {@link MIN_START_GAP_HEXES} apart never mix.
 */
export const KITS: Readonly<Record<KitId, Kit>> = {
  bare: { footprint: 2, ring: 12, stock: [], people: [] },
  modest: {
    footprint: 3,
    ring: 12,
    stock: [
      { good: 'food_simple', amount: 20 },
      { good: 'mud', amount: 10 },
      { good: 'stone', amount: 10 },
      { good: 'wheat', amount: 10 },
      { good: 'wood', amount: 10 },
      { good: 'holy_oil', amount: 1 },
    ],
    people: [...people('woman', 3), ...people('civilist', 6), ...people('scout', 1)],
  },
  usual: {
    footprint: 4,
    ring: 14,
    stock: [
      { good: 'food_simple', amount: 75 },
      { good: 'water', amount: 10 },
      { good: 'mud', amount: 10 },
      { good: 'stone', amount: 10 },
      { good: 'wheat', amount: 10 },
      { good: 'wood', amount: 10 },
      { good: 'holy_oil', amount: 1 },
    ],
    people: [
      ...people('woman', 4),
      ...people('child_female', 2),
      ...people('builder', 3),
      ...people('civilist', 5),
      ...people('child_male', 1),
      ...people('scout', 1),
      ...people('collector', 1, 'mud'),
      ...people('collector', 1, 'wood'),
      ...people('collector', 1, 'stone'),
    ],
  },
  rich: {
    footprint: 5,
    ring: 16,
    stock: [
      { good: 'food_simple', amount: 35 },
      { good: 'sword_shord', amount: 15 },
      { good: 'armor_chain', amount: 15 },
      { good: 'water', amount: 10 },
      { good: 'honey', amount: 10 },
      { good: 'mud', amount: 10 },
      { good: 'stone', amount: 10 },
      { good: 'wheat', amount: 10 },
      { good: 'wood', amount: 10 },
      { good: 'holy_oil', amount: 1 },
    ],
    people: [
      ...people('civilist', 3),
      ...people('scout', 1),
      ...people('builder', 4),
      ...people('woman', 2),
      ...people('baby_female', 1),
      ...people('collector', 1, 'wood'),
      ...people('collector', 1, 'mud'),
      ...people('collector', 1, 'stone'),
      ...people('farmer', 1),
      ...people('miller', 1),
      ...people('baker', 1),
      ...people('soldier_sword_long', 15),
      ...people('soldier_bow_long', 6),
    ],
  },
};
