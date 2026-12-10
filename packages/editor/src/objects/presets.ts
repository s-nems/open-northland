import type { Seat } from '@open-northland/data';
import type { LandscapeKind } from './landscape.js';
import type { ObjectSection } from './tree.js';

/**
 * The presets of the brush of „Postaw”: what one stroke sows and where each part
 * grows, and the sowing of one kind alone. Every
 * number and list here is an editor design value; each says what it rests on. The shares and spacings
 * were measured on the 107 maps of the data pack: where an object's node lies (the materials of the
 * corners of the triangles touching it) and how many objects of its group stand within three cells'
 * width of it, out of the about 113 nodes there.
 */

/**
 * The ground materials (`GfxPattern` edit groups, as a terrain's `materials.names` holds them) a part
 * grows on, grouped as an author paints them. Of the objects of each family on the pack's maps, the
 * share whose node touches the group: green trees, mushrooms, bushes and grass 87 to 99% meadow; the
 * snowy trees and bushes 95 to 99% snow or ice; palms 61% meadow and 30% desert sand; khaki rocks 65%
 * desert stone; grey rocks, iron and gold 96% mountain; clay 91% mud. No shipped map holds moss, heath,
 * tundra, dirty snow, red earth, cracked clay, pebbles or ash, so they join by look: moss, heath and
 * tundra as meadow, dirty snow as snow, the bare other four in no group.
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

/** The words of parts whose graphics' families do not name them shortly: rocks by their size, every
 *  mushroom as one, and a meadow's herbs. */
type PartWord =
  | 'smallRocks'
  | 'mediumRocks'
  | 'largeRocks'
  | 'rockRemains'
  | 'mushrooms'
  | 'herbs'
  | 'bloom'
  | 'flowers';

/** A graphic a part draws at a level, and how often against the part's other draws. */
export interface PartDraw {
  readonly name: string;
  readonly level: number;
  readonly weight: number;
}

/** A part of a preset of landscape objects: how often it is drawn against the others, its graphics on
 *  each ground it grows on, every one alike unless `draws` weighs them with the level each takes, and its
 *  word where its first graphic's family does not name it. */
export interface LandscapePart {
  readonly weight: number;
  readonly kinds: Readonly<Partial<Record<GroundName, readonly string[]>>>;
  readonly word?: PartWord;
  readonly draws?: readonly PartDraw[];
}

/** A part of a preset of animals: how often it is drawn, the species and how many animals a herd of it
 *  holds. */
interface HerdPart {
  readonly weight: number;
  readonly species: string;
  readonly herd: { readonly least: number; readonly most: number };
}

/** The presets' ids, in the catalogue's order. */
const PRESET_IDS = [
  'forest',
  'conifers',
  'beeches',
  'palms',
  'deadTrees',
  'mushrooms',
  'justMushrooms',
  'herbs',
  'rubble',
  'bigRocks',
  'iron',
  'gold',
  'quarry',
  'clay',
  'game',
  'predators',
  'fishing',
] as const;
type PresetId = (typeof PRESET_IDS)[number];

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

/** What one stroke of the brush sows: a preset's mix, or one kind alone. */
export type Sowing = LandscapeSowing | HerdSowing | ShoalSowing;

/** A preset of the catalogue: a sowing under its id. */
export type ScatterPreset = Sowing & { readonly id: PresetId };

/** Graphics numbered `from` to `to` of a family named `name` with the number in place of `#`. */
function numbered(name: string, from: number, to: number): string[] {
  const names: string[] = [];
  for (let number = from; number <= to; number++)
    names.push(name.replace('#', String(number).padStart(2, '0')));
  return names;
}

