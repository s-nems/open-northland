import { type CellBox, growBox } from '@open-northland/render/data';
import { type EditorTerrain, overlapOf, type ResizeFrame, type TerrainEdit } from '../../model/index.js';
import type { GroundRules } from '../ground-rules.js';
import { terrainUpkeep } from '../terrain-upkeep.js';
import { transitionBake, UNANSWERED } from '../transition-bake.js';
import {
  FRAME_CELLS,
  LAYERS_PER_CELL,
  NO_KIND,
  OVERLAY_REACH,
  ruledLayers,
  type TransitionRules,
  triangleKinds,
} from '../transition-rule.js';
import { triangleRankA, triangleRankB } from '../triangles.js';

/**
 * How far into the map an edge that moved reaches: a triangle's corners lie up to two cells from the
 * edge's cells (one, and one more on a row that sits half a cell over), the rule's frame two more, and
 * the rule's answers {@link OVERLAY_REACH} beyond the ground they read.
 */
const EDGE_REACH = FRAME_CELLS + OVERLAY_REACH + 1;

/** The four sides of a map. */
type Side = 'west' | 'east' | 'north' | 'south';

/**
 * Brings the ground of `after`, the terrain a resize of `before` by `frame` put in place, up to the
 * rules along every side that moved, through `edit`, an edit of `after` (MAP-FORMAT.md "Terrain
 * document"). A triangle whose material, the lowest-priority one of its corners on the map, is not the
 * one it had on the map before takes its new material's pattern, as a stroke bakes it, and every
 * triangle of a new cell does. The overlays of the cells along a moved side take the rule's answer where
 * it answers otherwise than it did on the map before, whose edge and frame lay elsewhere, and every new
 * cell takes it; a hand-picked cell keeps them. Each triangle the edge took from the nodes along it is
 * told to the upkeep, so a roughness exception that rested on it leaves, and the shade and roughness
 * exceptions near the edge leave where their rules came to give their values.
 */
export function settleResizedGround(
  before: EditorTerrain,
  after: EditorTerrain,
  frame: ResizeFrame,
  edit: TerrainEdit,
  rules: GroundRules,
): void {
  const upkeep = terrainUpkeep(after, edit, rules, { protectHandPicked: true });
  const overlays = transitionBake(after, edit, rules.transitions);
  const overlap = overlapOf(before, frame);
  const sides = movedSides(before, frame);
  const strips = sides.map((side) => stripOf(side, overlap, frame));
  const oldRanks = before.names.materials.map((name) => rules.rankOf(name));
  const newRanks = after.names.materials.map((name) => rules.rankOf(name));
  const inside = (column: number, row: number): boolean =>
    column >= overlap.minCol && column <= overlap.maxCol && row >= overlap.minRow && row <= overlap.maxRow;
  const { width, height } = after;
  const { materials } = after.lanes;
  const patternOf = (rank: number, column: number, row: number): number =>
    edit.nameIndex('patterns', rules.patternAt(rank, column, row));

  for (const strip of strips) {
    for (let row = strip.minRow; row <= strip.maxRow; row++) {
      for (let column = strip.minCol; column <= strip.maxCol; column++) {
        const a = triangleRankA(materials, newRanks, width, height, column, row);
        const b = triangleRankB(materials, newRanks, width, height, column, row);
        const kept = inside(column, row);
        const [x, y] = [column - frame.west, row - frame.north];
        const wasA = kept
          ? triangleRankA(before.lanes.materials, oldRanks, before.width, before.height, x, y)
          : -1;
        const wasB = kept
          ? triangleRankB(before.lanes.materials, oldRanks, before.width, before.height, x, y)
          : -1;
        const cell = row * width + column;
        if (a !== wasA) {
          edit.set('groundA', cell, patternOf(a, column, row));
          upkeep.patternChanged(column, row, 'a');
        }
        if (b !== wasB) {
          edit.set('groundB', cell, patternOf(b, column, row));
          upkeep.patternChanged(column, row, 'b');
        }
      }
    }
  }
  // An exception the moved edge can reach stands within its reach of the old map's side: new cells hold none.
  for (const side of sides) {
    const band = bandOf(side, overlap, frame);
    upkeep.groundChanged(band);
    upkeep.elevationChanged(band);
  }
  tellCutTriangles(before, frame, (column, row) => {
    upkeep.patternChanged(column, row, 'a');
    upkeep.patternChanged(column, row, 'b');
  });
  for (const strip of strips)
    overlays.rewriteFrom(strip, ruledBefore(before, strip, frame, rules.transitions));
  upkeep.settle();
}

/** The sides of the map a resize of `before` by `frame` moves: where it gains or loses cells. */
function movedSides(before: EditorTerrain, frame: ResizeFrame): Side[] {
  const sides: Side[] = [];
  if (frame.west !== 0) sides.push('west');
  if (before.width + frame.west !== frame.width) sides.push('east');
  if (frame.north !== 0) sides.push('north');
  if (before.height + frame.north !== frame.height) sides.push('south');
  return sides;
}

