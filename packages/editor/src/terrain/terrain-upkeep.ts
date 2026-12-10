import {
  HALF_CELLS_PER_CELL,
  type NodeBox,
  TRIANGLE_A_NODES,
  TRIANGLE_B_NODES,
  TRIANGLE_NODE_SPAN,
} from '@open-northland/data';
import { MIN_CONTINENT_NODES, roughnessInBox, shadeRule } from '@open-northland/map-format';
import { type CellBox, growBox } from '@open-northland/render/data';
import {
  type Bounds,
  type EditorTerrain,
  emptyBounds,
  IN_SET,
  include,
  NO_ROUGHNESS_EXCEPTION,
  NO_SHADE_EXCEPTION,
  nodeBoxOf,
  OUT_OF_SET,
  type TerrainEdit,
} from '../model/index.js';
import type { GroundRules } from './ground-rules.js';
import { transitionBake } from './transition-bake.js';
import { OVERLAY_REACH } from './transition-rule.js';
import { VERTEX_NEIGHBOURS, vertexNeighbour } from './triangles.js';

/** How one terrain edit treats the cells an author corrected by hand. */
interface UpkeepOptions {
  /**
   * „Chroń ręcznie poprawione pola”: on, a cell in `picks` keeps its transitions, a `shade` exception
   * and a `roughness` exception their values under the brush, the latter also where the ground under
   * its node changes. Off, a cell the brush covers and each of its six neighbours leaves `picks`, takes
   * the transition rule's overlays and drops its `shade` exception, and a `roughness` exception on a
   * node of a triangle whose pattern changed leaves the lane.
   */
  readonly protectHandPicked: boolean;
}

/**
 * Keeps what follows from the ground and the heights of one terrain edit (MAP-FORMAT.md "Terrain
 * document", "Canonical form"). Transition overlays follow the ground around them. An exception
 * holds its value through the edit and leaves the lane where the edit made its rule give that very
 * value, or where {@link UpkeepOptions} gives it up.
 */
export interface TerrainUpkeep {
  /** The brush covered the vertices of the cells `cells`, whatever it changed there. */
  covered(cells: ArrayLike<number>): void;
  /** The pattern of triangle `a` or `b` of the cell `(column, row)` changed. */
  patternChanged(column: number, row: number, triangle: 'a' | 'b'): void;
  /** The ground patterns of cells inside `box` changed, each already told to `patternChanged`. */
  groundChanged(box: CellBox): void;
  /** The heights of cells inside `box` changed. */
  elevationChanged(box: CellBox): void;
  /** The road was laid or lifted on `nodes`, which the roughness rule reads there alone. */
  roadsChanged(nodes: ArrayLike<number>): void;
  /**
   * The writes after the one under way change no vertex above row `row`, as a fill written band by band
   * of whole rows says of each band: the transitions of the rows whose ground a later write can still
   * reach wait for it, so each row is rewritten once. Every row waiting is rewritten by `settle`.
   */
  writesFrom(row: number): void;
  /** Once, after the edit's last write and before its `finish`. */
  settle(): void;
}

function joinBoxes(a: CellBox, b: CellBox): CellBox {
  return {
    minCol: Math.min(a.minCol, b.minCol),
    maxCol: Math.max(a.maxCol, b.maxCol),
    minRow: Math.min(a.minRow, b.minRow),
    maxRow: Math.max(a.maxRow, b.maxRow),
  };
}

/** How far below and west of a cell the shading rule reads a height. */
const SHADE_ROWS_BELOW = 2;
const SHADE_COLUMNS_WEST = 2;

/** The inclusive box of cells whose shade a change of the ground patterns inside `box` can move: a
 *  cell's shade reads the six triangles at its vertex, of its own row and the row above. */
export function shadeReachOfGround(box: CellBox, width: number, height: number): CellBox {
  const reach = { ...box, minCol: box.minCol - 1, maxCol: box.maxCol + 1, maxRow: box.maxRow + 1 };
  return growBox(reach, 0, width, height);
}

/** The inclusive box of cells whose shade a change of the heights inside `box` can move: a cell's
 *  shade reads heights up to two rows below it and two columns west. */
export function shadeReachOfElevation(box: CellBox, width: number, height: number): CellBox {
  const reach = { ...box, minRow: box.minRow - SHADE_ROWS_BELOW, maxCol: box.maxCol + SHADE_COLUMNS_WEST };
  return growBox(reach, 0, width, height);
}

/**
 * The side of the squares of nodes the roughness rule is computed in at a time, an editor design
 * value. One pass of the rule costs the cells around its box, about 13 on every side, so small
 * squares compute the same cells again for each neighbour: with 256 nodes a stroke through hundreds
 * of exceptions settles in under half the time 32 take, and one far exception still costs one box.
 */
const SETTLE_SQUARE_NODES = 256;

/** `nodes` by the square of {@link SETTLE_SQUARE_NODES} they lie in, each group with its own box. */
function squares(
  nodes: Iterable<number>,
  nodeWidth: number,
): Iterable<{ readonly box: NodeBox; readonly nodes: readonly number[] }> {
  const groups = new Map<number, { readonly bounds: Bounds; readonly nodes: number[] }>();
  const squaresPerRow = Math.ceil(nodeWidth / SETTLE_SQUARE_NODES);
  for (const node of nodes) {
    const hx = node % nodeWidth;
    const hy = (node - hx) / nodeWidth;
    const square =
      Math.floor(hy / SETTLE_SQUARE_NODES) * squaresPerRow + Math.floor(hx / SETTLE_SQUARE_NODES);
    let group = groups.get(square);
    if (group === undefined) {
      group = { bounds: emptyBounds(), nodes: [] };
      groups.set(square, group);
    }
    group.nodes.push(node);
    include(group.bounds, hx, hx, hy, hy);
  }
  return [...groups.values()].map((group) => ({ box: nodeBoxOf(group.bounds), nodes: group.nodes }));
}

