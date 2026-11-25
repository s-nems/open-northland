import { type CellBox, growBox } from '@open-northland/render/data';
import type { EditorTerrain, TerrainEdit } from '../model/index.js';
import type { ExceptionUpkeep } from './exception-upkeep.js';
import type { GroundRules } from './ground-rules.js';
import { triangleRankA, triangleRankB, VERTEX_NEIGHBOURS, vertexNeighbour } from './triangles.js';

/** What one stroke paints. */
export interface GroundPaint {
  /** The material's name, one of the content's (`GroundRules.materials`). */
  readonly material: string;
  /**
   * Whether a painted vertex also gives the material to each of its six neighbours that ranks below
   * it, as a brush stamp does: a triangle shows the lowest of its corners, so without the step one
   * vertex of a high material changes nothing. A fill of a selection paints its vertices alone.
   */
  readonly spread: boolean;
}

/**
 * The ground painting of one terrain edit, such as a brush stroke of many stamps, in one material.
 * Vertices only ever turn into that material, so a triangle never comes back to a material it left,
 * and baking stamp by stamp gives the ground that one comparison of the map before and after the
 * stroke gives.
 */
export interface GroundStroke {
  /**
   * Paints the vertices of the cells `cells` (indexes into the cell lanes) and bakes the ground
   * around them: a triangle whose material, the lowest-priority one of its corners, changed takes
   * the pattern its new material has at its cell; any other triangle keeps its pattern, so imported
   * ground the rules do not give back stays. Throws a RangeError for a cell off the map.
   */
  paint(cells: ArrayLike<number>): void;
}

/** Marks of a vertex in the box a paint looks at. */
const PAINTED = 1;
const SPREAD_TO = 2;
/** In place of a triangle's rank: the paint left its material as it was. */
const UNCHANGED = 0xffff;

/** A box that grows by the cells put into it. */
interface Bounds {
  minCol: number;
  maxCol: number;
  minRow: number;
  maxRow: number;
}

const emptyBounds = (): Bounds => ({
  minCol: Infinity,
  maxCol: -Infinity,
  minRow: Infinity,
  maxRow: -Infinity,
});

function include(bounds: Bounds, column: number, row: number): void {
  if (column < bounds.minCol) bounds.minCol = column;
  if (column > bounds.maxCol) bounds.maxCol = column;
  if (row < bounds.minRow) bounds.minRow = row;
  if (row > bounds.maxRow) bounds.maxRow = row;
}

/**
 * A stroke that paints `paint` on `terrain` through `edit`, baking by `rules` and telling `upkeep`
 * the ground it changed. Throws a RangeError for a material the content lacks.
 */
