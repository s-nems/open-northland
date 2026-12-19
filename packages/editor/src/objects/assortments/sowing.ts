import type { Seat } from '@open-northland/data';
import type { SectionPart } from '../sections.js';
import type { ObjectSection } from '../tree.js';

/**
 * The ground materials (`GfxPattern` edit groups, as a terrain's `materials.names` holds them) a part
 * grows on, grouped as an author paints them. Of the objects of each family on the pack's maps, the
 * share whose node touches the group: green trees, mushrooms, bushes and grass 87 to 99% meadow, ferns
 * and butterflies 96 to 97%; the snowy trees and bushes 95 to 99% snow or ice; palms 61% meadow and 30%
 * desert sand; reeds 43% meadow and 23% mud, the rest by shallow water and swamp, which no group holds;
 * khaki rocks 65% desert stone; grey rocks, iron and gold 96% mountain; clay 91% mud. No shipped map
 * holds moss, heath, tundra, dirty snow, red earth, cracked clay, pebbles or ash, so they join by look:
 * moss, heath and tundra as meadow, dirty snow as snow, the bare other four in no group.
 */
export const GROUNDS = {
  meadow: ['meadow green', 'meadow dark', 'meadow MegaDark', 'moss 2x2', 'heath 2x2', 'tundra 2x2'],
  snow: ['snow 2x2', 'snow buildable 2x2', 'ice 2x2', 'dirtySnow 2x2'],
  desert: [
    'desertBrown a',
    'desertBrown b',
    'desertBrown c',
    'desertBrown d',
    'desertBrown 3x3',
    'sand 2x2',
    'sandNosound 2x2',
    'sand',
  ],
  desertStone: ['desertStone 3x3', 'desertStone underworld', 'desertStone oracle'],
  mountain: ['mountain 3x3', 'mountain all'],
  mud: ['mud 2x2'],
} as const satisfies Record<string, readonly string[]>;
export type GroundName = keyof typeof GROUNDS;
/** The ground groups, in the order a tie between them goes to the first. */
export const GROUND_NAMES = Object.keys(GROUNDS) as readonly GroundName[];

/** The words of our parts whose graphics' families do not name them shortly: rocks by their size and a
 *  meadow's herbs. */
export type PartWord = 'mediumRocks' | 'largeRocks' | 'herbs' | 'bloom' | 'flowers';

/** A graphic a part draws, at a level, and how often against the part's other draws. A plant that grows
 *  in stages may carry the ages a stroke with „Różny wiek” draws it at, by weight. */
export interface PartDraw {
  readonly name: string;
  readonly level: number;
  readonly weight: number;
  readonly ages?: readonly LevelDraw[];
}

/** A level and how often it is drawn against the others. */
export interface LevelDraw {
  readonly level: number;
  readonly weight: number;
}

/**
 * A part of a set of landscape objects: how often it is drawn against the others and its graphics on each
 * ground it grows on, every one alike unless `draws` weighs them with the level each takes. „Skład” names
 * it by its own word, by the catalogue's place its graphics gather from, or by its first graphic's family.
 */
export interface LandscapePart {
  readonly weight: number;
  readonly kinds: Readonly<Partial<Record<GroundName, readonly string[]>>>;
  readonly word?: PartWord;
  readonly place?: SectionPart | ObjectSection;
  readonly draws?: readonly PartDraw[];
}

/** A part of a set of animals: how often it is drawn, the species and how many animals a herd of it
 *  holds. */
export interface HerdPart {
  readonly weight: number;
  readonly species: string;
  readonly herd: { readonly least: number; readonly most: number };
}

/** What a stroke of landscape objects sows: its catalogue section, its parts, the share of the brush's
 *  free nodes it sows at „Gęstość” 3, how strongly it gathers in clumps (0 evenly to 1 in clumps with
 *  clearings between), and the steepest ground it grows on, the most its node's corners differ in height,
 *  null for any. */
export interface LandscapeSowing {
  readonly sows: 'landscape';
  readonly section: ObjectSection;
  readonly parts: readonly LandscapePart[];
  readonly share: number;
  readonly clumping: number;
  readonly steepest: number | null;
}

/** What a stroke of animals sows: its parts and the cells' width between two herds at „Gęstość” 3. */
export interface HerdSowing {
  readonly sows: 'herds';
  readonly section: 'animals';
  readonly parts: readonly HerdPart[];
  readonly spacing: number;
  /** The player the herds belong to; wild where absent. */
  readonly seat?: Seat;
}

/** What a stroke of fish shoals sows: the cells' width between two shoals at „Gęstość” 3. */
export interface ShoalSowing {
  readonly sows: 'shoals';
  readonly section: 'fish';
  readonly spacing: number;
}

/** What one stroke of the brush sows: a set's parts, or one kind alone. */
export type Sowing = LandscapeSowing | HerdSowing | ShoalSowing;

/** „Gęstość”: 1 to 5, 3 as the stage opens. */
export const DENSITY = { least: 1, most: 5, initial: 3 } as const;
/** What each step of „Gęstość” multiplies a sowing's share by, from 1 up: 3 sows as the pack's maps hold
 *  it in the median, 2 and 4 near their quarter points (13 and 34 of 113 trees), 1 and 5 beyond. */
export const DENSITY_FACTORS = [0.3, 0.6, 1, 1.5, 2] as const;
