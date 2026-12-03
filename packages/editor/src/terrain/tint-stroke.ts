import { GROUND_LAND, HALF_CELLS_PER_CELL, VERTEX_PALETTE_ENTRIES } from '@open-northland/data';
import type { GroundTable } from '@open-northland/map-format';
import type { EditorTerrain, TerrainEdit } from '../model/index.js';
import type { BrushStamp } from './brush.js';
import { groundKindsIn } from './ground-kinds.js';

/** The entry of the vertex colour table a cell holds untinted, which „Bez barwy” writes. */
export const NO_TINT = 0;

/** „Barwa”: the table entry it writes, and „Tylko ląd”. */
export interface TintTool {
  readonly kind: 'tint';
  readonly entry: number;
  /** On, a cell whose vertex is not land keeps its tint, as a rule's tint of the land only leaves it. */
  readonly landOnly: boolean;
}

interface TintStroke {
  stamp(stamp: BrushStamp): void;
}

/**
 * „Barwa” over one terrain edit: each covered cell takes the entry. With „Tylko ląd” a cell whose
 * vertex node the ground lattice does not give the land kind is left, as a `tintArea` line of the
 * land only reads the kind of a cell's vertex node. Throws for an entry the table does not hold.
 */
export function tintStroke(
  terrain: EditorTerrain,
  edit: TerrainEdit,
  grounds: GroundTable,
  { entry, landOnly }: TintTool,
): TintStroke {
  if (!Number.isInteger(entry) || entry < NO_TINT || entry >= VERTEX_PALETTE_ENTRIES)
    throw new RangeError(`tint stroke: no entry ${entry} in the vertex colour table`);
  const { width, lanes } = terrain;
  return {
    stamp({ cells, box }) {
      const kinds = landOnly
        ? groundKindsIn(terrain, grounds, {
            minHx: box.minCol * HALF_CELLS_PER_CELL,
            maxHx: box.maxCol * HALF_CELLS_PER_CELL + 1,
            minHy: box.minRow * HALF_CELLS_PER_CELL,
            maxHy: box.maxRow * HALF_CELLS_PER_CELL,
          })
        : null;
      for (const cell of cells) {
        if (lanes.tints[cell] === entry) continue;
        if (kinds !== null) {
          const column = cell % width;
          const row = (cell - column) / width;
          const hx = column * HALF_CELLS_PER_CELL + (row & 1);
          if (kinds.kindAt(hx, row * HALF_CELLS_PER_CELL) !== GROUND_LAND) continue;
        }
        edit.set('tints', cell, entry);
      }
    },
  };
}
