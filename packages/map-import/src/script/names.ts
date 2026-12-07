import {
  BUILDING_KIND,
  type BuildingIdentity,
  type BuildingLookResolver,
  buildingLooks,
  type ContentJoins,
  contentJoins,
  type MissionNameRef,
  type PeopleIndex,
  peopleIndex,
  peopleTable,
  type VertexPalette,
} from '@open-northland/data';
import { CONTENT_NAME_ALIASES, type ConversionJoinRows } from '@open-northland/map-format';
import { LEGACY_SPELLINGS } from '../legacy-spellings.js';
import { vertexColourOf } from '../terrain/vertex-colours.js';
import { Unstorable } from './report.js';

/** A content record as a document names it, with the type id the game knows it by. */
export interface NamedRecord {
  readonly typeId: number;
  readonly slug: string;
}

/**
 * The records of one kind, reached the ways a script names them. A lookup answers undefined where
 * the game joins the name to nothing, and throws {@link Unstorable} where the game joins it to a
 * record no slug leads back to, which a document cannot name.
 */
export interface NameTable {
  /** The record `name` names, a retired name as the record played in its place. */
  named(name: string): NamedRecord | undefined;
  /** The record of type `typeId`, or undefined where no slug stands for it. */
  typed(typeId: number): NamedRecord | undefined;
  /** Whether the content has a record of type `typeId`, a slug leading back to it or not. */
  recorded(typeId: number): boolean;
  /** The record a script token names: a name, or the bare type id maps author in its place, a
   *  retired id as the record played in its place. */
  resolve(ref: MissionNameRef): NamedRecord | undefined;
}

/** Why a house a script names is none a document names: the game joins its name to no record, or to
 *  a record no building set holds. */
export type HouseMiss = 'nameUnresolved' | 'houseInNoSet';

/** A placed or spawned settler's tribe and trade. */
export interface UnitNames {
  readonly tribe: string;
  readonly job: string;
}

/**
 * The names a script holds, each joined to the slug the content spells it by. A name joins through
 * `contentJoins`, the joins the world build resolves the same names with, and counts as resolved
 * only when its slug leads back to the same record. Each lookup answers undefined for a name the
 * game joins to nothing and throws {@link Unstorable} for one it joins to a record no slug names.
 */
export interface ScriptNames {
  /** A civilization, monster or living animal species, as a rule line names one. */
  readonly tribe: NameTable;
  /** The tribe a placed settler or vehicle names, by its slug alone. */
  readonly placedTribe: NameTable;
  readonly job: NameTable;
  readonly good: NameTable;
  readonly vehicleType: NameTable;
  readonly houseType: NameTable;
  /** The house `name` at `level` as a document names it: the look and stage of the `[GfxHouse]` record
   *  the original's first-match join gives. Throws {@link Unstorable} where that identity names another
   *  record. */
  house(name: string, level: number): BuildingIdentity | HouseMiss;
  /** Whether the house `name` at `level` is a home, which houses the settlers attached to it. */
  isHome(name: string, level: number): boolean;
  /** The `[GfxLandscape]` EditName `name` names. */
  landscape(name: string): string | undefined;
  /** Whether the `[GfxLandscape]` EditName `name` is a closed chest's. */
  isChest(name: string): boolean;
  /** The animal tribe `name` names, with or without a living record. */
  species(name: string): string | undefined;
  /** The `jobExperience` slug of track `typeId`. */
  experienceTrack(typeId: number): string | undefined;
  /** The colour vertex colour index `entry` tints by, undefined for one the palette lacks. */
  tint(entry: number): number | undefined;
  /** The tribe and trade a settler placed or spawned as `tribe` and `job` plays as; throws
   *  {@link Unstorable} where no slug names one of them. */
  unit(tribe: NamedRecord, job: NamedRecord): UnitNames;
  /** The type ids a settler made as tribe `tribe` and trade `job` plays as, a retired trade as its
   *  replacement: what a line kept as numbers holds in their place. */
  playedIds(tribe: number, job: number): { readonly tribe: number; readonly job: number };
  /** The people of the content: what a document names each tribe and job pair by. */
  readonly people: PeopleIndex;
}

/** The names of `rows`, built once for every map a conversion lifts; `chests` are the EditNames of the
 *  closed chests. */