export function groundStroke(
  terrain: EditorTerrain,
  edit: TerrainEdit,
  rules: GroundRules,
  upkeep: ExceptionUpkeep,
  paint: GroundPaint,
): GroundStroke {
  const { width, height, lanes, names } = terrain;
  const { materials, groundA, groundB } = lanes;
  if (!rules.materials.some(({ name }) => name === paint.material))
    throw new RangeError(`ground stroke: the content has no material ${paint.material}`);
  const rank = rules.rankOf(paint.material);
  /** The rank of each name of the terrain's material dictionary, which only grows while the edit runs. */
  const ranks: number[] = [];
  const knowRanks = (): void => {
    for (let at = ranks.length; at < names.materials.length; at++)
      ranks.push(rules.rankOf(names.materials[at] ?? ''));
  };
  /** The stroke material's index in the terrain's dictionary, -1 until the terrain holds it. */
  let own = names.materials.indexOf(paint.material);
  let marks = new Uint8Array(0);
  let ranksA = new Uint16Array(0);
  let ranksB = new Uint16Array(0);

  /**
   * Marks, in the box `around`, the vertices of `cells` and, when the stroke spreads, their
   * lower-ranked neighbours, and returns the box of the marked vertices that hold another material.
   */
  const mark = (cells: ArrayLike<number>, around: CellBox): Bounds => {
    const columns = around.maxCol - around.minCol + 1;
    const at = (cell: number): number => {
      const column = cell % width;
      return ((cell - column) / width - around.minRow) * columns + column - around.minCol;
    };
    const changing = emptyBounds();
    const take = (cell: number, as: number): void => {
      marks[at(cell)] = as;
      if (materials[cell] === own) return;
      const column = cell % width;
      include(changing, column, (cell - column) / width);
    };
    for (let i = 0; i < cells.length; i++) take(cells[i] ?? 0, PAINTED);
    if (!paint.spread) return changing;
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i] ?? 0;
      const column = cell % width;
      const row = (cell - column) / width;
      for (const step of VERTEX_NEIGHBOURS) {
        const beside = vertexNeighbour(width, height, column, row, step);
        if (beside === -1 || marks[at(beside)] !== 0) continue;
        if ((ranks[materials[beside] ?? 0] ?? 0) > rank) take(beside, SPREAD_TO);
      }
    }
    return changing;
  };

  /** Writes the stroke's material on the marked vertices of `around` inside `changing`. */
  const writeMaterials = (around: CellBox, changing: CellBox): void => {
    if (own === -1) {
      own = edit.nameIndex('materials', paint.material);
      knowRanks();
    }
    const columns = around.maxCol - around.minCol + 1;
    for (let row = changing.minRow; row <= changing.maxRow; row++) {
      const first = row * width;
      edit.keep('materials', first + changing.minCol, first + changing.maxCol + 1);
      const marked = (row - around.minRow) * columns - around.minCol;
      for (let column = changing.minCol; column <= changing.maxCol; column++) {
        if (marks[marked + column] !== 0) materials[first + column] = own;
      }
    }
  };

  /** The index of the pattern of the material of `ofRank` at a cell in the terrain's dictionary. */
  const patternOf = (ofRank: number, column: number, row: number): number =>
    edit.nameIndex('patterns', rules.patternAt(ofRank, column, row));

  /**
   * Gives the triangles of `box` whose rank is no longer the one `ranksA` and `ranksB` hold their
   * new material's pattern, and returns the box of the cells it wrote.
   */
  const bake = (box: CellBox): Bounds => {
    const columns = box.maxCol - box.minCol + 1;
    const baked = emptyBounds();
    for (let row = box.minRow; row <= box.maxRow; row++) {
      const first = row * width;
      const kept = (row - box.minRow) * columns - box.minCol;
      const changed = emptyBounds();
      for (let column = box.minCol; column <= box.maxCol; column++) {
        const a = triangleRankA(materials, ranks, width, height, column, row);
        const b = triangleRankB(materials, ranks, width, height, column, row);
        const changedA = a !== ranksA[kept + column];
        const changedB = b !== ranksB[kept + column];
        ranksA[kept + column] = changedA ? a : UNCHANGED;
        ranksB[kept + column] = changedB ? b : UNCHANGED;
        if (changedA || changedB) include(changed, column, row);
      }
      if (changed.minCol > changed.maxCol) continue;
      edit.keep('groundA', first + changed.minCol, first + changed.maxCol + 1);
      edit.keep('groundB', first + changed.minCol, first + changed.maxCol + 1);
      for (let column = changed.minCol; column <= changed.maxCol; column++) {
        const a = ranksA[kept + column] ?? UNCHANGED;
        const b = ranksB[kept + column] ?? UNCHANGED;
        if (a !== UNCHANGED) groundA[first + column] = patternOf(a, column, row);
        if (b !== UNCHANGED)
          groundB[first + column] = a === b ? (groundA[first + column] ?? 0) : patternOf(b, column, row);
      }
      include(baked, changed.minCol, row);
      include(baked, changed.maxCol, row);
    }
    return baked;
  };

  return {
    paint(cells) {
      if (cells.length === 0) return;
      const painted = emptyBounds();
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i] ?? -1;
        if (!Number.isInteger(cell) || cell < 0 || cell >= materials.length)
          throw new RangeError(`ground stroke: no cell ${cell} on a map of ${materials.length}`);
        const column = cell % width;
        include(painted, column, (cell - column) / width);
      }
      knowRanks();
      const around = paint.spread ? growBox(painted, 1, width, height) : painted;
      const size = (around.maxCol - around.minCol + 1) * (around.maxRow - around.minRow + 1);
      if (marks.length < size) marks = new Uint8Array(size);
      else marks.fill(0, 0, size);
      const changing = mark(cells, around);
      if (changing.minCol > changing.maxCol) return;
      // A changed vertex is a corner of triangles of its own cell and of the cells beside it.
      const box = growBox(changing, 1, width, height);
      const columns = box.maxCol - box.minCol + 1;
      const triangles = columns * (box.maxRow - box.minRow + 1);
      if (ranksA.length < triangles) {
        ranksA = new Uint16Array(triangles);
        ranksB = new Uint16Array(triangles);
      }
      for (let row = box.minRow; row <= box.maxRow; row++) {
        const kept = (row - box.minRow) * columns - box.minCol;
        for (let column = box.minCol; column <= box.maxCol; column++) {
          ranksA[kept + column] = triangleRankA(materials, ranks, width, height, column, row);
          ranksB[kept + column] = triangleRankB(materials, ranks, width, height, column, row);
        }
      }
      writeMaterials(around, changing);
      const baked = bake(box);
      if (baked.minCol <= baked.maxCol) upkeep.groundChanged(baked);
    },
  };
}
