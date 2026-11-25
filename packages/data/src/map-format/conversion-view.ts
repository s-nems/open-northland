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

/** The content rows a converter lifts an original map with, plain JSON and small enough to hand to a
 *  converter that has no IR. */
export interface MapConversionView {
  /** Every `GfxPattern`, in IR order. */
  readonly patterns: readonly ConversionPattern[];
  /** Every `GfxPatternPointType`, in IR order. */
  readonly pointTypes: readonly ConversionPointType[];
}

/** The conversion view of a content set: its rows narrowed to the fields the lift reads. */
export function mapConversionView(ir: {
  readonly gfxPatterns: readonly (Omit<ConversionPattern, 'editName'> & {
    readonly editName?: string | undefined;
  })[];
  readonly gfxPatternPointTypes: readonly ConversionPointType[];
}): MapConversionView {
  return {
    patterns: ir.gfxPatterns.map(({ editName, editGroups, logicType }) => ({
      ...(editName === undefined ? {} : { editName }),
      editGroups: [...editGroups],
      logicType,
    })),
    pointTypes: ir.gfxPatternPointTypes.map(({ name, patternGroup }) => ({ name, patternGroup })),
  };
}
