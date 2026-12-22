import { CHEST_LANDSCAPE_SLUG, TribeKind, VertexPalette } from '@open-northland/data';
import { z } from 'zod';

/** A ground pattern as the lift and the ground rules read it: `GfxPattern` narrowed to its name, edit
 *  groups, logic type and whether its material's blocks repeat whole. */
export interface ConversionPattern {
  readonly editName?: string;
  readonly editGroups: readonly string[];
  readonly logicType: number;
  readonly seamless?: true;
}

/** A transition point type as the lift reads it: `GfxPatternPointType` without its provenance. */
export interface ConversionPointType {
  readonly name: string;
  readonly patternGroup: string;
}

/** A triangle's logic type as the computed lanes read it: `TrianglePatternType` narrowed to the walk,
 *  water and walking-cost fields. */
export interface ConversionTriangleType {
  readonly type: number;
  readonly isWater: boolean;
  readonly humanCanWalkOn: boolean;
  readonly moveResistance: number;
}

/** A content record a script names by its slug or, where the two differ, by its display name. */
export interface ConversionNamedType {
  readonly typeId: number;
  readonly id: string;
  readonly name?: string;
}

/**
 * The content rows a script's names join through (`contentJoins`): the lanes of `AuthoredJoinRows`
 * narrowed to the fields the joins read, each without the rows that lack a name or an id, the
 * building sets with the looks a joined house record is named by (`buildingLooks`), the heroes and
 * monster species a figure or task names, the experience tracks a placed person's experience names
 * by number, and what the people table reads (`peopleTable`): a tribe's permitted jobs and houses, a
 * job's base, a vehicle's crew job and the weapon bindings.
 */
export interface ConversionJoinRows {
  /** Every named `[GfxHouse]` record, in IR order. */
  readonly buildingBobs: readonly {
    readonly editName: string;
    readonly level: number;
    readonly typeId: number;
    readonly tribeId: number;
  }[];
  readonly buildingSets: readonly { readonly id: string; readonly nation?: number }[];
  /** Every look, in IR order, with the house record and the record levels it names. */
  readonly buildingLooks: readonly {
    readonly set: string;
    readonly typeId: number;
    readonly variant?: string;
    readonly record: { readonly tribeId: number; readonly editName: string };
    readonly stageLevels: readonly number[];
  }[];
  readonly buildings: readonly { readonly typeId: number; readonly id: string; readonly kind?: string }[];
  readonly jobs: readonly (ConversionNamedType & { readonly baseJob?: number })[];
  readonly tribes: readonly (ConversionNamedType & {
    readonly kind: TribeKind;
    readonly permissions?: ConversionPermissions;
    readonly monster?: ConversionMonster;
  })[];
  readonly goods: readonly ConversionNamedType[];
  readonly vehicles: readonly (ConversionNamedType & { readonly jobId?: number })[];
  /** The named heroes, by the name a map gives each. */
  readonly heroes: readonly { readonly typeId: number; readonly id: string }[];
  /** The monster species, by the name a map gives each. */
  readonly species: readonly { readonly typeId: number; readonly id: string }[];
  readonly landscapeGfx: readonly { readonly index: number; readonly editName: string }[];
  /** The tribes with an animal record; one without a living adult is drawn and never simulated. */
  readonly animals: readonly { readonly tribeType: number; readonly hitpointsAdult: number }[];
  /** The job each tribe fights a weapon good as. */
  readonly weapons: readonly {
    readonly tribeType: number;
    readonly goodType: number;
    readonly jobType: number;
  }[];
  readonly jobExperience: readonly { readonly typeId: number; readonly id: string }[];
}

/** The jobs and house types a tribe may take, by type id. */
export interface ConversionPermissions {
  readonly job: readonly number[];
  readonly house: readonly number[];
}

/** A monster tribe's forms: the job each species is played as. */
export interface ConversionMonster {
  readonly forms: readonly { readonly jobType: number; readonly species: string }[];
}

/** The content rows a converter lifts an original map with, plain JSON and small enough to hand to a
 *  converter that has no IR. */
