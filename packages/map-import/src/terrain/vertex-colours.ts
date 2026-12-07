import { NEUTRAL_TINT, type VertexPalette } from '@open-northland/data';

/** The vertex colour index an original map leaves a cell untinted with. */
const UNTINTED_ENTRY = 0;

/** The colour vertex colour index `entry` of an original map tints by in `palette`: neutral for the
 *  untinted entry, undefined for one the palette lacks. */
export function vertexColourOf(palette: VertexPalette, entry: number): number | undefined {
  return entry === UNTINTED_ENTRY ? NEUTRAL_TINT : palette[entry];
}

/** The colour of each cell an original map tints by `entries`; a cell whose entry `palette` lacks goes
 *  untinted, named once to `warn`. */
export function cellColours(
  entries: readonly number[],
  palette: VertexPalette,
  warn: (message: string) => void,
): Uint32Array {
  const colours = new Uint32Array(entries.length);
  const missing = new Set<number>();
  for (let cell = 0; cell < entries.length; cell++) {
    const entry = entries[cell] ?? UNTINTED_ENTRY;
    const colour = vertexColourOf(palette, entry);
    if (colour === undefined) missing.add(entry);
    colours[cell] = colour ?? NEUTRAL_TINT;
  }
  if (missing.size > 0)
    warn(`vertex colour entries the content's palette lacks, lifted untinted: ${[...missing].join(', ')}`);
  return colours;
}