/** The bushes in their three looks, green and snowy. */
const BUSHES: LandscapePart['kinds'] = {
  meadow: ['barren', 'flower', 'fruits'].flatMap((look) => [`bush 01 ${look}`, `bush 02 ${look}`]),
  snow: ['barren', 'flower', 'fruits'].flatMap((look) => [`bush snow 01 ${look}`, `bush snow 02 ${look}`]),
};
const FIRS: LandscapePart['kinds'] = { meadow: numbered('fir #', 1, 2), snow: ['fir snow 01'] };
const BEECHES: LandscapePart['kinds'] = {
  meadow: numbered('beech #', 1, 3),
  snow: numbered('snow beech #', 1, 3),
};
/** The rocks by the size the catalogue gives them by the ground their body takes: number 05 small,
 *  02, 03, 04 and 07 medium, 01, 08 and 13 large; grey on mountain, khaki on desert and meadow, snowy
 *  on snow. */
const rocks = (numbers: readonly string[]): LandscapePart['kinds'] => ({
  mountain: numbers.map((number) => `stones ${number} grey`),
  desertStone: numbers.map((number) => `stones ${number} khaki`),
  desert: numbers.map((number) => `stones ${number} khaki`),
  meadow: numbers.map((number) => `stones ${number} khaki`),
  snow: numbers.map((number) => `stones ${number} Snow`),
});
const SMALL_ROCKS = ['05'];
const MEDIUM_ROCKS = ['02', '03', '04', '07'];
const LARGE_ROCKS = ['01', '08', '13'];
/** What is left of a rock, after its family's colour. */
const ROCK_REMAINS: LandscapePart['kinds'] = {
  mountain: [...SMALL_ROCKS, ...MEDIUM_ROCKS].map((number) => `stones ${number} grey rest`),
  desertStone: [...SMALL_ROCKS, ...MEDIUM_ROCKS].map((number) => `stones ${number} khaki rest`),
  desert: [...SMALL_ROCKS, ...MEDIUM_ROCKS].map((number) => `stones ${number} khaki rest`),
  meadow: [...SMALL_ROCKS, ...MEDIUM_ROCKS].map((number) => `stones ${number} khaki rest`),
  snow: [...SMALL_ROCKS, ...MEDIUM_ROCKS].map((number) => `stones ${number} Snow rest`),
};
/** Of the pack's dead trees 48% stand on desert sand, 17% on desert stone, 17% on snow or ice, 12% on
 *  meadow and 3% on mud. */
const DEAD_TREES: LandscapePart['kinds'] = Object.fromEntries(
  (['desert', 'desertStone', 'snow', 'meadow', 'mud'] as const).map((ground) => [
    ground,
    numbered('tree_dead #', 1, 3),
  ]),
);
const MUSHROOMS = ['agaric', 'agaric brown', 'agaric green', 'grey', 'green', 'red'].flatMap((family) =>
  numbered(`mushroom ${family} #`, 1, 6),
);

/** How often a part is drawn against the others of its preset, as an author mixes them. Editor design
 *  values: the kind a preset is named after leads, its companions fill in, undergrowth and rare kinds
 *  come seldom, and a preset of nearly one kind gives it six draws to one. */
const LEADS = 3;
const FILLS = 2;
const SELDOM = 1;
const NEARLY_ALL = 6;

/** Trees within three cells' width of a tree on the pack's maps: 23 of the 113 nodes in the median. */
const TREE_SHARE = 0.2;
/** Of a palm: 14 of 113. */
const PALM_SHARE = 0.12;
/** Of a dead tree: 5 of 113, a quarter as many as of a living tree in the same count. */
const DEAD_TREE_SHARE = 0.05;
/** Of a mushroom: 13 of 113, and as many of a bush. */
const MUSHROOM_SHARE = 0.12;
/** Of a herb to gather: 5 of 113; the meadow's flowers and blooming herbs add as many again. */
const HERB_SHARE = 0.09;
/** Of a pebble of debris: 11 of 113. */
const RUBBLE_SHARE = 0.1;
/** Of a rock: 24 of 113 in the median, 36 at the upper quarter, where a quarry stands dense. A field of
 *  boulders is decoration: a quarter of the median, so its rocks stand alone. */