export interface MapConversionView {
  /** Every `GfxPattern`, in IR order. */
  readonly patterns: readonly ConversionPattern[];
  /** Every `GfxPatternPointType`, in IR order. */
  readonly pointTypes: readonly ConversionPointType[];
  /** Every `TrianglePatternType`, in IR order. */
  readonly triangleTypes: readonly ConversionTriangleType[];
  /** The `[GfxLandscape]` EditNames a closed chest stands as ({@link chestGraphicNames}). */
  readonly chests: readonly string[];
  /** The `0xRRGGBB` colour of each vertex colour index an original map tints by; empty in a content
   *  set without the table. */
  readonly vertexPalette: VertexPalette;
  readonly joins: ConversionJoinRows;
}

/** A ground pattern as the editor's ground rules read it: the view's fields and its `GfxTexture`
 *  page, null where the record names none. The conversion view leaves the page out. */
export interface GroundPattern extends ConversionPattern {
  readonly texture: string | null;
}

/** The ground rows of a content set, which the editor's ground rules read. */
export interface GroundView extends Pick<MapConversionView, 'pointTypes' | 'triangleTypes'> {
  readonly patterns: readonly GroundPattern[];
}

const id = z.number().int().nonnegative();
const namedType = z.strictObject({ typeId: id, id: z.string(), name: z.string().exactOptional() });

/** The view as a converter without the IR reads it from the file the content build writes. */
export const MapConversionView = z.strictObject({
  patterns: z.array(
    z.strictObject({
      editName: z.string().exactOptional(),
      editGroups: z.array(z.string()),
      logicType: id,
      seamless: z.literal(true).exactOptional(),
    }),
  ),
  pointTypes: z.array(z.strictObject({ name: z.string(), patternGroup: z.string() })),
  triangleTypes: z.array(
    z.strictObject({ type: id, isWater: z.boolean(), humanCanWalkOn: z.boolean(), moveResistance: id }),
  ),
  chests: z.array(z.string()),
  vertexPalette: VertexPalette,
  joins: z.strictObject({
    buildingBobs: z.array(z.strictObject({ editName: z.string(), level: id, typeId: id, tribeId: id })),
    buildingSets: z.array(z.strictObject({ id: z.string(), nation: id.exactOptional() })),
    buildingLooks: z.array(
      z.strictObject({
        set: z.string(),
        typeId: id,
        variant: z.string().exactOptional(),
        record: z.strictObject({ tribeId: id, editName: z.string() }),
        stageLevels: z.array(id),
      }),
    ),
    buildings: z.array(z.strictObject({ typeId: id, id: z.string(), kind: z.string().exactOptional() })),
    jobs: z.array(namedType.extend({ baseJob: id.exactOptional() })),
    tribes: z.array(
      namedType.extend({
        kind: TribeKind,
        permissions: z.strictObject({ job: z.array(id), house: z.array(id) }).exactOptional(),
        monster: z
          .strictObject({ forms: z.array(z.strictObject({ jobType: id, species: z.string() })) })
          .exactOptional(),
      }),
    ),
    goods: z.array(namedType),
    vehicles: z.array(namedType.extend({ jobId: id.exactOptional() })),
    heroes: z.array(z.strictObject({ typeId: id, id: z.string() })),
    species: z.array(z.strictObject({ typeId: id, id: z.string() })),
    landscapeGfx: z.array(z.strictObject({ index: id, editName: z.string() })),
    animals: z.array(z.strictObject({ tribeType: id, hitpointsAdult: id })),
    weapons: z.array(z.strictObject({ tribeType: id, goodType: id, jobType: id })),
    jobExperience: z.array(z.strictObject({ typeId: id, id: z.string() })),
  }),
}) satisfies z.ZodType<MapConversionView>;

/** Where the content build writes the view of IR version `irVersion`, relative to the content root; the
 *  catalogue API reads it at the same path under its data directory. */
export function mapConversionViewPath(irVersion: number): string {
  return `map-conversion-view/${irVersion}.json`;
}

