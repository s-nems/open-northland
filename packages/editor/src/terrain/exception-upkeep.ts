import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import {
  type GroundTable,
  MIN_CONTINENT_NODES,
  roughnessInBox,
  shadeRule,
} from '@open-northland/data/map-format';
import type { CellBox } from '@open-northland/render/data';
import {
  type EditorTerrain,
  IN_SET,
  NO_ROUGHNESS_EXCEPTION,
  NO_SHADE_EXCEPTION,
  type NodeBox,
  type TerrainEdit,
} from '../model/index.js';

/**
 * Keeps the `shade` and `roughness` lanes of one terrain edit in canonical form (FORMAT.md
 * "Canonical form"): an exception holds its value through the edit, and where the edit made its rule
 * give that very value, it leaves the lane.
 */
export interface ExceptionUpkeep {
  /** The ground patterns of cells inside `box` changed. */
  groundChanged(box: CellBox): void;
  /** The heights of cells inside `box` changed. */
  elevationChanged(box: CellBox): void;
  /** Once, after the edit's last write and before its `finish`. */
  settle(): void;
}

/** How far below and west of a cell the shading rule reads a height. */
const SHADE_ROWS_BELOW = 2;
const SHADE_COLUMNS_WEST = 2;

/** The inclusive box of cells whose shade a change of the ground patterns inside `box` can move: a
 *  cell's shade reads the six triangles at its vertex, of its own row and the row above. */
export function shadeReachOfGround(box: CellBox, width: number, height: number): CellBox {
  return clip(
    { ...box, minCol: box.minCol - 1, maxCol: box.maxCol + 1, maxRow: box.maxRow + 1 },
    width,
    height,
  );
}

/** The inclusive box of cells whose shade a change of the heights inside `box` can move: a cell's
 *  shade reads heights up to two rows below it and two columns west. */
export function shadeReachOfElevation(box: CellBox, width: number, height: number): CellBox {
  return clip(
    { ...box, minRow: box.minRow - SHADE_ROWS_BELOW, maxCol: box.maxCol + SHADE_COLUMNS_WEST },
    width,
    height,
  );
}

/**
 * The nodes a triangle of a cell touches reach this far around the cell's centre node: one node west
 * and two east of it, two rows down.
 */
const TRIANGLE_NODES_WEST = 1;
const TRIANGLE_NODES_EAST = 2;
const TRIANGLE_NODE_ROWS = 2;

/** The side of the squares of nodes the roughness rule is computed in at a time, an editor design
 *  value: one pass of the rule serves the exceptions that lie together. */
const SETTLE_SQUARE_NODES = 32;

/** `nodes` by the square of {@link SETTLE_SQUARE_NODES} they lie in, each group with its own box. */
function squares(
  nodes: Iterable<number>,
  nodeWidth: number,
): Iterable<{ readonly box: NodeBox; readonly nodes: readonly number[] }> {
  const groups = new Map<number, { box: NodeBox; nodes: number[] }>();
  const squaresPerRow = Math.ceil(nodeWidth / SETTLE_SQUARE_NODES);
  for (const node of nodes) {
    const hx = node % nodeWidth;
    const hy = (node - hx) / nodeWidth;
    const square =
      Math.floor(hy / SETTLE_SQUARE_NODES) * squaresPerRow + Math.floor(hx / SETTLE_SQUARE_NODES);
    const group = groups.get(square);
    if (group === undefined) {
      groups.set(square, { box: { minHx: hx, maxHx: hx, minHy: hy, maxHy: hy }, nodes: [node] });
      continue;
    }
    group.nodes.push(node);
    group.box = {
      minHx: Math.min(group.box.minHx, hx),
      maxHx: Math.max(group.box.maxHx, hx),
      minHy: Math.min(group.box.minHy, hy),
      maxHy: Math.max(group.box.maxHy, hy),
    };
  }
  return groups.values();
}