const QUARRY_SHARE = 0.32;
const BOULDER_SHARE = 0.05;
/** Of an iron deposit: 19 of 113; of a gold deposit 18; of a clay deposit 24. */
const IRON_SHARE = 0.17;
const GOLD_SHARE = 0.16;
const CLAY_SHARE = 0.21;
/** A forest gathers in stands with glades between; mushrooms in rings and patches; deposits in seams;
 *  palms in groves; rubble lies loose. */
const FOREST_CLUMPING = 0.7;
const MUSHROOM_CLUMPING = 0.9;
const SEAM_CLUMPING = 0.8;
const GROVE_CLUMPING = 0.6;
const LOOSE_CLUMPING = 0.4;
/** 99% of the pack's trees stand where their node's corners differ by at most 40 in height; on the open
 *  land 99% of the nodes do by 36, so plants do not shun slopes below it. */
const PLANT_STEEPEST = 40;
/** A herd of deer, stags or boars keeps to itself on maps the size of the pack's: two herds about 12 cells
 *  apart; a pack of wolves or bears roams wider, 16. A shoal, 5. */
const GAME_SPACING = 12;
const PREDATOR_SPACING = 16;
const SHOAL_SPACING = 5;
/** The content's largest group of deer, stags and boars is 6, of hares 4, of wolves 6, of bears 3; a
 *  sown herd stays under it so the game's animals can still gather young. */
const DEER_HERD = { least: 3, most: 5 } as const;
const HARE_HERD = { least: 2, most: 3 } as const;
const WOLF_PACK = { least: 3, most: 5 } as const;
const BEAR_HERD = { least: 1, most: 2 } as const;

