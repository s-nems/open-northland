import type { ContentNameAliases, EquipCategory } from '@open-northland/data';
import { materialTable } from '../terrain/materials.js';
import { CONTENT_NAME_ALIASES } from './aliases.js';
import { type ChestRows, chestGraphicNames, type GroundRows, groundView } from './conversion-view.js';

/** A `[GfxHouse]` EditName and the levels its chain has. */
export interface HouseName {
  readonly name: string;
  readonly levels: readonly number[];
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
  readonly jobs: readonly string[];
  readonly goods: readonly string[];
  readonly vehicles: readonly string[];
  /** House types. */
  readonly buildings: readonly string[];
  /** `jobExperience` tracks. */
  readonly experienceTracks: readonly string[];
  /** `randompalette.ini` recipes. */
  readonly palettes: readonly string[];
  readonly houses: readonly HouseName[];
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
  readonly equipment: MapEquipmentNames;
  readonly bodies: readonly string[];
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
  readonly tribes: readonly (Slug & { readonly typeId?: number | undefined })[];
  readonly animals: readonly { readonly tribeType?: number | undefined }[];
  readonly jobs: readonly Slug[];
  readonly goods: readonly Slug[];
  readonly vehicles: readonly Slug[];
  readonly buildings: readonly Slug[];
  readonly jobExperience: readonly Slug[];
  readonly humanPalettes: { readonly recipes: readonly { readonly name: string }[] };
  readonly buildingBobs: readonly (EditName & { readonly level?: number | undefined })[];
  readonly landscapeGfx: readonly (EditName & { readonly logicType: number })[];
  readonly gfxPatternTransitions: readonly EditName[];
}

/** The names of a content set, each once, in content order, with what its people may hold and be. */
export function mapContentNames(ir: ContentNameRows, people: MapPeopleRules): MapContentNames {
  const animalTribes = new Set<number | undefined>();
  for (const { tribeType } of ir.animals) if (tribeType !== undefined) animalTribes.add(tribeType);
  const levelsByHouse = new Map<string, Set<number>>();
  for (const { editName, level } of ir.buildingBobs) {
    if (editName === undefined) continue;
    const levels = levelsByHouse.get(editName) ?? new Set();
    levelsByHouse.set(editName, levels.add(level ?? 0));
  }
  return {
    tribes: slugs(ir.tribes),
    species: slugs(ir.tribes.filter((tribe) => animalTribes.has(tribe.typeId))),
    jobs: slugs(ir.jobs),
    goods: slugs(ir.goods),
    vehicles: slugs(ir.vehicles),
    buildings: slugs(ir.buildings),
    experienceTracks: slugs(ir.jobExperience),
    palettes: unique(ir.humanPalettes.recipes.map((recipe) => recipe.name)),
    houses: [...levelsByHouse].map(([name, levels]) => ({ name, levels: [...levels].sort((a, b) => a - b) })),
    landscape: editNames(ir.landscapeGfx),
    chests: chestGraphicNames(ir),
    patterns: editNames(ir.gfxPatterns),
    transitions: editNames(ir.gfxPatternTransitions),
    materials: [...materialTable(groundView(ir)).names],
    equipment: people.equipment,
    bodies: people.bodies,
    aliases: CONTENT_NAME_ALIASES,
  };
}

const unique = (names: readonly (string | undefined)[]): string[] => [
  ...new Set(names.filter((name) => name !== undefined)),
];
const slugs = (rows: readonly Slug[]): string[] => unique(rows.map((row) => row.id));
const editNames = (rows: readonly EditName[]): string[] => unique(rows.map((row) => row.editName));