export function scriptNames(
  rows: ConversionJoinRows,
  chests: readonly string[],
  palette: VertexPalette,
): ScriptNames {
  const chestNames = new Set(chests);
  // An original spells a record as the original or as an older pack did.
  const joins = contentJoins(rows, LEGACY_SPELLINGS, CONTENT_NAME_ALIASES);
  const looks = buildingLooks(rows);
  const tribe = nameTable(rows.tribes, (name) => joins.tribe(name) ?? joins.animal(name));
  const job = nameTable(
    rows.jobs,
    (name) => joins.job(name),
    (typeId) => joins.jobId(typeId),
  );
  const landscapeNames = slugsByType(
    rows.landscapeGfx.map((row) => ({ typeId: row.index, id: row.editName })),
  );
  const tracks = slugsByType(rows.jobExperience);
  const tribeSlugs = slugsByType(rows.tribes);
  return {
    tribe,
    placedTribe: nameTable(rows.tribes, (name) => joins.tribe(name)),
    job,
    good: nameTable(rows.goods, (name) => joins.good(name)),
    vehicleType: nameTable(rows.vehicles, (name) => joins.vehicleType(name)),
    houseType: nameTable(rows.buildings, (name) => joins.buildingType(name)),
    house: (name, level) => houseIdentity(joins, looks, name, level),
    isHome: (name, level) => {
      const typeId = joins.buildingBob(name, level)?.typeId;
      return typeId !== undefined && joins.buildingKind(typeId) === BUILDING_KIND.home;
    },
    landscape: (name) => {
      const index = joins.landscape(name);
      if (index === undefined) return undefined;
      const editName = landscapeNames.get(index);
      return faithful(editName !== undefined && joins.landscape(editName) === index ? editName : undefined);
    },
    isChest: (name) => chestNames.has(name),
    species: (name) => {
      const animal = (spelled: string) => joins.animal(spelled) ?? joins.ambientAnimal(spelled);
      const typeId = animal(name);
      if (typeId === undefined) return undefined;
      const slug = tribeSlugs.get(typeId);
      return faithful(slug !== undefined && animal(slug) === typeId ? slug : undefined);
    },
    experienceTrack: (typeId) => tracks.get(typeId),
    tint: (entry) => vertexColourOf(palette, entry),
    unit: (authoredTribe, authoredJob) => {
      const played = joins.unit(authoredTribe.typeId, authoredJob.typeId);
      return { tribe: faithful(tribe.typed(played.tribe)).slug, job: faithful(job.typed(played.job)).slug };
    },
    playedIds: (authoredTribe, authoredJob) => joins.unit(authoredTribe, joins.jobId(authoredJob)),
    people: peopleIndex(peopleTable(rows)),
  };
}

function slugsByType(rows: readonly { readonly typeId: number; readonly id: string }[]): Map<number, string> {
  const slugs = new Map<number, string>();
  for (const { typeId, id } of rows) if (!slugs.has(typeId)) slugs.set(typeId, id);
  return slugs;
}

/** The table of `rows`, whose names join through `join`; an authored id is of the type `played` gives. */
function nameTable(
  rows: readonly { readonly typeId: number; readonly id: string }[],
  join: (name: string) => number | undefined,
  played: (typeId: number) => number = (typeId) => typeId,
): NameTable {
  const slugs = slugsByType(rows);
  const typed = (typeId: number): NamedRecord | undefined => {
    const slug = slugs.get(typeId);
    return slug !== undefined && join(slug) === typeId ? { typeId, slug } : undefined;
  };
  const named = (name: string): NamedRecord | undefined => {
    const typeId = join(name);
    return typeId === undefined ? undefined : faithful(typed(typeId));
  };
  return {
    named,
    typed,
    recorded: (typeId) => slugs.has(typeId),
    resolve: (ref) => (ref.ref === 'id' ? typed(played(ref.id)) : named(ref.name)),
  };
}

function houseIdentity(
  joins: ContentJoins,
  looks: BuildingLookResolver,
  name: string,
  level: number,
): BuildingIdentity | HouseMiss {
  const hit = joins.buildingBob(name, level);
  if (hit === undefined) return 'nameUnresolved';
  const identity = looks.ofRecord(hit.tribeId, hit.editName, level);
  if (identity === undefined) return 'houseInNoSet';
  const back = looks.resolve(identity);
  const same =
    !('miss' in back) &&
    back.typeId === hit.typeId &&
    back.tribeId === hit.tribeId &&
    back.editName === hit.editName &&
    back.level === level;
  return faithful(same ? identity : undefined);
}

/** `name`, a record the game joined, as a document names it; throws where no slug leads back to it. */
function faithful<Name>(name: Name | undefined): Name {
  if (name === undefined) throw new Unstorable('nameUnresolved');
  return name;
}
