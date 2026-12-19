import type { LandscapeKind } from '../landscape.js';
import { familyOf } from '../sections.js';
import {
  GROUND_NAMES,
  type GroundName,
  type LandscapePart,
  type LandscapeSowing,
  type LevelDraw,
} from './sowing.js';

/**
 * Where each family of graphics grows and how densely it stands, which a set's parts and one kind alone
 * sow by. Every number here is an editor design value; each says what it rests on. The shares were
 * measured on the 107 maps of the data pack: where an object's node lies (the materials of the corners of
 * the triangles touching it, `GROUNDS`) and how many objects of its family stand within three cells' width
 * of it, out of the about 113 nodes there.
 */

/** How a family stands: the share of the brush's free nodes it takes at „Gęstość” 3, how strongly it
 *  gathers in clumps (0 evenly to 1 in clumps with clearings between), and the steepest ground it grows
 *  on, the most its node's corners differ in height, null for any. */
export interface Tuning {
  readonly share: number;
  readonly clumping: number;
  readonly steepest: number | null;
}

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
/** Of a rock: 24 of 113 in the median, 36 at the upper quarter, where a quarry stands dense. */
const ROCK_SHARE = 0.21;
export const QUARRY_SHARE = 0.32;
/** Of an iron deposit: 19 of 113; of a gold deposit 18; of a clay deposit 24. */
const IRON_SHARE = 0.17;
const GOLD_SHARE = 0.16;
const CLAY_SHARE = 0.21;
/** A forest gathers in stands with glades between; mushrooms in rings and patches; deposits in seams;
 *  palms and bushes in groves; rocks and rubble lie loose. */
const FOREST_CLUMPING = 0.7;
const MUSHROOM_CLUMPING = 0.9;
export const SEAM_CLUMPING = 0.8;
const GROVE_CLUMPING = 0.6;
const LOOSE_CLUMPING = 0.4;
/** 99% of the pack's trees stand where their node's corners differ by at most 40 in height; on the open
 *  land 99% of the nodes do by 36, so plants do not shun slopes below it. */
const PLANT_STEEPEST = 40;

const TREES: Tuning = { share: TREE_SHARE, clumping: FOREST_CLUMPING, steepest: PLANT_STEEPEST };
const PALMS: Tuning = { share: PALM_SHARE, clumping: GROVE_CLUMPING, steepest: PLANT_STEEPEST };
const DEAD_TREES: Tuning = { share: DEAD_TREE_SHARE, clumping: LOOSE_CLUMPING, steepest: PLANT_STEEPEST };
const BUSHES: Tuning = { share: MUSHROOM_SHARE, clumping: GROVE_CLUMPING, steepest: PLANT_STEEPEST };
const MUSHROOMS: Tuning = { share: MUSHROOM_SHARE, clumping: MUSHROOM_CLUMPING, steepest: PLANT_STEEPEST };
export const HERBS: Tuning = { share: HERB_SHARE, clumping: GROVE_CLUMPING, steepest: PLANT_STEEPEST };
const ROCKS: Tuning = { share: ROCK_SHARE, clumping: LOOSE_CLUMPING, steepest: null };
const PEBBLES: Tuning = { share: RUBBLE_SHARE, clumping: LOOSE_CLUMPING, steepest: null };
export const IRON: Tuning = { share: IRON_SHARE, clumping: SEAM_CLUMPING, steepest: null };
export const GOLD: Tuning = { share: GOLD_SHARE, clumping: SEAM_CLUMPING, steepest: null };
export const CLAY: Tuning = { share: CLAY_SHARE, clumping: SEAM_CLUMPING, steepest: null };
/** A family whose density nothing measured: as loose as rubble lies. */
export const LONE: Tuning = PEBBLES;

/** Where the families of `families` (`familyOf` a graphic's name) grow, and how they stand where the
 *  pack's maps measure it; null where they show in no count. */
interface Habitat {
  readonly families: readonly string[];
  readonly grounds: readonly GroundName[];
  readonly tuning: Tuning | null;
}

/** Of the pack's dead trees 48% stand on desert sand, 17% on desert stone, 17% on snow or ice, 12% on
 *  meadow and 3% on mud; pebbles of debris lie on every ground but mud. The rest by `GROUNDS`. */
