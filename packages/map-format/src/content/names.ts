import {
  type BuildingIdentity,
  type BuildingLookMiss,
  type BuildingLookRows,
  buildingLooks,
  type ContentNameAliases,
  type EquipCategory,
  type PeopleRows,
  type PeopleTable,
  peopleTable,
} from '@open-northland/data';
import { materialTable } from '../terrain/materials.js';
import { CONTENT_NAME_ALIASES } from './aliases.js';
import { type ChestRows, chestGraphicNames, type GroundRows, groundView } from './conversion-view.js';

/** One look of a building set: its set, house type, variant where it has one, and how many stages it
 *  has. */
export interface BuildingLookName {
  readonly set: string;
  readonly houseType: string;
  readonly variant?: string;
  readonly stages: number;
}

/**
 * The goods a placed person may hold: each equippable good with the slot it fills, and for each job
 * whose person may hold any, the goods he may hold from the start. A job absent holds nothing. The
 * game's rule decides who holds what; this lists its answers.
 */
export interface MapEquipmentNames {
  readonly goods: readonly { readonly good: string; readonly slot: EquipCategory }[];
  readonly holders: readonly { readonly job: string; readonly goods: readonly string[] }[];
}

/** What the game's rules let the people a map places hold and be, as lists of their answers. */
export interface MapPeopleRules {
  readonly equipment: MapEquipmentNames;
  /** The jobs whose person may take a hit point pool and a drawn size of his own; a job absent keeps
   *  his stage's, as a baby or a child does. */
  readonly bodies: readonly string[];
}

/**
 * Every name of the running data pack a map document may hold, plain JSON so it crosses to a worker.
 * A name is spelled as the content spells it: a slug is a record's `id`, the others are EditNames.
 */
export interface MapContentNames {
  /** Civilizations, monsters and animal species. */
  readonly tribes: readonly string[];
  /** The tribes with an animal record, living or not. */
  readonly species: readonly string[];
  /** The monster species, each a monster tribe's form ({@link people}' `monsters`). */
  readonly monsters: readonly string[];
  /** Every job, which the people rules below are keyed by; a map names a person by {@link people}. */
  readonly jobs: readonly string[];
  /** Who a map may place: each person job with the identity that names it, the soldier class each
   *  people fights a weapon as, the jobs each people offers and the monster species. */
  readonly people: PeopleTable;
  readonly goods: readonly string[];
  readonly vehicles: readonly string[];
  /** House types. */
  readonly buildings: readonly string[];
  /** Each building type id's house type, where the content lists it; absent for synthetic names. */
  readonly buildingTypes?: Readonly<Record<number, string>>;
  /** `jobExperience` tracks. */
  readonly experienceTracks: readonly string[];
  /** `randompalette.ini` recipes. */
  readonly palettes: readonly string[];
  /** Building set ids, which the pack never renames. */
  readonly buildingSets: readonly string[];
  /** Every look a building may name with its set, house type, variant and stage. */
  readonly buildingLooks: readonly BuildingLookName[];
  /** `[GfxLandscape]` EditNames. */
  readonly landscape: readonly string[];
  /** The landscape EditNames a closed chest stands as. */
  readonly chests: readonly string[];
  /** `GfxPattern` EditNames. */
  readonly patterns: readonly string[];
  /** `GfxPatternTransition` EditNames. */
  readonly transitions: readonly string[];
  /** The ground materials: each pattern's smallest edit group. */
  readonly materials: readonly string[];
  /** The game's rules of what a placed person may hold and be, or null where a build does not know
   *  them: the checks that read them are left to the game. */
  readonly equipment: MapEquipmentNames | null;
  readonly bodies: readonly string[] | null;
  /** The names the pack published and renamed since, which a map read with this pack holds as the
   *  name each has now. */
  readonly aliases: ContentNameAliases;
}

interface Slug {
  readonly id?: string | undefined;
}
interface EditName {
  readonly editName?: string | undefined;
}