/** The cells of the new map along `side` an edge that moved there reaches: its new cells and the old
 *  map's cells within {@link EDGE_REACH} of the old map's side there. */
function stripOf(side: Side, overlap: ReturnType<typeof overlapOf>, frame: ResizeFrame): CellBox {
  const lastCol = frame.width - 1;
  const lastRow = frame.height - 1;
  const whole = { minCol: 0, maxCol: lastCol, minRow: 0, maxRow: lastRow };
  switch (side) {
    case 'west':
      return { ...whole, maxCol: Math.min(lastCol, overlap.minCol + EDGE_REACH - 1) };
    case 'east':
      return { ...whole, minCol: Math.max(0, overlap.maxCol - EDGE_REACH + 1) };
    case 'north':
      return { ...whole, maxRow: Math.min(lastRow, overlap.minRow + EDGE_REACH - 1) };
    case 'south':
      return { ...whole, minRow: Math.max(0, overlap.maxRow - EDGE_REACH + 1) };
  }
}

/** The cells of the new map within {@link EDGE_REACH} of the old map's side along `side`, on both of its
 *  sides: where a moved edge reaches the exceptions and the overlays the old map held. */
function bandOf(side: Side, overlap: ReturnType<typeof overlapOf>, frame: ResizeFrame): CellBox {
  const lastCol = frame.width - 1;
  const lastRow = frame.height - 1;
  const whole = { minCol: 0, maxCol: lastCol, minRow: 0, maxRow: lastRow };
  const around = (edge: number, last: number) => ({
    from: Math.max(0, edge - EDGE_REACH),
    to: Math.min(last, edge + EDGE_REACH),
  });
  switch (side) {
    case 'west': {
      const { from, to } = around(overlap.minCol, lastCol);
      return { ...whole, minCol: from, maxCol: to };
    }
    case 'east': {
      const { from, to } = around(overlap.maxCol, lastCol);
      return { ...whole, minCol: from, maxCol: to };
    }
    case 'north': {
      const { from, to } = around(overlap.minRow, lastRow);
      return { ...whole, minRow: from, maxRow: to };
    }
    case 'south': {
      const { from, to } = around(overlap.maxRow, lastRow);
      return { ...whole, minRow: from, maxRow: to };
    }
  }
}

/**
 * Calls `cut` with each cell of `before` the frame cuts off whose triangles touch a node the new map
 * keeps, in the new map's columns and rows: the ring of cells just past a side that lost cells, one
 * cell wide, since no triangle reaches a node further than one cell from its own.
 */
function tellCutTriangles(
  before: EditorTerrain,
  frame: ResizeFrame,
  cut: (column: number, row: number) => void,
): void {
  const held = (column: number, row: number): boolean => {
    const [x, y] = [column - frame.west, row - frame.north];
    return x >= 0 && y >= 0 && x < before.width && y < before.height;
  };
  const visit = (column: number, row: number): void => {
    if (held(column, row)) cut(column, row);
  };
  for (let column = -1; column <= frame.width; column++) {
    visit(column, -1);
    visit(column, frame.height);
  }
  for (let row = 0; row < frame.height; row++) {
    visit(-1, row);
    visit(frame.width, row);
  }
}

/** The rule's answers for the cells of `strip` on the map before the resize, at the cells they moved
 *  from; {@link UNANSWERED} for a new cell. */
function ruledBefore(
  before: EditorTerrain,
  strip: CellBox,
  frame: ResizeFrame,
  rules: TransitionRules,
): Uint16Array {
  const columns = strip.maxCol - strip.minCol + 1;
  const answers = new Uint16Array(columns * (strip.maxRow - strip.minRow + 1) * LAYERS_PER_CELL).fill(
    UNANSWERED,
  );
  const old: CellBox = {
    minCol: Math.max(0, strip.minCol - frame.west),
    maxCol: Math.min(before.width - 1, strip.maxCol - frame.west),
    minRow: Math.max(0, strip.minRow - frame.north),
    maxRow: Math.min(before.height - 1, strip.maxRow - frame.north),
  };
  if (old.minCol > old.maxCol || old.minRow > old.maxRow) return answers;
  const kinds = before.names.patterns.map((name) => rules.kindOf(name));
  const kindOf = (pattern: number): number => kinds[pattern] ?? NO_KIND;
  const { width, height, lanes } = before;
  const around = growBox(old, OVERLAY_REACH, width, height);
  const read = triangleKinds(
    width,
    around,
    (cell) => kindOf(lanes.groundA[cell] ?? 0),
    (cell) => kindOf(lanes.groundB[cell] ?? 0),
  );
  const ruled = ruledLayers(width, height, read, old, rules.drawn);
  const oldColumns = old.maxCol - old.minCol + 1;
  for (let row = old.minRow; row <= old.maxRow; row++) {
    const from = (row - old.minRow) * oldColumns * LAYERS_PER_CELL;
    const to =
      ((row + frame.north - strip.minRow) * columns + old.minCol + frame.west - strip.minCol) *
      LAYERS_PER_CELL;
    answers.set(ruled.subarray(from, from + oldColumns * LAYERS_PER_CELL), to);
  }
  return answers;
}
