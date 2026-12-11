import type { ObjectSection } from './tree.js';

/** The parts „Rośliny” shows apart, in their order. */
const PLANT_PARTS = ['trees', 'bushes', 'mushrooms', 'crops', 'meadow'] as const;
/** The parts „Skały” shows apart: the rocks that give stone, and those left of them or standing in water,
 *  which give none. */
const ROCK_PARTS = ['stone', 'stoneless'] as const;
type PlantPart = (typeof PLANT_PARTS)[number];
type RockPart = (typeof ROCK_PARTS)[number];
/** A part of a section that shows its kinds apart. */
export type SectionPart = PlantPart | RockPart;

/** The parts of the sections that show their kinds apart, in their order. */
export const SECTION_PARTS: Readonly<Partial<Record<ObjectSection, readonly SectionPart[]>>> = {
  plants: PLANT_PARTS,
  rocks: ROCK_PARTS,
};

/** The IR kinds (`landscapetypes.ini` slugs) of the plants that grow in stages, which gatherers take, by
 *  their part of „Rośliny”: the trees, the bushes in each look, the mushrooms, and the herbs and growing
 *  wheat; not the felling stages. Editor design values. */
const PLANT_PART_OF_KIND: Readonly<Record<string, PlantPart>> = {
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
export const GROWING_KINDS: ReadonlySet<string> = new Set(Object.keys(PLANT_PART_OF_KIND));

/** The IR kind of the rocks that give stone. */
const ROCK_KIND = 'rock';

/** The sections the IR kinds of a graphic's logic type file it in: the growing plants, the rocks that
 *  give stone and the deposits of iron, gold and clay. */
const SECTION_OF_KIND: Readonly<Record<string, ObjectSection>> = {
  ...Object.fromEntries([...GROWING_KINDS].map((kind) => [kind, 'plants'] as const)),
  [ROCK_KIND]: 'rocks',
  iron_mine: 'deposits',
  gold_mine: 'deposits',
  mud_mine: 'deposits',
};

/** The families of „Rośliny” listed among the trees, though no tree: the stumps. Editor design values. */
const PLANT_FAMILY_PARTS: Readonly<Record<string, PlantPart>> = {
  'tree debris big': 'trees',
  'tree debris medium': 'trees',
  'tree debris small': 'trees',
};

/** The part of „Rośliny” a plant shows in by its IR kind and its family: the meadow's grass, flowers and
 *  swamps where neither names another. */
function plantPartOf(kind: string, family: string): PlantPart {
  return PLANT_PART_OF_KIND[kind] ?? PLANT_FAMILY_PARTS[family] ?? 'meadow';
}

/** What a section takes of the graphics no earlier rule takes: those of its edit groups, by the start of
 *  the group's name, and of its families. */
interface SectionRule {
  readonly editGroups: readonly string[];
  readonly families?: readonly string[];
}
/** Sections with their rules, the earlier taking a graphic two would. */
type SectionRules = readonly (readonly [ObjectSection, SectionRule])[];

/** The sections of a themed department: every graphic of one of their edit groups, whatever else it is.
 *  A pack of its own art joins the tree here and in `tree.ts`. */
const THEMED: SectionRules = [
  ['christmasFigures', { editGroups: ['xmas figures'] }],
  ['christmasOrnaments', { editGroups: ['xmas ornaments'] }],
];

/** „Efekty”: fog, waterfalls, shore waves and water ripples, fire, smoke and the butterflies. Of them a
 *  still picture, one bob that does not loop as the crystals of the eighth wonder, is an object. */
const EFFECTS: SectionRule = {
  editGroups: ['effects', 'xMissionCD_effects', 'misc_waves'],
  families: ['butterfly'],
};

/** The sections of the scenery no rule before takes, by edit group and family, a family winning: it
 *  sorts a graphic out of a mixed group. What none takes is an ornament. Editor design values. */
const SCENERY: SectionRules = [
  ['chests', { editGroups: ['chests'] }],
  // The meadow's grass, reeds, ferns, flowers and a blooming herb, which stand for their looks alone,
  // and the swamps, water lilies and stumps of mixed groups.
  [
    'plants',
    { editGroups: ['meadows'], families: ['swamp', 'waterlily', ...Object.keys(PLANT_FAMILY_PARTS)] },
  ],
  // What is left of a quarried rock, and the rocks standing in water.
  ['rocks', { editGroups: ['stones '] }],
  ['houses', { editGroups: ['houses vikings', 'c1 buildings'], families: ['tent'] }],
  ['ruins', { editGroups: ['ruins_', 'c1 ruins'] }],
  [
    'wrecks',
    {
      editGroups: ['misc_shipwrecks', 'misc_skeletons'],
      families: ['broken hull', 'c skeleton skull', 'c skeleton mammoth'],
    },
  ],
  [
    'figures',
    { editGroups: ['misc_storyCreatures', 'misc_sirens', 'xMissionCD_goetter', 'c1 statues', 'c1 figures'] },
  ],
  // The pressure plates open the dungeons' gates.
  [
    'dungeons',
    {
      editGroups: ['misc_dungeon', 'xMissionCD_Dungeon', 'misc_caves', 'misc_triggerplates'],
      families: ['c cave entrance'],
    },
  ],
  ['bridges', { editGroups: ['misc_bridges', 'misc_harbour'], families: ['ice bridge'] }],
];

/** The section of a graphic no rule takes, and of a kind the content lacks. */
export const RESIDUAL_SECTION: ObjectSection = 'ornaments';

/** What the catalogue reads of a landscape graphic to file it. */
export interface GraphicFacts {
  readonly editGroups: readonly string[];
  /** {@link familyOf} its name. */
  readonly family: string;
  /** The IR kind of its logic type; empty for none. */
  readonly logicKind: string;
  /** Whether its picture moves: it loops, or a state of it shows more than one bob. */
  readonly moves: boolean;
  /** Whether it lies on a good's landscape type: a pile. */
  readonly good: boolean;
  /** Whether a placed one may have an owner: the walls and gates. */
  readonly ownable: boolean;
  /** Whether an author rarely places it ({@link hiddenGraphic}). */
  readonly hidden: boolean;
  /** Whether it is a gathering stage's piece: a felled trunk, a dug ore. */
  readonly gathered: boolean;
}

const takes = (rule: SectionRule, { editGroups, family }: GraphicFacts): boolean =>
  rule.families?.includes(family) === true ||
  editGroups.some((group) => rule.editGroups.some((prefix) => group.startsWith(prefix)));

/** The section of `rules` that takes `facts`: by family first, then by edit group. */
function ruledSection(rules: SectionRules, facts: GraphicFacts): ObjectSection | undefined {
  return (
    rules.find(([, rule]) => rule.families?.includes(facts.family) === true)?.[0] ??
    rules.find(([, rule]) => takes(rule, facts))?.[0]
  );
}

/**
 * The section of a landscape graphic: a themed pack's by its edit group, whatever else it is; what an
 * author rarely places; a moving effect; a plant that grows, a rock or a deposit by its IR kind; a pile of
 * a good; a wall a player may own; a gathering stage's piece; then the scenery by edit group and family,
 * and an ornament where none takes it.
 */
export function sectionOf(facts: GraphicFacts): ObjectSection {
  const themed = ruledSection(THEMED, facts);
  if (themed !== undefined) return themed;
  if (facts.hidden) return 'markers';
  if (facts.moves && takes(EFFECTS, facts)) return 'effects';
  const byKind = SECTION_OF_KIND[facts.logicKind];
  if (byKind !== undefined) return byKind;
  if (facts.good) return 'goods';
  if (facts.ownable) return 'walls';
  if (facts.gathered) return 'gathered';
  return ruledSection(SCENERY, facts) ?? RESIDUAL_SECTION;
}

/** The part of `section` a graphic shows in; null in a section without parts. */
export function partOf(section: ObjectSection, { logicKind, family }: GraphicFacts): SectionPart | null {
  if (section === 'plants') return plantPartOf(logicKind, family);
  if (section === 'rocks') return logicKind === ROCK_KIND ? 'stone' : 'stoneless';
  return null;
}

/** Graphics, by name in lower case, whose art is of another family than their name says: the two ship
 *  hulls among the Saracen ruins. Editor design values, from the art. */
const FAMILY_BY_ART: Readonly<Record<string, string>> = {
  'ruin saracen 08': 'broken hull',
  'ruin saracen 14': 'broken hull',
};

/** A number that ends a word of a graphic's name (`beech 01`, `norne fat00`, `wall_h_01`), not one
 *  inside it (`wonder 8th blue`). */
export const NAME_NUMBERS = /\d+(?=[\s_]|$)/g;

/** A graphic's family: its name in lower case, underscores as spaces, without its numbers, or the
 *  family its art belongs to. */
export function familyOf(graphic: string): string {
  const name = graphic.toLowerCase();
  return (
    FAMILY_BY_ART[name] ?? name.replace(NAME_NUMBERS, ' ').replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
  );
}

/** The word of a family's name that makes it the snowy kind of the family without it. */
export const SNOW_WORD = 'snow';

/** The family `family` is the `word` variant of: its name without that word; null for a name without it. */
export function familyWithout(family: string, word: string): string | null {
  const words = family.split(' ');
  return words.includes(word) ? words.filter((each) => each !== word).join(' ') : null;
}

/** The edit group of the players' signs, flags and markers, which the game sets for buildings and
 *  borders and no author places. */
const PLAYER_SIGNS_GROUP = 'misc_signs';
/** The edit group of the pack's test art. */
const DEBUG_GROUP = '_debug';

/** The parts of a graphic's record the hiding reads. */
export interface HiddenGraphic {
  readonly editGroups?: readonly string[] | undefined;
  readonly stageEndTarget?: number | undefined;
  readonly bmd?: string | undefined;
  readonly userFxMatrix?: boolean | undefined;
  readonly frames?: readonly unknown[] | undefined;
}

/**
 * Whether an author rarely places a graphic, which the catalogue files under „Etapy i znaczniki”: the
 * players' signs, flags and markers, a passing state of another kind (a graphic that ends in another, as
 * a falling tree does), a graphic that draws nothing, test art, and a graphic drawn plainly from a bob set
 * of displacement maps, which the shore waves draw only as effects (`displacementSets`), so it shows the
 * raw map.
 */
export function hiddenGraphic(graphic: HiddenGraphic, displacementSets: ReadonlySet<string>): boolean {
  const groups = graphic.editGroups ?? [];
  if (groups.includes(PLAYER_SIGNS_GROUP) || groups.includes(DEBUG_GROUP)) return true;
  if (graphic.stageEndTarget !== undefined || (graphic.frames ?? []).length === 0) return true;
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
