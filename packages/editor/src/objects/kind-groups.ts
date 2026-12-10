/** The parts „Rośliny” shows apart, in their order. */
export const PLANT_GROUPS = ['trees', 'bushes', 'mushrooms', 'crops', 'meadow'] as const;
/** The parts „Inne” shows apart, in their order. */
export const OTHER_GROUPS = ['gathered', 'dungeon', 'bridges', 'rest'] as const;
/** The parts „Ozdoby” shows apart, in their order. */
export const DECOR_GROUPS = ['buildings', 'ruins', 'wrecks', 'figures', 'ornaments'] as const;
/** A part of „Rośliny”, „Inne” or „Ozdoby”. */
export type KindGroup =
  | (typeof PLANT_GROUPS)[number]
  | (typeof OTHER_GROUPS)[number]
  | (typeof DECOR_GROUPS)[number];
type PlantGroup = (typeof PLANT_GROUPS)[number];
type SceneryGroup = Exclude<KindGroup, PlantGroup>;

/** The IR kinds (`landscapetypes.ini` slugs) of the plants that grow in stages, which gatherers take, by
 *  their part of „Rośliny”: the trees, the bushes in each look, the mushrooms, and the herbs and growing
 *  wheat; not the felling stages. Editor design values. */
const PLANT_GROUP_OF_KIND: Readonly<Record<string, PlantGroup>> = {
  tree: 'trees',
  bush: 'bushes',
  bush_naked: 'bushes',
  bush_flowering: 'bushes',
  bush_with_fruits: 'bushes',
  mushroommine: 'mushrooms',
  herbmine: 'crops',
  wheat_growing: 'crops',
};

/** The IR kinds of the plants that grow in stages. */
export const GROWING_KINDS: ReadonlySet<string> = new Set(Object.keys(PLANT_GROUP_OF_KIND));

/** The families of „Rośliny” listed among the trees, though no tree: the stumps. Editor design values. */
const PLANT_FAMILY_GROUPS: Readonly<Record<string, PlantGroup>> = {
  'tree debris big': 'trees',
  'tree debris medium': 'trees',
  'tree debris small': 'trees',
};

/** The part of „Rośliny” a plant shows in by its IR kind and its family: the meadow's grass, flowers and
 *  swamps where neither names another. */
export function plantGroupOf(kind: string, family: string): PlantGroup {
  return PLANT_GROUP_OF_KIND[kind] ?? PLANT_FAMILY_GROUPS[family] ?? 'meadow';
}

/** What a graphic of „Inne” or „Ozdoby” is, as the catalogue reads it. */
export interface OtherGraphic {
  /** A stage of a gatherer's work, as a felled trunk. */
  readonly gathered: boolean;
  readonly editGroups: readonly string[];
  /** Its family: the graphic's name in lower case without its numbers. */
  readonly family: string;
}

/** The content's edit groups that make a part, by the start of the group's name. */
const EDIT_GROUP_PARTS: readonly (readonly [prefix: string, part: SceneryGroup])[] = [
  ['misc_bridges', 'bridges'],
  ['misc_harbour', 'bridges'],
  ['misc_dungeon', 'dungeon'],
  ['xMissionCD_Dungeon', 'dungeon'],
  ['misc_caves', 'dungeon'],
  ['ruins_', 'ruins'],
  ['c1 ruins', 'ruins'],
  ['houses vikings', 'buildings'],
  ['c1 buildings', 'buildings'],
  ['misc_shipwrecks', 'wrecks'],
  ['misc_skeletons', 'wrecks'],
  ['misc_storyCreatures', 'figures'],
  ['misc_sirens', 'figures'],
  ['xMissionCD_goetter', 'figures'],
  ['c1 statues', 'figures'],
  ['c1 figures', 'figures'],
  ['xmas figures', 'figures'],
];

/** Families of the parts of „Inne” and „Ozdoby” that sit in mixed edit groups. Editor design values. */
const FAMILY_PARTS: Readonly<Record<string, SceneryGroup>> = {
  'ice bridge': 'bridges',
  tent: 'buildings',
  'broken hull': 'wrecks',
};

/** The part of „Inne” or „Ozdoby” a graphic shows in: gathered pieces first, then the part its family or
 *  edit group names, and the rest of its category. */
export function otherGroupOf(graphic: OtherGraphic, decor: boolean): SceneryGroup {
  if (graphic.gathered) return 'gathered';
  const byFamily = FAMILY_PARTS[graphic.family];
  if (byFamily !== undefined) return byFamily;
  const byGroup = EDIT_GROUP_PARTS.find(([prefix]) =>
    graphic.editGroups.some((group) => group.startsWith(prefix)),
  );
  if (byGroup !== undefined) return byGroup[1];
  return decor ? 'ornaments' : 'rest';
}

/** The edit group of the players' signs, flags and markers, which the game sets for buildings and
 *  borders and no author places. */
const PLAYER_SIGNS_GROUP = 'misc_signs';

/** The parts of a graphic's record the hiding reads. */
export interface HiddenGraphic {
  readonly editGroups?: readonly string[] | undefined;
  readonly stageEndTarget?: number | undefined;
  readonly bmd?: string | undefined;
  readonly userFxMatrix?: boolean | undefined;
}

/**
 * Whether an author rarely places a graphic, which the catalogue lists last under „Etapy i znaczniki”:
 * the players' signs, flags and markers, a passing state of another kind (a graphic that ends in another,
 * as a falling tree does), and a graphic drawn plainly from a bob set of displacement maps, which the
 * shore waves draw only as effects (`displacementSets`), so it shows the raw map: test art.
 */
export function hiddenGraphic(graphic: HiddenGraphic, displacementSets: ReadonlySet<string>): boolean {
  if ((graphic.editGroups ?? []).includes(PLAYER_SIGNS_GROUP)) return true;
  if (graphic.stageEndTarget !== undefined) return true;
  return graphic.bmd !== undefined && displacementSets.has(graphic.bmd) && graphic.userFxMatrix !== true;
}

/** The bob sets the content draws as displacement effects. */
export function displacementSetsOf(graphics: readonly HiddenGraphic[]): ReadonlySet<string> {
  return new Set(
    graphics.flatMap((graphic) =>
      graphic.userFxMatrix === true && graphic.bmd !== undefined ? [graphic.bmd] : [],
    ),
  );
}
