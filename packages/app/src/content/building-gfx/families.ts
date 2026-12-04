/**
 * The decoded tree atlas bound to the `resource` kind - `ls_trees.bmd` recoloured with the `tree_yew01`
 * palette, the `[GfxLandscape] "yew 01"` record's binding from `landscapes.cif`. It lives in its own
 * frame-id space (493 bobs), so it binds as a per-kind layer. {@link TREE_BOB} 60 is that record's first
 * full-grown frame, a 101×111 tree anchored at its base (source basis "Tree bob").
 */
export const TREE_ATLAS = 'ls_trees.tree_yew01';
export const TREE_BOB = 60;

/** The default building atlas kept as its `(bmd, palette)` parts; {@link HOUSE_ATLAS} is the served stem. */
const HOUSE_BMD = 'ls_houses_viking.bmd';
const HOUSE_PALETTE = 'house01';

/**
 * The decoded building atlas bound to the `building` kind - `ls_houses_viking.bmd` recoloured with the
 * `house01` palette (the `[GfxHouse]` viking records from the mod's `budynki12/houses/houses.ini`). Like the
 * tree it lives in its own frame-id space (135 bobs), so it binds as a per-kind layer. {@link HOUSE_BOB} 11
 * is the "viking home" record's first finished growth stage (213×198 anchored at its base), serving only as
 * the render-side default for a look without art (source basis "Building bob").
 */
export const HOUSE_ATLAS = `ls_houses_viking.${HOUSE_PALETTE}`;
export const HOUSE_BOB = 11;
/**
 * Render scale for the building kind - native, because the tile pitch is calibrated to the art. Decoded bob
 * sizes differ a lot (well 63×88, home 299×340), so a uniform scale keeps their real relative proportions.
 */
export const BUILDING_SCALE = 1;

/** The `LogicTribeType` of the default building family's skin, and the sheet's base tribe (viking 1). */
export const VIKING_TRIBE = 1;

export const DEFAULT_BUILDING_FAMILY = { bmdBasename: HOUSE_BMD, paletteName: HOUSE_PALETTE } as const;