/** The content lanes the ground rows are made from. */
export interface GroundRows {
  readonly gfxPatterns: readonly (Omit<ConversionPattern, 'editName' | 'seamless'> & {
    readonly editName?: string | undefined;
    readonly seamless?: true | undefined;
    readonly texture?: string | undefined;
  })[];
  readonly gfxPatternPointTypes: readonly ConversionPointType[];
  readonly trianglePatternTypes: readonly ConversionTriangleType[];
}

interface NamedTypeRow {
  readonly typeId?: number | undefined;
  readonly id?: string | undefined;
  readonly name?: string | undefined;
}

/** The content lanes a chest's graphics join through: the landscape types, and each graphic's type. */
export interface ChestRows {
  readonly landscape: readonly { readonly typeId?: number | undefined; readonly id?: string | undefined }[];
  readonly landscapeGfx: readonly { readonly editName?: string | undefined; readonly logicType: number }[];
}

const CHEST_SLUGS: ReadonlySet<string | undefined> = new Set(Object.values(CHEST_LANDSCAPE_SLUG));

/** The EditNames whose graphic, the first of the name as the game joins a map's name, is of a chest
 *  kind's landscape type: the closed chests, whose contents a terrain's `objects.chests` names. */
export function chestGraphicNames({ landscape, landscapeGfx }: ChestRows): string[] {
  const chestTypes = new Set(
    landscape.flatMap(({ typeId, id }) => (typeId !== undefined && CHEST_SLUGS.has(id) ? [typeId] : [])),
  );
  const firstType = new Map<string, number>();
  for (const { editName, logicType } of landscapeGfx)
    if (editName !== undefined && !firstType.has(editName)) firstType.set(editName, logicType);
  return [...firstType].flatMap(([name, logicType]) => (chestTypes.has(logicType) ? [name] : []));
}

/** The content lanes the conversion view is made from. */
export interface ConversionRows extends GroundRows, ChestRows {
  readonly vertexPalette: VertexPalette;
  readonly buildingBobs: readonly {
    readonly editName?: string | undefined;
    readonly level?: number | undefined;
    readonly typeId?: number | undefined;
    readonly tribeId?: number | undefined;
  }[];
  readonly buildingSets: readonly { readonly id: string; readonly nation?: number | undefined }[];
  readonly buildingLooks: readonly {
    readonly set: string;
    readonly typeId: number;
    readonly variant?: string | undefined;
    readonly record: { readonly tribeId: number; readonly editName: string };
    readonly stageLevels: readonly number[];
  }[];
  readonly buildings: readonly (NamedTypeRow & { readonly kind?: string | undefined })[];
  readonly jobs: readonly (NamedTypeRow & { readonly baseJob?: number | undefined })[];
  readonly tribes: readonly (NamedTypeRow & {
    readonly kind: TribeKind;
    readonly permissions?: ConversionPermissions | undefined;
    readonly monster?: ConversionMonster | undefined;
  })[];
  readonly goods: readonly NamedTypeRow[];
  readonly vehicles: readonly (NamedTypeRow & { readonly jobId?: number | undefined })[];
  readonly heroes: readonly NamedTypeRow[];
  readonly species: readonly NamedTypeRow[];
  readonly landscapeGfx: readonly {
    readonly index: number;
    readonly editName?: string | undefined;
    readonly logicType: number;
  }[];
  readonly animals: readonly {
    readonly tribeType?: number | undefined;
    readonly hitpointsAdult?: number | undefined;
  }[];
  readonly weapons: readonly {
    readonly tribeType?: number | undefined;
    readonly goodType?: number | undefined;
    readonly jobType?: number | undefined;
  }[];
  readonly jobExperience: readonly NamedTypeRow[];
}

/** The ground rows of a content set, narrowed to the fields the lift and the ground rules read. */
export function groundView(ir: GroundRows): GroundView {
  return {
    patterns: ir.gfxPatterns.map(({ editName, editGroups, logicType, seamless, texture }) => ({
      ...(editName === undefined ? {} : { editName }),
      editGroups: [...editGroups],
      logicType,
      ...(seamless === true ? { seamless } : {}),
      texture: texture ?? null,
    })),
    pointTypes: ir.gfxPatternPointTypes.map(({ name, patternGroup }) => ({ name, patternGroup })),
    triangleTypes: ir.trianglePatternTypes.map(({ type, isWater, humanCanWalkOn, moveResistance }) => ({
      type,
      isWater,
      humanCanWalkOn,
      moveResistance,
    })),
  };
}

