import { type ContentJoins, contentJoins, type MissionNameRef } from '@open-northland/data';
import type { ConversionJoinRows } from '@open-northland/data/map-format';

/** A content record as a document names it, with the type id the game knows it by. */
export interface NamedRecord {
  readonly typeId: number;
  readonly slug: string;
}

/** The records of one kind, reached the ways a script names them. */
export interface NameTable {
  /** The record `name` names, a retired name as the record played in its place. */
  named(name: string): NamedRecord | undefined;
  /** The record of type `typeId`. */
  typed(typeId: number): NamedRecord | undefined;
  /** The record a script token names: a name, or the bare type id maps author in its place, a
   *  retired id as the record played in its place. */
  resolve(ref: MissionNameRef): NamedRecord | undefined;
}

/** A placed or spawned settler's tribe and trade. */
export interface UnitNames {
  readonly tribe: string;
  readonly job: string;
}

/**
 * The names a script holds, each joined to the slug the content spells it by. A name joins through
 * `contentJoins`, the joins the world build resolves the same names with, and counts as resolved
 * only when its slug leads back to the same record.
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
  /** The `[GfxHouse]` EditName of the house `name` at `level`. */
  house(name: string, level: number): string | undefined;
  /** The `[GfxLandscape]` EditName `name` names. */
  landscape(name: string): string | undefined;
  /** The animal tribe `name` names, with or without a living record. */
  species(name: string): string | undefined;
  /** The `jobExperience` slug of track `typeId`. */
  experienceTrack(typeId: number): string | undefined;
  /** The tribe and trade a settler placed or spawned as `tribe` and `job` plays as. */
  unit(tribe: NamedRecord, job: NamedRecord): UnitNames;
}

/** The names of `rows`, built once for every map a conversion lifts. */
export function scriptNames(rows: ConversionJoinRows): ScriptNames {
  const joins = contentJoins(rows);
  const tribe = nameTable(rows.tribes, (name) => joins.tribe(name) ?? joins.species(name));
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
    house: (name, level) => houseName(joins, name, level),
    landscape: (name) => {
      const index = joins.landscape(name);
      const editName = index === undefined ? undefined : landscapeNames.get(index);
      return editName !== undefined && joins.landscape(editName) === index ? editName : undefined;
    },
    species: (name) => {
      const typeId = joins.species(name) ?? joins.ambientSpecies(name);
      return typeId === undefined ? undefined : tribeSlugs.get(typeId);
    },
    experienceTrack: (typeId) => tracks.get(typeId),
    unit: (authoredTribe, authoredJob) => {
      const played = joins.unit(authoredTribe.typeId, authoredJob.typeId);
      // A pair the content plays as another names records the content has.
      return {
        tribe: tribe.typed(played.tribe)?.slug ?? authoredTribe.slug,
        job: job.typed(played.job)?.slug ?? authoredJob.slug,
      };
    },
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
    return typeId === undefined ? undefined : typed(typeId);
  };
  return { named, typed, resolve: (ref) => (ref.ref === 'id' ? typed(played(ref.id)) : named(ref.name)) };
}

function houseName(joins: ContentJoins, name: string, level: number): string | undefined {
  const hit = joins.buildingBob(name, level);
  if (hit === undefined) return undefined;
  const back = joins.buildingBob(hit.editName, level);
  return back?.typeId === hit.typeId && back.tribeId === hit.tribeId ? hit.editName : undefined;
}
