import { VERTEX_PALETTE_ENTRIES, type VertexPalette } from '@open-northland/data';
import { assertPaletteBytes } from '@open-northland/formats/image';
import { decodePcx } from '@open-northland/formats/pcx';
import type { SourceRoots } from '../../roots.js';
import { readShippedSourceFile } from '../source-files.js';

/** The picture whose colour table an original map's vertex colour indexes; its raster is irrelevant. */
const VERTEX_PALETTE_PCX = 'Data/engine2d/bin/palettes/misc/vertexcolors.pcx';

/** The vertex colour table as packed `0xRRGGBB` entries; throws when the mod ships none. */
export async function loadVertexPalette(roots: SourceRoots): Promise<VertexPalette> {
  const { palette } = decodePcx(await readShippedSourceFile(roots, VERTEX_PALETTE_PCX));
  if (palette === undefined) throw new Error(`${VERTEX_PALETTE_PCX} carries no colour table`);
  assertPaletteBytes(palette, 'vertex palette');
  const colors: number[] = [];
  for (let i = 0; i < VERTEX_PALETTE_ENTRIES; i++) {
    colors.push(((palette[3 * i] ?? 0) << 16) | ((palette[3 * i + 1] ?? 0) << 8) | (palette[3 * i + 2] ?? 0));
  }
  return colors;
}
