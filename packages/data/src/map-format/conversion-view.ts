import { z } from 'zod';

/** A ground pattern as the lift reads it: `GfxPattern` narrowed to its name, edit groups and logic type. */
export interface ConversionPattern {
  readonly editName?: string;
  readonly editGroups: readonly string[];
  readonly logicType: number;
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

/** The content rows a converter lifts an original map with, plain JSON and small enough to hand to a
 *  converter that has no IR. */
export interface MapConversionView {
  /** Every `GfxPattern`, in IR order. */
  readonly patterns: readonly ConversionPattern[];
  /** Every `GfxPatternPointType`, in IR order. */
  readonly pointTypes: readonly ConversionPointType[];
  /** Every `TrianglePatternType`, in IR order. */
  readonly triangleTypes: readonly ConversionTriangleType[];
}

const id = z.number().int().nonnegative();

/** The view as a converter without the IR reads it from the file the content build writes. */
export const MapConversionView = z.strictObject({
  patterns: z.array(
    z.strictObject({
      editName: z.string().exactOptional(),
      editGroups: z.array(z.string()),
      logicType: id,
    }),
  ),
  pointTypes: z.array(z.strictObject({ name: z.string(), patternGroup: z.string() })),
  triangleTypes: z.array(
    z.strictObject({ type: id, isWater: z.boolean(), humanCanWalkOn: z.boolean(), moveResistance: id }),
  ),
}) satisfies z.ZodType<MapConversionView>;

/** Where the content build writes the view of IR version `irVersion`, relative to the content root; the
 *  catalogue API reads it at the same path under its data directory. */
export function mapConversionViewPath(irVersion: number): string {
  return `map-conversion-view/${irVersion}.json`;
}

/** The content lanes the conversion view is made from. */
export interface ConversionRows {
  readonly gfxPatterns: readonly (Omit<ConversionPattern, 'editName'> & {
    readonly editName?: string | undefined;
  })[];
  readonly gfxPatternPointTypes: readonly ConversionPointType[];
  readonly trianglePatternTypes: readonly ConversionTriangleType[];
}

/** The conversion view of a content set: its rows narrowed to the fields the lift reads. */
export function mapConversionView(ir: ConversionRows): MapConversionView {
  return {
    patterns: ir.gfxPatterns.map(({ editName, editGroups, logicType }) => ({
      ...(editName === undefined ? {} : { editName }),
      editGroups: [...editGroups],
      logicType,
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