/** Every preset, in the catalogue's order. */
export const SCATTER_PRESETS: readonly ScatterPreset[] = [
  {
    id: 'forest',
    sows: 'landscape',
    section: 'plants',
    parts: [
      { weight: LEADS, kinds: BEECHES },
      { weight: FILLS, kinds: { meadow: numbered('walnut #', 1, 3), snow: ['walnut snow 01'] } },
      { weight: FILLS, kinds: FIRS },
      { weight: SELDOM, kinds: BUSHES },
    ],
    share: TREE_SHARE,
    clumping: FOREST_CLUMPING,
    steepest: PLANT_STEEPEST,
  },
  {
    id: 'conifers',
    sows: 'landscape',
    section: 'plants',
    parts: [
      { weight: LEADS, kinds: FIRS },
      { weight: LEADS, kinds: { meadow: numbered('pine #', 1, 2), snow: numbered('snow pine #', 1, 2) } },
      { weight: SELDOM, kinds: { meadow: numbered('yew #', 1, 2), snow: numbered('snow yew #', 1, 2) } },
    ],
    share: TREE_SHARE,
    clumping: FOREST_CLUMPING,
    steepest: PLANT_STEEPEST,
  },
  {
    id: 'beeches',
    sows: 'landscape',
    section: 'plants',
    parts: [
      { weight: NEARLY_ALL, kinds: BEECHES },
      { weight: SELDOM, kinds: BUSHES },
    ],
    share: TREE_SHARE,
    clumping: GROVE_CLUMPING,
    steepest: PLANT_STEEPEST,
  },
  {
    id: 'palms',
    sows: 'landscape',
    section: 'plants',
    parts: [{ weight: LEADS, kinds: { meadow: numbered('palm #', 1, 4), desert: numbered('palm #', 1, 4) } }],
    share: PALM_SHARE,
    clumping: GROVE_CLUMPING,
    steepest: PLANT_STEEPEST,
  },
  {
    id: 'deadTrees',
    sows: 'landscape',
    section: 'plants',
    parts: [{ weight: LEADS, kinds: DEAD_TREES }],
    share: DEAD_TREE_SHARE,
    clumping: LOOSE_CLUMPING,
    steepest: PLANT_STEEPEST,
  },
  {
    id: 'mushrooms',
    sows: 'landscape',
    section: 'plants',
    parts: [
      {
        weight: NEARLY_ALL,
        kinds: { meadow: MUSHROOMS, mud: MUSHROOMS },
        word: 'mushrooms',
      },
      { weight: SELDOM, kinds: BUSHES },
    ],
    share: MUSHROOM_SHARE,
    clumping: MUSHROOM_CLUMPING,
    steepest: PLANT_STEEPEST,
  },
  {
    id: 'justMushrooms',
    sows: 'landscape',
    section: 'plants',
    parts: [{ weight: LEADS, kinds: { meadow: MUSHROOMS, mud: MUSHROOMS }, word: 'mushrooms' }],
    share: MUSHROOM_SHARE,
    clumping: MUSHROOM_CLUMPING,
    steepest: PLANT_STEEPEST,
  },
  {
    id: 'herbs',
    sows: 'landscape',
    section: 'plants',
    parts: [
      { weight: LEADS, kinds: { meadow: ['herb mine 01'], desertStone: ['herb mine 01'] }, word: 'herbs' },
      { weight: SELDOM, kinds: { meadow: ['herb 01'] }, word: 'bloom' },
      {
        weight: FILLS,
        word: 'flowers',
        kinds: {
          meadow: [
            ...numbered('grass flower #', 1, 8),
            ...numbered('grass flower_2 #', 1, 4),
            ...numbered('grass flower_3 #', 1, 4),
          ],
        },
      },
    ],
    share: HERB_SHARE,
    clumping: GROVE_CLUMPING,
    steepest: PLANT_STEEPEST,
  },
  {
    id: 'rubble',
    sows: 'landscape',
    section: 'rocks',
    parts: [
      { weight: LEADS, kinds: rocks(SMALL_ROCKS), word: 'smallRocks' },
      { weight: FILLS, kinds: ROCK_REMAINS, word: 'rockRemains' },
      {
        weight: LEADS,
        kinds: Object.fromEntries(
          (['mountain', 'desertStone', 'desert', 'meadow', 'snow'] as const).map((ground) => [
            ground,
            numbered('debris stones #', 1, 15),
          ]),
        ),
      },
    ],
    share: RUBBLE_SHARE,
    clumping: LOOSE_CLUMPING,
    steepest: null,
  },
  {
    id: 'bigRocks',
    sows: 'landscape',
    section: 'rocks',
    parts: [{ weight: LEADS, kinds: rocks(LARGE_ROCKS), word: 'largeRocks' }],
    share: BOULDER_SHARE,
    clumping: LOOSE_CLUMPING,
    steepest: null,
  },
  {
    id: 'iron',
    sows: 'landscape',
    section: 'deposits',
    parts: [{ weight: LEADS, kinds: { mountain: numbered('iron mine #', 1, 3) } }],
    share: IRON_SHARE,
    clumping: SEAM_CLUMPING,
    steepest: null,
  },
  {
    id: 'gold',
    sows: 'landscape',
    section: 'deposits',
    parts: [{ weight: LEADS, kinds: { mountain: numbered('gold mine #', 1, 3) } }],
    share: GOLD_SHARE,
    clumping: SEAM_CLUMPING,
    steepest: null,
  },
  {
    id: 'quarry',
    sows: 'landscape',
    section: 'rocks',
    parts: [
      { weight: LEADS, kinds: rocks(MEDIUM_ROCKS), word: 'mediumRocks' },
      { weight: LEADS, kinds: rocks(LARGE_ROCKS), word: 'largeRocks' },
    ],
    share: QUARRY_SHARE,
    clumping: SEAM_CLUMPING,
    steepest: null,
  },
  {
    id: 'clay',
    sows: 'landscape',
    section: 'deposits',
    parts: [{ weight: LEADS, kinds: { mud: numbered('clay mine #', 1, 2) } }],
    share: CLAY_SHARE,
    clumping: SEAM_CLUMPING,
    steepest: null,
  },
  {
    id: 'game',
    sows: 'herds',
    section: 'animals',
    parts: [
      { weight: LEADS, species: 'deer', herd: DEER_HERD },
      { weight: SELDOM, species: 'stags', herd: DEER_HERD },
      { weight: FILLS, species: 'boars', herd: DEER_HERD },
      { weight: FILLS, species: 'hares', herd: HARE_HERD },
    ],
    spacing: GAME_SPACING,
  },
  {
    id: 'predators',
    sows: 'herds',
    section: 'animals',
    parts: [
      { weight: LEADS, species: 'wolves', herd: WOLF_PACK },
      { weight: SELDOM, species: 'bears', herd: BEAR_HERD },
    ],
    spacing: PREDATOR_SPACING,
  },
  { id: 'fishing', sows: 'shoals', section: 'fish', spacing: SHOAL_SPACING },
];

