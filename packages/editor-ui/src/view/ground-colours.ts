import { loadPatternColours } from '@open-northland/content/map/minimap-ground';
import {
  type CellBox,
  cellColoursFromGround,
  type SceneGround,
  type TerrainTextureSet,
  writeCellColoursInBox,
} from '@open-northland/render';

/**
 * The colours the ground's pages give the map: one per pattern of the scene's dictionary, and one per
 * cell mixed from its two triangles, which the minimap, the flat layer and the feet of buildings read.
 * The cells are rewritten in place where the ground changed, once the pages of the patterns the
 * dictionary gained have been read.
 */
export interface GroundColours {
  /** A pattern's mean colour by its index in the scene's dictionary; none for a page not read. */
  readonly patterns: readonly (number | undefined)[];
  readonly cells: Uint32Array;
  /** The ground patterns changed inside `box`. */
  changed(box: CellBox): void;
  /** Bring the cells up to the ground; resolves with the box rewritten, null when nothing changed. */
  settle(): Promise<CellBox | null>;
}

/** The smallest box holding both; either may be null. */
export function joinedBox(a: CellBox | null, b: CellBox): CellBox {
  if (a === null) return b;
  return {
    minCol: Math.min(a.minCol, b.minCol),
    maxCol: Math.max(a.maxCol, b.maxCol),
    minRow: Math.min(a.minRow, b.minRow),
    maxRow: Math.max(a.maxRow, b.maxRow),
  };
}

/** Null when the pages give no colours, as under a ground the map's own pages do not draw. */
export async function loadGroundColours(
  width: number,
  height: number,
  ground: SceneGround,
  textures: Pick<TerrainTextureSet, 'groundFor'>,
): Promise<GroundColours | null> {
  const read = (patterns: readonly string[]) =>
    loadPatternColours({ width: 0, height: 0, ground: { patterns, a: [], b: [] } }, textures);
  const first = await read(ground.patterns);
  if (first === null) return null;
  const patterns = [...first];
  const colourOf = (pattern: number): number | undefined => patterns[pattern];
  const cells = cellColoursFromGround(ground, width * height, colourOf);
  let dirty: CellBox | null = null;

  return {
    patterns,
    cells,
    changed(box) {
      dirty = joinedBox(dirty, box);
    },
    async settle() {
      // The dictionary only gains names at its end.
      const known = patterns.length;
      if (ground.patterns.length > known) {
        const gained = await read(ground.patterns.slice(known));
        for (const [index, colour] of (gained ?? []).entries()) patterns[known + index] = colour;
      }
      const box = dirty;
      dirty = null;
      if (box !== null) writeCellColoursInBox(ground, width, box, colourOf, cells);
      return box;
    },
  };
}
