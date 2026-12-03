import {
  CIVILIAN_PROFESSION,
  FEMALE_SEX,
  type PersonIdentity,
  SOLDIER_PROFESSION,
} from '@open-northland/data';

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

/** A person of a kit: who he is, in the words every people shares, and the good a gatherer brings. */
interface KitPerson {
  readonly identity: PersonIdentity;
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

/** `count` people of `identity`, gathering `gathers`. */
const people = (identity: PersonIdentity, count: number, gathers?: string): KitPerson[] =>
  Array.from({ length: count }, () => (gathers === undefined ? { identity } : { identity, gathers }));

const MAN: PersonIdentity = { profession: CIVILIAN_PROFESSION };
const WOMAN: PersonIdentity = { profession: CIVILIAN_PROFESSION, sex: FEMALE_SEX };
const BOY: PersonIdentity = { profession: CIVILIAN_PROFESSION, stage: 'child' };
const GIRL: PersonIdentity = { profession: CIVILIAN_PROFESSION, stage: 'child', sex: FEMALE_SEX };
const BABY_GIRL: PersonIdentity = { profession: CIVILIAN_PROFESSION, stage: 'baby', sex: FEMALE_SEX };
const trade = (profession: string): PersonIdentity => ({ profession });
const soldier = (weapon: string): PersonIdentity => ({ profession: SOLDIER_PROFESSION, weapon });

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
    people: [...people(WOMAN, 3), ...people(MAN, 6), ...people(trade('scout'), 1)],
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
      ...people(WOMAN, 4),
      ...people(GIRL, 2),
      ...people(trade('builder'), 3),
      ...people(MAN, 5),
      ...people(BOY, 1),
      ...people(trade('scout'), 1),
      ...people(trade('collector'), 1, 'mud'),
      ...people(trade('collector'), 1, 'wood'),
      ...people(trade('collector'), 1, 'stone'),
    ],
  },
  rich: {
    footprint: 5,
    ring: 16,
    stock: [
      { good: 'food_simple', amount: 35 },
      { good: 'sword_short', amount: 15 },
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
      ...people(MAN, 3),
      ...people(trade('scout'), 1),
      ...people(trade('builder'), 4),
      ...people(WOMAN, 2),
      ...people(BABY_GIRL, 1),
      ...people(trade('collector'), 1, 'wood'),
      ...people(trade('collector'), 1, 'mud'),
      ...people(trade('collector'), 1, 'stone'),
      ...people(trade('farmer'), 1),
      ...people(trade('miller'), 1),
      ...people(trade('baker'), 1),
      ...people(soldier('sword_long'), 15),
      ...people(soldier('bow_long'), 6),
    ],
  },
};