/**
 * The upkeep of the exceptions of `terrain` through `edit`, their rules read over `grounds`. It notes
 * the exceptions each change can reach as the change is told, and compares them with their rules in
 * `settle`, so a stroke pays for the exceptions near it once.
 */
export function exceptionUpkeep(
  terrain: EditorTerrain,
  edit: TerrainEdit,
  grounds: GroundTable,
): ExceptionUpkeep {
  const { width, height, lanes } = terrain;
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  const nodeHeight = height * HALF_CELLS_PER_CELL;
  /** The cells and nodes that held an exception where a change could reach its rule. */
  const shadeCells = new Set<number>();
  const roughNodes = new Set<number>();
  const noteShade = ({ minCol, maxCol, minRow, maxRow }: CellBox): void => {
    for (let row = minRow; row <= maxRow; row++) {
      for (let cell = row * width + minCol; cell <= row * width + maxCol; cell++) {
        if (lanes.shade[cell] !== NO_SHADE_EXCEPTION) shadeCells.add(cell);
      }
    }
  };
  /**
   * Notes the roughness exceptions a change of the patterns inside `box` can reach: the nodes its
   * triangles touch, whose kind and mean cost they give, and the nodes within the size of the
   * smallest continent of those, which a region growing or shrinking past that size takes along.
   */
  const noteRoughness = ({ minCol, maxCol, minRow, maxRow }: CellBox): void => {
    const minHx = Math.max(0, minCol * HALF_CELLS_PER_CELL - TRIANGLE_NODES_WEST - MIN_CONTINENT_NODES);
    const maxHx = Math.min(
      nodeWidth - 1,
      maxCol * HALF_CELLS_PER_CELL + 1 + TRIANGLE_NODES_EAST + MIN_CONTINENT_NODES,
    );
    const minHy = Math.max(0, minRow * HALF_CELLS_PER_CELL - MIN_CONTINENT_NODES);
    const maxHy = Math.min(
      nodeHeight - 1,
      maxRow * HALF_CELLS_PER_CELL + TRIANGLE_NODE_ROWS + MIN_CONTINENT_NODES,
    );
    for (let hy = minHy; hy <= maxHy; hy++) {
      for (let node = hy * nodeWidth + minHx; node <= hy * nodeWidth + maxHx; node++) {
        if (lanes.roughness[node] !== NO_ROUGHNESS_EXCEPTION) roughNodes.add(node);
      }
    }
  };
  return {
    groundChanged(box) {
      noteShade(shadeReachOfGround(box, width, height));
      noteRoughness(box);
    },
    elevationChanged(box) {
      noteShade(shadeReachOfElevation(box, width, height));
    },
    settle() {
      const ground = { patterns: terrain.names.patterns, a: lanes.groundA, b: lanes.groundB };
      const shadeAt = shadeRule({ width, height, elevation: lanes.elevation, ground }, grounds);
      for (const cell of shadeCells) {
        const column = cell % width;
        if (lanes.shade[cell] === shadeAt(column, (cell - column) / width))
          edit.set('shade', cell, NO_SHADE_EXCEPTION);
      }
      for (const { box, nodes } of squares(roughNodes, nodeWidth)) {
        const roads = { nodes: nodes.filter((node) => lanes.roads[node] === IN_SET) };
        const rule = roughnessInBox({ width, height, ground, roads }, grounds, box);
        const columns = box.maxHx - box.minHx + 1;
        for (const node of nodes) {
          const hx = node % nodeWidth;
          const at = ((node - hx) / nodeWidth - box.minHy) * columns + hx - box.minHx;
          if (lanes.roughness[node] === rule[at]) edit.set('roughness', node, NO_ROUGHNESS_EXCEPTION);
        }
      }
      shadeCells.clear();
      roughNodes.clear();
    },
  };
}

function clip(box: CellBox, width: number, height: number): CellBox {
  return {
    minCol: Math.max(0, box.minCol),
    maxCol: Math.min(width - 1, box.maxCol),
    minRow: Math.max(0, box.minRow),
    maxRow: Math.min(height - 1, box.maxRow),
  };
}
