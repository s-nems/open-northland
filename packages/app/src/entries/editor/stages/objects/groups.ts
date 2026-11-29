/** The parts „Inne” shows apart, in their order. */
export const OTHER_GROUPS = ['gathered', 'dungeon', 'plants', 'bridges', 'rest'] as const;
/** The parts „Ozdoby” shows apart, in their order. */
export const DECOR_GROUPS = ['ruins', 'wrecks', 'figures', 'ornaments'] as const;
/** A part of „Inne” or of „Ozdoby”. */
export type OtherGroup = (typeof OTHER_GROUPS)[number] | (typeof DECOR_GROUPS)[number];

/** What a graphic of „Inne” or „Ozdoby” is, as the catalogue reads it. */
export interface OtherGraphic {
  /** A stage of a gatherer's work, as a felled trunk. */
  readonly gathered: boolean;
  readonly editGroups: readonly string[];
  /** Its family: the graphic's name in lower case without its numbers. */
  readonly family: string;
}

/** The content's edit groups that make a part, by the start of the group's name. */
const EDIT_GROUP_PARTS: readonly (readonly [prefix: string, part: OtherGroup])[] = [
  ['meadows', 'plants'],
  ['misc_bridges', 'bridges'],
  ['misc_harbour', 'bridges'],
  ['misc_dungeon', 'dungeon'],
  ['xMissionCD_Dungeon', 'dungeon'],
  ['misc_caves', 'dungeon'],
  ['ruins_', 'ruins'],
  ['misc_shipwrecks', 'wrecks'],
  ['misc_skeletons', 'wrecks'],
  ['misc_storyCreatures', 'figures'],
  ['misc_sirens', 'figures'],
  ['xMissionCD_goetter', 'figures'],
];

/** Families of the parts of „Inne” that sit in mixed edit groups. Editor design values. */
const FAMILY_PARTS: Readonly<Record<string, OtherGroup>> = {
  'ice bridge': 'bridges',
  swamp: 'plants',
  waterlily: 'plants',
  'tree debris big': 'plants',
  'tree debris medium': 'plants',
  'tree debris small': 'plants',
};

/** The part of „Inne” or „Ozdoby” a graphic shows in: gathered pieces first, then the part its family or
 *  edit group names, and the rest of its category. */
export function otherGroupOf(graphic: OtherGraphic, decor: boolean): OtherGroup {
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