/** The records of `rows` that have a type id and a slug, each with what `more` reads of it beside; a
 *  display name equal to the slug is left out. */
function namedTypes<Row extends NamedTypeRow, More extends object = Record<never, never>>(
  rows: readonly Row[],
  more?: (row: Row) => More,
): (ConversionNamedType & More)[] {
  return rows.flatMap((row) => {
    const { typeId, id: slug, name } = row;
    if (typeId === undefined || slug === undefined) return [];
    const named = { typeId, id: slug, ...(name === undefined || name === slug ? {} : { name }) };
    return [{ ...named, ...(more?.(row) ?? ({} as More)) }];
  });
}

/** The conversion view of a content set: its rows narrowed to the fields the lift reads. */
export function mapConversionView(ir: ConversionRows): MapConversionView {
  const { patterns, pointTypes, triangleTypes } = groundView(ir);
  return {
    patterns: patterns.map(({ texture: _, ...pattern }) => pattern),
    pointTypes,
    triangleTypes,
    chests: chestGraphicNames(ir),
    vertexPalette: [...ir.vertexPalette],
    joins: {
      buildingBobs: ir.buildingBobs.flatMap(({ editName, level, typeId, tribeId }) =>
        editName === undefined || typeId === undefined
          ? []
          : [{ editName, level: level ?? 0, typeId, tribeId: tribeId ?? 0 }],
      ),
      buildingSets: ir.buildingSets.map(({ id: set, nation }) => ({
        id: set,
        ...(nation === undefined ? {} : { nation }),
      })),
      buildingLooks: ir.buildingLooks.map(({ set, typeId, variant, record, stageLevels }) => ({
        set,
        typeId,
        ...(variant === undefined ? {} : { variant }),
        record: { tribeId: record.tribeId, editName: record.editName },
        stageLevels: [...stageLevels],
      })),
      buildings: ir.buildings.flatMap(({ typeId, id: slug, kind }) =>
        typeId === undefined || slug === undefined
          ? []
          : [{ typeId, id: slug, ...(kind === undefined ? {} : { kind }) }],
      ),
      jobs: namedTypes(ir.jobs, ({ baseJob }) => (baseJob === undefined ? {} : { baseJob })),
      tribes: namedTypes(ir.tribes, ({ kind, permissions, monster }) => ({
        kind,
        ...(permissions === undefined
          ? {}
          : { permissions: { job: [...permissions.job], house: [...permissions.house] } }),
        ...(monster === undefined
          ? {}
          : { monster: { forms: monster.forms.map(({ jobType, species }) => ({ jobType, species })) } }),
      })),
      goods: namedTypes(ir.goods),
      vehicles: namedTypes(ir.vehicles, ({ jobId }) => (jobId === undefined ? {} : { jobId })),
      heroes: ir.heroes.flatMap(({ typeId, id: slug }) =>
        typeId === undefined || slug === undefined ? [] : [{ typeId, id: slug }],
      ),
      species: ir.species.flatMap(({ typeId, id: slug }) =>
        typeId === undefined || slug === undefined ? [] : [{ typeId, id: slug }],
      ),
      landscapeGfx: ir.landscapeGfx.flatMap(({ index, editName }) =>
        editName === undefined ? [] : [{ index, editName }],
      ),
      animals: ir.animals.flatMap(({ tribeType, hitpointsAdult }) =>
        tribeType === undefined ? [] : [{ tribeType, hitpointsAdult: hitpointsAdult ?? 0 }],
      ),
      weapons: ir.weapons.flatMap(({ tribeType, goodType, jobType }) =>
        tribeType === undefined || goodType === undefined || jobType === undefined
          ? []
          : [{ tribeType, goodType, jobType }],
      ),
      jobExperience: ir.jobExperience.flatMap(({ typeId, id: slug }) =>
        typeId === undefined || slug === undefined ? [] : [{ typeId, id: slug }],
      ),
    },
  };
}
