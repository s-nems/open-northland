/** Current IR schema version and the only stamp {@link IrManifest} accepts. Bump on any schema change,
 *  a new lane included: generated content is regenerated, never read with a lane defaulted. */
export const IR_VERSION = 111 as const;