/** The content lanes the names are read from. */
export interface ContentNameRows extends GroundRows, ChestRows {
  readonly tribes: NonNullable<PeopleRows['tribes']>;
  /** The `animaltypes` records, whose tribes are species. */
  readonly animals: readonly { readonly tribeType?: number | undefined }[];
  readonly jobs: NonNullable<PeopleRows['jobs']>;
  readonly goods: NonNullable<PeopleRows['goods']>;
  readonly vehicles: readonly (Slug & { readonly jobId?: number | undefined })[];
  readonly weapons: NonNullable<PeopleRows['weapons']>;
  readonly buildings: NonNullable<BuildingLookRows['buildings']>;
  readonly jobExperience: readonly Slug[];
  readonly humanPalettes: { readonly recipes: readonly { readonly name: string }[] };
  readonly buildingSets: NonNullable<BuildingLookRows['buildingSets']>;
  readonly buildingLooks: NonNullable<BuildingLookRows['buildingLooks']>;
  readonly landscapeGfx: readonly (EditName & { readonly logicType: number })[];
  readonly gfxPatternTransitions: readonly EditName[];
}

/** The names of a content set, each once, in content order, with what its people may hold and be. */
export function mapContentNames(ir: ContentNameRows, people: MapPeopleRules | null): MapContentNames {
  const animalTribes = new Set<number | undefined>();
  for (const { tribeType } of ir.animals) if (tribeType !== undefined) animalTribes.add(tribeType);
  const looks = buildingLooks(ir);
  const table = peopleTable(ir);
  return {
    tribes: slugs(ir.tribes),
    species: slugs(ir.tribes.filter((tribe) => animalTribes.has(tribe.typeId))),
    monsters: table.monsters.map((monster) => monster.species),
    jobs: slugs(ir.jobs),
    people: table,
    goods: slugs(ir.goods),
    vehicles: slugs(ir.vehicles),
    buildings: slugs(ir.buildings),
    buildingTypes: Object.fromEntries(
      ir.buildings.flatMap((row) =>
        row.id !== undefined && row.typeId !== undefined ? [[row.typeId, row.id]] : [],
      ),
    ),
    experienceTracks: slugs(ir.jobExperience),
    palettes: unique(ir.humanPalettes.recipes.map((recipe) => recipe.name)),
    buildingSets: looks.sets.map((set) => set.id),
    buildingLooks: looks.sets.flatMap((set) =>
      looks.looksOf(set.id).map(({ houseType, variant, stageLevels }) => ({
        set: set.id,
        houseType,
        ...(variant === undefined ? {} : { variant }),
        stages: stageLevels.length,
      })),
    ),
    landscape: editNames(ir.landscapeGfx),
    chests: chestGraphicNames(ir),
    patterns: editNames(ir.gfxPatterns),
    transitions: editNames(ir.gfxPatternTransitions),
    materials: [...materialTable(groundView(ir)).names],
    equipment: people?.equipment ?? null,
    bodies: people?.bodies ?? null,
    aliases: CONTENT_NAME_ALIASES,
  };
}

const unique = (names: readonly (string | undefined)[]): string[] => [
  ...new Set(names.filter((name) => name !== undefined)),
];
const slugs = (rows: readonly Slug[]): string[] => unique(rows.map((row) => row.id));
const editNames = (rows: readonly EditName[]): string[] => unique(rows.map((row) => row.editName));

/** The record a look of the names view stands for: the view names looks, not the records behind them. */
const UNNAMED_RECORD = { tribeId: 0, editName: '' } as const;

/**
 * What a building's identity names among the looks of `names`: how many stages its look has, or why it
 * names none. The pack's own resolver decides, over the looks as the view lists them.
 */
export function namedBuildingLooks(
  names: Pick<MapContentNames, 'buildings' | 'buildingSets' | 'buildingLooks'>,
): (identity: BuildingIdentity) => { readonly stages: number } | BuildingLookMiss {
  const typeIds = new Map(names.buildings.map((id, typeId) => [id, typeId]));
  const looks = buildingLooks({
    buildings: names.buildings.map((id, typeId) => ({ id, typeId })),
    buildingSets: names.buildingSets.map((id) => ({ id })),
    buildingLooks: names.buildingLooks.flatMap(({ set, houseType, variant, stages }) => {
      const typeId = typeIds.get(houseType);
      if (typeId === undefined) return [];
      const stageLevels = Array.from({ length: stages }, (_, stage) => stage);
      return [{ set, typeId, variant, record: UNNAMED_RECORD, stageLevels }];
    }),
  });
  return (identity) => {
    const look = looks.resolve(identity);
    return 'miss' in look ? look : { stages: look.stages };
  };
}
