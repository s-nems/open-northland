import { GROUND_LAND, HALF_CELLS_PER_CELL, TINT_COLOUR_MAX } from '@open-northland/data';
import type { GroundTable } from '@open-northland/map-format';
import type { EditorTerrain, TerrainEdit } from '../model/index.js';
import type { BrushStamp } from './brush.js';
import { groundKindsIn } from './ground-kinds.js';

/** „Barwa”: the colour it writes, `NEUTRAL_TINT` for „Bez barwy”, and „Tylko ląd”. */
export interface TintTool {
  readonly kind: 'tint';
  readonly colour: number;
  /** On, a cell whose vertex is not land keeps its tint, as a rule's tint of the land only leaves it. */
  readonly landOnly: boolean;
}

interface TintStroke {
  stamp(stamp: BrushStamp): void;
}

/**
 * „Barwa” over one terrain edit: each covered cell takes the colour. With „Tylko ląd” a cell whose
 * vertex node the ground lattice does not give the land kind is left, as a `tintArea` line of the
 * land only reads the kind of a cell's vertex node. Throws for a value that is no `0xRRGGBB` colour.
 */
export function tintStroke(
  terrain: EditorTerrain,
  edit: TerrainEdit,
  grounds: GroundTable,
  { colour, landOnly }: TintTool,
): TintStroke {
  assertTintColour(colour, 'tint stroke');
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
        if (lanes.tints[cell] === colour) continue;
        if (kinds !== null) {
          const column = cell % width;
          const row = (cell - column) / width;
          const hx = column * HALF_CELLS_PER_CELL + (row & 1);
          if (kinds.kindAt(hx, row * HALF_CELLS_PER_CELL) !== GROUND_LAND) continue;
        }
        edit.set('tints', cell, colour);
      }
    },
  };
}

/** Throws, naming `what`, unless `colour` is a `0xRRGGBB` colour. */
export function assertTintColour(colour: number, what: string): void {
  if (!Number.isInteger(colour) || colour < 0 || colour > TINT_COLOUR_MAX)
    throw new RangeError(`${what}: ${colour} is no 0xRRGGBB colour`);
}
