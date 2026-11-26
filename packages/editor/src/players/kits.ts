import type { FootprintCell } from '@open-northland/data';

/** The kits a start offers, from the fewest people to the most (UI.md "Start detail": „Skromny”,
 *  „Zwykły”, „Bogaty”). */
export const KIT_IDS = ['modest', 'usual', 'rich'] as const;
export type KitId = (typeof KIT_IDS)[number];
/** The kit a start is placed with until the author picks another. */
export const DEFAULT_KIT: KitId = 'usual';

/** Two starts nearer than this many hexes cannot both keep the ground round them buildable. An editor
 *  design value. */
export const MIN_START_GAP_HEXES = 36;

export interface KitStock {
  readonly good: string;
  readonly count: number;
}

/** A person of a kit: the trade by its slug, which every tribe shares, the offset of its node from the
 *  headquarters' in the even-row frame of a footprint cell, and the good a gatherer brings. */
export interface KitPerson {
  readonly job: string;
  readonly at: FootprintCell;
  readonly gathers?: string;
}

/** A start's buildings, people and stock: the headquarters on the start's node with the kit's stock,
 *  then the people round it. */
export interface Kit {
  /** The ground the start covers and the ring round it that should stay buildable, in hexes from the
   *  headquarters' node. Editor design values. */
  readonly footprint: number;
  readonly ring: number;
  readonly stock: readonly KitStock[];
  readonly people: readonly KitPerson[];
}

const person = (job: string, dx: number, dy: number, gathers?: string): KitPerson =>
  gathers === undefined ? { job, at: { dx, dy } } : { job, at: { dx, dy }, gathers };

/**
 * The kits, each the start of seat 0 on a shipped multiplayer map as the map holds it: „Zwykły” is
 * `magiczny_las`'s; „Skromny” and „Bogaty” are the starts with the fewest and the most units among the
 * multiplayer maps whose seat 0 starts at a headquarters with its people round it, `oczy_weza` and
 * `mroczny_las` (seat 0 of `oasis_o_plenty`, with fewer, holds a headquarters and one soldier 138 hexes
 * from it). Every source start holds one building, its headquarters.
 */
export const KITS: Readonly<Record<KitId, Kit>> = {
  modest: {
    footprint: 3,
    ring: 12,
    stock: [
      { good: 'food_simple', count: 20 },
      { good: 'mud', count: 10 },
      { good: 'stone', count: 10 },
      { good: 'wheat', count: 10 },
      { good: 'wood', count: 10 },
      { good: 'holy_oil', count: 1 },
    ],
    people: [
      person('woman', 0, 11),
      person('woman', 1, 11),
      person('woman', 2, 11),
      person('civilist', -12, 6),
      person('civilist', -11, 6),
      person('civilist', -11, 7),
      person('civilist', -6, -9),
      person('civilist', -5, -9),
      person('civilist', -5, -8),
      person('scout', -4, 5),
    ],
  },
  usual: {
    footprint: 4,
    ring: 14,
    stock: [
      { good: 'food_simple', count: 75 },
      { good: 'water', count: 10 },
      { good: 'mud', count: 10 },
      { good: 'stone', count: 10 },
      { good: 'wheat', count: 10 },
      { good: 'wood', count: 10 },
      { good: 'holy_oil', count: 1 },
    ],
    people: [
      person('woman', 4, 8),
      person('woman', 2, 9),
      person('woman', -5, 6),
      person('woman', 6, 9),
      person('child_female', 8, 7),
      person('builder', 0, 5),
      person('builder', 0, 6),
      person('builder', -11, 11),
      person('civilist', -9, 10),
      person('civilist', -8, 12),
      person('civilist', 9, -9),
      person('civilist', 7, -9),
      person('civilist', 9, -10),
      person('child_male', -8, 3),
      person('scout', -2, 13),
      person('child_female', -7, -2),
      person('collector', -14, -5, 'mud'),
      person('collector', -17, -10, 'wood'),
      person('collector', -30, -3, 'stone'),
    ],
  },
  rich: {
    footprint: 5,
    ring: 16,
    stock: [
      { good: 'food_simple', count: 35 },
      { good: 'sword_shord', count: 15 },
      { good: 'armor_chain', count: 15 },
      { good: 'water', count: 10 },
      { good: 'honey', count: 10 },
      { good: 'mud', count: 10 },
      { good: 'stone', count: 10 },
      { good: 'wheat', count: 10 },
      { good: 'wood', count: 10 },
      { good: 'holy_oil', count: 1 },
    ],
    people: [
      person('civilist', -4, 2),
      person('scout', 14, -11),
      person('builder', -5, -11),
      person('builder', -7, -8),
      person('builder', -1, -10),
      person('woman', 13, -5),
      person('woman', 12, -6),
      person('baby_female', 3, -13),
      person('collector', -17, -11, 'wood'),
      person('collector', 13, 17, 'mud'),
      person('collector', 37, -8, 'stone'),
      person('farmer', 9, 14),
      person('miller', 3, 18),
      person('baker', 11, 9),
      person('builder', 7, -1),
      person('civilist', 6, -1),
      person('civilist', 9, 1),
      person('soldier_sword_long', 11, -3),
      person('soldier_sword_long', 9, -3),
      person('soldier_sword_long', 10, -3),
      person('soldier_sword_long', 7, -22),
      person('soldier_sword_long', 7, -22),
      person('soldier_sword_long', 7, -22),
      person('soldier_sword_long', -12, -18),
      person('soldier_sword_long', -12, -18),
      person('soldier_sword_long', -16, -18),
      person('soldier_sword_long', -16, -18),
      person('soldier_sword_long', -16, -18),
      person('soldier_sword_long', -16, -18),
      person('soldier_sword_long', -16, -18),
      person('soldier_sword_long', -16, -18),
      person('soldier_sword_long', -13, -18),
      person('soldier_bow_long', 5, -22),
      person('soldier_bow_long', 5, -22),
      person('soldier_bow_long', 10, -21),
      person('soldier_bow_long', 10, -21),
      person('soldier_bow_long', 7, -18),
      person('soldier_bow_long', 7, -18),
    ],
  },
};
