import { z } from 'zod';

/** How many entries a `SetVertexColor` index of an original map addresses: the PCX colour table it
 *  comes from. */
export const VERTEX_PALETTE_ENTRIES = 256;

/** A tint is the `0xRRGGBB` colour a cell's or a landscape object's lit colour is multiplied by, each
 *  channel over {@link TINT_NEUTRAL_CHANNEL}. Maps and the sim hold the colour itself. */
export const TINT_COLOUR_MAX = 0xffffff;
/** The channel value that leaves a colour as it is. */
export const TINT_NEUTRAL_CHANNEL = 128;
/** The tint that changes nothing, which a cell or object no tint was given holds. */
export const NEUTRAL_TINT = 0x808080;

/** The pack's vertex colour table (`vertexcolors.pcx`) as packed `0xRRGGBB` entries, which an original
 *  map's vertex colour indexes: converting a map turns each index into its colour, and the editor
 *  offers the entries. Every entry, or none in a content set built without it. */
export const VertexPalette = z
  .array(z.number().int().min(0).max(TINT_COLOUR_MAX))
  .refine(
    (entries) => entries.length === 0 || entries.length === VERTEX_PALETTE_ENTRIES,
    `a vertex palette holds all ${VERTEX_PALETTE_ENTRIES} entries or none`,
  );
export type VertexPalette = z.infer<typeof VertexPalette>;