/**
 * The upkeep of `terrain` through `edit` by `rules`. It rewrites the transitions as each change of
 * the ground is told. It notes the exceptions each change can reach, and compares them with their
 * rules in `settle`, so a stroke pays for the exceptions near it once.
 */
export function terrainUpkeep(
  terrain: EditorTerrain,
  edit: TerrainEdit,
  rules: GroundRules,
  { protectHandPicked }: UpkeepOptions,
): TerrainUpkeep {
  const { width, height, lanes } = terrain;
  const { grounds } = rules;
  const overlays = transitionBake(terrain, edit, rules.transitions);
  /** Takes a cell the brush reached out of the hand-corrected ones. */
  const free = (cell: number): void => {
    if (lanes.shade[cell] !== NO_SHADE_EXCEPTION) edit.set('shade', cell, NO_SHADE_EXCEPTION);
    if (lanes.picks[cell] !== IN_SET) return;
    edit.set('picks', cell, OUT_OF_SET);
    const column = cell % width;
    const row = (cell - column) / width;
    overlays.rewrite({ minCol: column, maxCol: column, minRow: row, maxRow: row });
  };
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
    const minHx = Math.max(0, minCol * HALF_CELLS_PER_CELL - TRIANGLE_NODE_SPAN.west - MIN_CONTINENT_NODES);
    const maxHx = Math.min(
      nodeWidth - 1,
      maxCol * HALF_CELLS_PER_CELL + 1 + TRIANGLE_NODE_SPAN.east + MIN_CONTINENT_NODES,
    );
    const minHy = Math.max(0, minRow * HALF_CELLS_PER_CELL - MIN_CONTINENT_NODES);
    const maxHy = Math.min(
      nodeHeight - 1,
      maxRow * HALF_CELLS_PER_CELL + TRIANGLE_NODE_SPAN.south + MIN_CONTINENT_NODES,
    );
    for (let hy = minHy; hy <= maxHy; hy++) {
      for (let node = hy * nodeWidth + minHx; node <= hy * nodeWidth + maxHx; node++) {
        if (lanes.roughness[node] !== NO_ROUGHNESS_EXCEPTION) roughNodes.add(node);
      }
    }
  };
  /** The first row a later write can still change the transitions of, and the cells waiting for it. */
  let unsettledFrom = Number.POSITIVE_INFINITY;
  let waiting: CellBox | null = null;
  /** Rewrites the transitions of `box`, the rows of it and of the cells waiting that a later write can
   *  still reach left waiting. */
  const rewriteSettled = (box: CellBox | null): void => {
    const due = waiting === null ? box : box === null ? waiting : joinBoxes(waiting, box);
    if (due === null) return;
    const last = Math.min(due.maxRow, unsettledFrom - 1);
    if (last >= due.minRow) overlays.rewrite({ ...due, maxRow: last });
    waiting = last >= due.maxRow ? null : { ...due, minRow: Math.max(due.minRow, last + 1) };
  };
  return {
    covered(cells) {
      if (protectHandPicked) return;
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i] ?? 0;
        const column = cell % width;
        const row = (cell - column) / width;
        free(cell);
        for (const step of VERTEX_NEIGHBOURS) {
          const beside = vertexNeighbour(width, height, column, row, step);
          if (beside !== -1) free(beside);
        }
      }
    },
    patternChanged(column, row, triangle) {
      if (protectHandPicked) return;
      const hx = column * HALF_CELLS_PER_CELL + (row & 1);
      const hy = row * HALF_CELLS_PER_CELL;
      for (const [dx, dy] of triangle === 'a' ? TRIANGLE_A_NODES : TRIANGLE_B_NODES) {
        const x = hx + dx;
        const y = hy + dy;
        if (x < 0 || y < 0 || x >= nodeWidth || y >= nodeHeight) continue;
        const node = y * nodeWidth + x;
        if (lanes.roughness[node] !== NO_ROUGHNESS_EXCEPTION)
          edit.set('roughness', node, NO_ROUGHNESS_EXCEPTION);
      }
    },
    groundChanged(box) {
      rewriteSettled(growBox(box, OVERLAY_REACH, width, height));
      noteShade(shadeReachOfGround(box, width, height));
      noteRoughness(box);
    },
    elevationChanged(box) {
      noteShade(shadeReachOfElevation(box, width, height));
    },
    roadsChanged(nodes) {
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i] ?? 0;
        if (lanes.roughness[node] !== NO_ROUGHNESS_EXCEPTION) roughNodes.add(node);
      }
    },
    writesFrom(row) {
      // A vertex of `row` is a corner of the triangles of the row above, which reach that far again.
      unsettledFrom = row - 1 - OVERLAY_REACH;
    },
    settle() {
      unsettledFrom = Number.POSITIVE_INFINITY;
      rewriteSettled(null);
      const ground = { names: terrain.names.patterns, a: lanes.groundA, b: lanes.groundB };
      const shadeAt = shadeRule({ width, height, elevation: lanes.elevation, ground }, grounds);
      for (const cell of shadeCells) {
        const column = cell % width;
        if (lanes.shade[cell] === shadeAt(column, (cell - column) / width))
          edit.set('shade', cell, NO_SHADE_EXCEPTION);
      }
      const held = [...roughNodes].filter((node) => lanes.roughness[node] !== NO_ROUGHNESS_EXCEPTION);
      for (const { box, nodes } of squares(held, nodeWidth)) {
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
