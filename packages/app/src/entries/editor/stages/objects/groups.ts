/** The parts „Inne” shows apart, in their order. */
export const OTHER_GROUPS = ['chests', 'walls', 'plants', 'bridges', 'ruins', 'decor', 'rest'] as const;
export type OtherGroup = (typeof OTHER_GROUPS)[number];

/** What a graphic of „Inne” is, as the catalogue reads it. */
export interface OtherGraphic {
  /** A chest or a stage of a gatherer's work, as a felled trunk. */
  readonly gathered: boolean;
  /** A player may own it: a wall or a gate. */
  readonly ownable: boolean;
  readonly editGroups: readonly string[];
  /** Its family: the graphic's name in lower case without its numbers. */
  readonly family: string;
  /** It stands on any ground. */
  readonly anywhere: boolean;
}

/** The content's edit groups that make a part, by the start of the group's name. */
const EDIT_GROUP_PARTS: readonly (readonly [prefix: string, part: OtherGroup])[] = [
  ['meadows', 'plants'],
  ['misc_bridges', 'bridges'],
  ['misc_harbour', 'bridges'],
  ['ruins_', 'ruins'],
  ['misc_skeletons', 'ruins'],
  ['misc_shipwrecks', 'ruins'],
];

/** Families of walls, doors and gates, which the content's edit groups mix with pillars, stones and
 *  creatures. Editor design values over the content's graphics. */
const WALL_FAMILIES: ReadonlySet<string> = new Set([
  'asgard tor front',
  'asgard tor left',
  'asgard tor right',
  'asgard walls front',
  'asgard walls left',
  'asgard walls right',
  'basic wall h',
  'basic wall v',
  'cross wall',
  'door metall closed',
  'door metall open',
  'door metall open half',
  'door wood closed',
  'door wood open',
  'door wood open half',
  'dungeon gate',
  'dungeon gate closed',
  'dungeon gate open',
  'grid wall h',
  'grid wall v',
  'icedungeon inv',
  'icedungeon metall front',
  'icedungeon metall front open',
  'icedungeon metall side',
  'icedungeon metall side open',
  'icedungeon outer',
  'icedungeon wall',
  'icedungeon wood front',
  'icedungeon wood front open',
  'icedungeon wood side',
  'icedungeon wood side open',
  'invert wall h',
  'invert wall statue',
  'snake gate',
]);

/** Families of the other parts that sit in mixed edit groups. Editor design values. */
const FAMILY_PARTS: Readonly<Record<string, OtherGroup>> = {
  'ice bridge': 'bridges',
  swamp: 'plants',
  waterlily: 'plants',
  'tree debris big': 'plants',
  'tree debris medium': 'plants',
  'tree debris small': 'plants',
  cadaver: 'ruins',
};

/** The part of „Inne” a graphic shows in: chests and gathered pieces first, then walls, then the part its family or edit
 *  group names, decor that stands anywhere, and the rest. */
export function otherGroupOf(graphic: OtherGraphic): OtherGroup {
  if (graphic.gathered) return 'chests';
  if (graphic.ownable || WALL_FAMILIES.has(graphic.family)) return 'walls';
  const byFamily = FAMILY_PARTS[graphic.family];
  if (byFamily !== undefined) return byFamily;
  const byGroup = EDIT_GROUP_PARTS.find(([prefix]) =>
    graphic.editGroups.some((group) => group.startsWith(prefix)),
  );
  if (byGroup !== undefined) return byGroup[1];
  return graphic.anywhere ? 'decor' : 'rest';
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