const HABITATS: readonly Habitat[] = [
  {
    families: [
      'beech',
      'walnut',
      'fir',
      'pine',
      'yew',
      'pear',
      'cedar',
      'cypress',
      'bigcypress',
      'orangetree',
    ],
    grounds: ['meadow'],
    tuning: TREES,
  },
  {
    families: [
      'snow beech',
      'walnut snow',
      'fir snow',
      'snow pine',
      'snow yew',
      'snow pear',
      'snow cedar',
      'snow cypress',
      'snow orangetree',
    ],
    grounds: ['snow'],
    tuning: TREES,
  },
  { families: ['palm'], grounds: ['meadow', 'desert'], tuning: PALMS },
  {
    families: ['tree dead'],
    grounds: ['desert', 'desertStone', 'snow', 'meadow', 'mud'],
    tuning: DEAD_TREES,
  },
  {
    families: ['bush barren', 'bush empty', 'bush flower', 'bush fruits'],
    grounds: ['meadow'],
    tuning: BUSHES,
  },
  {
    families: ['bush snow barren', 'bush snow empty', 'bush snow flower', 'bush snow fruits'],
    grounds: ['snow'],
    tuning: BUSHES,
  },
  {
    families: [
      'mushroom agaric',
      'mushroom agaric brown',
      'mushroom agaric green',
      'mushroom grey',
      'mushroom green',
      'mushroom red',
    ],
    grounds: ['meadow', 'mud'],
    tuning: MUSHROOMS,
  },
  { families: ['grass', 'grass dark', 'grass megadark'], grounds: ['meadow'], tuning: null },
  { families: ['grass snow'], grounds: ['snow'], tuning: null },
  { families: ['fern', 'fern dark', 'butterfly'], grounds: ['meadow'], tuning: null },
  { families: ['schilf', 'schilf dark'], grounds: ['meadow', 'mud'], tuning: null },
  { families: ['herb mine'], grounds: ['meadow', 'desertStone'], tuning: HERBS },
  { families: ['herb', 'grass flower'], grounds: ['meadow'], tuning: HERBS },
  { families: ['stones grey', 'stones grey rest'], grounds: ['mountain'], tuning: ROCKS },
  {
    families: ['stones khaki', 'stones khaki rest'],
    grounds: ['desertStone', 'desert', 'meadow'],
    tuning: ROCKS,
  },
  { families: ['stones snow', 'stones snow rest'], grounds: ['snow'], tuning: ROCKS },
  {
    families: ['debris stones'],
    grounds: ['mountain', 'desertStone', 'desert', 'meadow', 'snow'],
    tuning: PEBBLES,
  },
  { families: ['iron mine'], grounds: ['mountain'], tuning: IRON },
  { families: ['gold mine'], grounds: ['mountain'], tuning: GOLD },
  { families: ['clay mine'], grounds: ['mud'], tuning: CLAY },
];

const HABITAT_OF = new Map(
  HABITATS.flatMap((habitat) => habitat.families.map((family) => [family, habitat])),
);

/** Where the family `family` grows and how it stands; null for a family the counts leave out. */
export const habitatOf = (family: string): Habitat | null => HABITAT_OF.get(family) ?? null;

/** The grounds `kind` grows on; null for every ground, where its family shows in no count. */
export const kindGrounds = (kind: LandscapeKind): readonly GroundName[] | null =>
  habitatOf(familyOf(kind.name))?.grounds ?? null;

/**
 * The sowing of one landscape kind alone, and whether it knows where the kind grows: on the grounds of its
 * family, as densely, clumped and steep as its family stands, else on every ground and loose. With
 * `levels` it stands at a level drawn from them, else full grown unless „Różny wiek” draws its age.
 */
export function kindSowing(
  kind: LandscapeKind,
  levels?: readonly LevelDraw[],
): { readonly sowing: LandscapeSowing; readonly habitat: boolean } {
  const habitat = habitatOf(familyOf(kind.name));
  const { share, clumping, steepest } = habitat?.tuning ?? LONE;
  const kinds = Object.fromEntries((habitat?.grounds ?? GROUND_NAMES).map((ground) => [ground, [kind.name]]));
  const part: LandscapePart =
    levels === undefined
      ? { weight: 1, kinds }
      : { weight: 1, kinds, draws: levels.map(({ level, weight }) => ({ name: kind.name, level, weight })) };
  return {
    sowing: { sows: 'landscape', section: kind.section, parts: [part], share, clumping, steepest },
    habitat: habitat !== null,
  };
}