/** „Gęstość”: 1 to 5, 3 as the stage opens. */
export const DENSITY = { least: 1, most: 5, initial: 3 } as const;
/** What each step of „Gęstość” multiplies a preset's share by, from 1 up: 3 sows as the pack's maps hold
 *  it in the median, 2 and 4 near their quarter points (13 and 34 of 113 trees), 1 and 5 beyond. */
export const DENSITY_FACTORS = [0.3, 0.6, 1, 1.5, 2] as const;

/** The share of the brush's free nodes one landscape kind no preset sows takes at „Gęstość” 3: as loose as
 *  rubble lies. An editor design value. */
const LONE_SHARE = RUBBLE_SHARE;

/** The grounds the first preset that sows `kind` gives it, with that preset; null for a kind no preset
 *  sows. */
function presetHabitat(
  kind: LandscapeKind,
): { readonly grounds: readonly GroundName[]; readonly preset: LandscapeSowing } | null {
  for (const preset of SCATTER_PRESETS) {
    if (preset.sows !== 'landscape') continue;
    const grounds = GROUND_NAMES.filter((ground) =>
      preset.parts.some((part) => part.kinds[ground]?.includes(kind.name) === true),
    );
    if (grounds.length > 0) return { grounds, preset };
  }
  return null;
}

/** The grounds `kind` grows on: those a preset gives it, null for every ground where no preset sows it. */
export const kindGrounds = (kind: LandscapeKind): readonly GroundName[] | null =>
  presetHabitat(kind)?.grounds ?? null;

/** The sowing of one landscape kind alone, and whether it knows where the kind
 *  grows: a kind a preset sows grows on the grounds that preset gives it, as densely, clumped and steep as
 *  the preset's own; one no preset sows takes every ground and lies loose. */
export function kindSowing(kind: LandscapeKind): {
  readonly sowing: LandscapeSowing;
  readonly habitat: boolean;
} {
  const found = presetHabitat(kind);
  if (found === null)
    return { sowing: alone(kind, GROUND_NAMES, LONE_SHARE, LOOSE_CLUMPING, null), habitat: false };
  const { share, clumping, steepest } = found.preset;
  return { sowing: alone(kind, found.grounds, share, clumping, steepest), habitat: true };
}

function alone(
  kind: LandscapeKind,
  grounds: readonly GroundName[],
  share: number,
  clumping: number,
  steepest: number | null,
): LandscapeSowing {
  const kinds = Object.fromEntries(grounds.map((ground) => [ground, [kind.name]]));
  return {
    sows: 'landscape',
    section: kind.section,
    parts: [{ weight: 1, kinds }],
    share,
    clumping,
    steepest,
  };
}

/** The sowing of herds of `species` alone, `size` animals each, as far apart as the preset that sows the
 *  species keeps them, else as game; player `seat`'s, wild without one. */
export function herdSowing(species: string, size: number, seat?: Seat): HerdSowing {
  const preset = SCATTER_PRESETS.find(
    (each) => each.sows === 'herds' && each.parts.some((part) => part.species === species),
  );
  const spacing = preset?.sows === 'herds' ? preset.spacing : GAME_SPACING;
  return {
    sows: 'herds',
    section: 'animals',
    parts: [{ weight: 1, species, herd: { least: size, most: size } }],
    spacing,
    ...(seat === undefined ? {} : { seat }),
  };
}
