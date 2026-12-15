import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { Buffer, MeshGeometry } from 'pixi.js';
import type { CellBox } from '../../data/terrain/cell-box.js';

const RGB = 3;
const NEUTRAL = 1;
/** The lattice coordinates each registered mesh vertex sits on, `(hx, hy)` pairs. */
const nodeCoordinates = new WeakMap<MeshGeometry, Int32Array>();

/** Record `nodes`, held by reference, as the lattice coordinates of `geometry`'s vertices. */
export function registerTerrainNodes(geometry: MeshGeometry, nodes: Int32Array): void {
  nodeCoordinates.set(geometry, nodes);
}

/** The `(hx, hy)` pairs a terrain mesh's vertices sit on, in vertex order. */
export function terrainNodesOf(geometry: MeshGeometry): Int32Array | undefined {
  return nodeCoordinates.get(geometry);
}

interface ColorMesh {
  readonly buffer: Buffer;
  readonly colors: Float32Array;
  /** Node id per vertex, -1 for a border vertex outside the lattice. */
  readonly nodes: Int32Array;
}

/** An inclusive box of lattice nodes. */
interface NodeSpan {
  minHx: number;
  maxHx: number;
  minHy: number;
  maxHy: number;
}

/** Per node of a block's span, the vertices drawn on it: `entries[2 * i]` a mesh index, `entries[2 * i + 1]`
 *  the offset of its colour in that mesh's buffer, for `i` in `nodeStart[local] .. nodeStart[local + 1]`. */
interface NodeVertices {
  readonly nodeStart: Int32Array;
  readonly entries: Int32Array;
}

const emptySpan = (): NodeSpan => ({
  minHx: Number.POSITIVE_INFINITY,
  maxHx: Number.NEGATIVE_INFINITY,
  minHy: Number.POSITIVE_INFINITY,
  maxHy: Number.NEGATIVE_INFINITY,
});

function overlaps(a: NodeSpan, b: NodeSpan): boolean {
  return a.minHx <= b.maxHx && b.minHx <= a.maxHx && a.minHy <= b.maxHy && b.minHy <= a.maxHy;
}

/** One block's coloured meshes and the nodes their vertices span; the node-to-vertex index is built when
 *  a tint first reaches the block. */
class BlockColors {
  private index: NodeVertices | null = null;

  constructor(
    readonly meshes: readonly ColorMesh[],
    readonly span: NodeSpan,
    private readonly nodesX: number,
  ) {}

  /** Write the tint of every cell of `changed` whose corner node lies within `box` to its vertices
   *  here. */
  write(box: NodeSpan, cells: CellColors, dirty: Set<ColorMesh>): void {
    const { nodeStart, entries } = this.indexed();
    const { span } = this;
    const spanX = span.maxHx - span.minHx + 1;
    const minHx = Math.max(box.minHx, span.minHx);
    const maxHx = Math.min(box.maxHx, span.maxHx);
    for (let hy = Math.max(box.minHy, span.minHy); hy <= Math.min(box.maxHy, span.maxHy); hy++) {
      // Only an even row's nodes are corners, every second one from its row's shift.
      if (hy % HALF_CELLS_PER_CELL !== 0) continue;
      const row = hy / HALF_CELLS_PER_CELL;
      const shift = row & 1;
      const first =
        minHx + ((((minHx - shift) % HALF_CELLS_PER_CELL) + HALF_CELLS_PER_CELL) % HALF_CELLS_PER_CELL);
      for (let hx = first; hx <= maxHx; hx += HALF_CELLS_PER_CELL) {
        const cell = row * cells.columns + (hx - shift) / HALF_CELLS_PER_CELL;
        if (cells.changed[cell] !== 1) continue;
        const local = (hy - span.minHy) * spanX + (hx - span.minHx);
        const end = nodeStart[local + 1] ?? 0;
        for (let entry = nodeStart[local] ?? 0; entry < end; entry++) {
          const mesh = this.meshes[entries[2 * entry] ?? 0];
          if (mesh === undefined) continue;
          const offset = entries[2 * entry + 1] ?? 0;
          mesh.colors[offset] = cells.applied[cell * RGB] ?? NEUTRAL;
          mesh.colors[offset + 1] = cells.applied[cell * RGB + 1] ?? NEUTRAL;
          mesh.colors[offset + 2] = cells.applied[cell * RGB + 2] ?? NEUTRAL;
          dirty.add(mesh);
        }
      }
    }
  }

  /** Give every vertex its corner cell's tint, any other neutral, for a block meshed after tints were
   *  applied. */
  take(cells: CellColors): void {
    for (const mesh of this.meshes) {
      for (let v = 0; v < mesh.nodes.length; v++) {
        const node = mesh.nodes[v] ?? -1;
        if (node < 0) continue;
        const cell = cornerCell(node, this.nodesX, cells.columns);
        for (let c = 0; c < RGB; c++)
          mesh.colors[v * RGB + c] = cell < 0 ? NEUTRAL : (cells.applied[cell * RGB + c] ?? NEUTRAL);
      }
    }
  }

  private indexed(): NodeVertices {
    if (this.index !== null) return this.index;
    const { span } = this;
    const spanX = span.maxHx - span.minHx + 1;
    const nodes = spanX * (span.maxHy - span.minHy + 1);
    const localOf = (node: number): number => {
      const hy = Math.floor(node / this.nodesX);
      return (hy - span.minHy) * spanX + (node - hy * this.nodesX - span.minHx);
    };
    const nodeStart = new Int32Array(nodes + 1);
    for (const mesh of this.meshes) {
      for (const node of mesh.nodes) {
        if (node >= 0) nodeStart[localOf(node) + 1] = (nodeStart[localOf(node) + 1] ?? 0) + 1;
      }
    }
    for (let local = 0; local < nodes; local++)
      nodeStart[local + 1] = (nodeStart[local + 1] ?? 0) + (nodeStart[local] ?? 0);
    const entries = new Int32Array(2 * (nodeStart[nodes] ?? 0));
    const fill = nodeStart.slice(0, nodes);
    for (let m = 0; m < this.meshes.length; m++) {
      const meshNodes = this.meshes[m]?.nodes ?? new Int32Array(0);
      for (let v = 0; v < meshNodes.length; v++) {
        const node = meshNodes[v] ?? -1;
        if (node < 0) continue;
        const local = localOf(node);
        const entry = fill[local] ?? 0;
        fill[local] = entry + 1;
        entries[2 * entry] = m;
        entries[2 * entry + 1] = v * RGB;
      }
    }
    this.index = { nodeStart, entries };
    return this.index;
  }
}

/** The cell whose corner node is `node` of a lattice `nodesX` wide, or -1 where it is no cell's. */
function cornerCell(node: number, nodesX: number, columns: number): number {
  const hy = Math.floor(node / nodesX);
  if (hy % HALF_CELLS_PER_CELL !== 0) return -1;
  const row = hy / HALF_CELLS_PER_CELL;
  const hx = node - hy * nodesX - (row & 1);
  return hx < 0 || hx % HALF_CELLS_PER_CELL !== 0 ? -1 : row * columns + hx / HALF_CELLS_PER_CELL;
}

/** The multipliers last written per cell and the cells an {@link TerrainVertexColors.apply} writes. */
interface CellColors {
  readonly columns: number;
  readonly applied: Float32Array;
  /** Per cell, 1 while an apply writes it. */
  readonly changed: Uint8Array;
}

/**
 * The terrain's per-vertex RGB multipliers: each map cell's on its corner node `(2c + (r & 1), 2r)`,
 * every other node neutral, so the GPU shades each triangle between its corner colours. They are bound
 * per terrain block, so a block meshed again replaces its own meshes alone. A block's node-to-vertex
 * index is built when a tint first reaches it, so a map without script tints pays nothing.
 */
export class TerrainVertexColors {
  private readonly blocks = new Map<number, BlockColors>();
  private nodesX = 0;
  private nodesY = 0;
  /** Null until the first {@link apply}, every vertex neutral. */
  private cells: CellColors | null = null;

  /** Start a map of `nodesX` x `nodesY` lattice nodes with no block bound. */
  reset(nodesX: number, nodesY: number): void {
    this.clear();
    this.nodesX = nodesX;
    this.nodesY = nodesY;
  }

  /** Take block `key`'s meshes in place of any bound before; their vertices take the tints applied. */
  bind(key: number, geometries: readonly MeshGeometry[]): void {
    const meshes: ColorMesh[] = [];
    const span = emptySpan();
    for (const geometry of geometries) {
      const coordinates = nodeCoordinates.get(geometry);
      if (coordinates === undefined) continue;
      const buffer = geometry.getBuffer('aVertexColor');
      const colors = buffer.data;
      if (!(colors instanceof Float32Array)) continue;
      const nodes = new Int32Array(coordinates.length / 2);
      for (let v = 0; v < nodes.length; v++) {
        const hx = coordinates[2 * v] ?? -1;
        const hy = coordinates[2 * v + 1] ?? -1;
        const inside = hx >= 0 && hx < this.nodesX && hy >= 0 && hy < this.nodesY;
        nodes[v] = inside ? hy * this.nodesX + hx : -1;
        if (!inside) continue;
        span.minHx = Math.min(span.minHx, hx);
        span.maxHx = Math.max(span.maxHx, hx);
        span.minHy = Math.min(span.minHy, hy);
        span.maxHy = Math.max(span.maxHy, hy);
      }
      meshes.push({ buffer, colors, nodes });
    }
    const block = new BlockColors(meshes, span, this.nodesX);
    if (this.cells !== null) block.take(this.cells);
    this.blocks.set(key, block);
  }

  /**
   * Write `cellColors` (RGB per map cell, row-major) to the vertices of every cell whose multiplier
   * differs from the last applied one, and upload only the buffers that changed. With `within`, only its
   * cells are compared, so an edit of a box costs the box: the caller vouches that no cell outside it
   * changed.
   */
  apply(cellColors: Float32Array, within?: CellBox): void {
    const cells = this.cellColors();
    const { columns, applied, changed } = cells;
    const rows = columns === 0 ? 0 : Math.floor(applied.length / RGB / columns);
    const count = Math.min(columns * rows, Math.floor(cellColors.length / RGB));
    const nodes = emptySpan();
    const touched = { minCol: columns, maxCol: -1, minRow: rows, maxRow: -1 };
    const firstRow = within === undefined ? 0 : Math.max(0, within.minRow);
    const lastRow = within === undefined ? rows - 1 : Math.min(rows - 1, within.maxRow);
    const firstColumn = within === undefined ? 0 : Math.max(0, within.minCol);
    const lastColumn = within === undefined ? columns - 1 : Math.min(columns - 1, within.maxCol);
    for (let row = firstRow; row <= lastRow; row++) {
      for (let column = firstColumn; column <= lastColumn; column++) {
        const cell = row * columns + column;
        if (cell >= count) break;
        const at = cell * RGB;
        const r = cellColors[at] ?? NEUTRAL;
        const g = cellColors[at + 1] ?? NEUTRAL;
        const b = cellColors[at + 2] ?? NEUTRAL;
        if (applied[at] === r && applied[at + 1] === g && applied[at + 2] === b) continue;
        applied[at] = r;
        applied[at + 1] = g;
        applied[at + 2] = b;
        changed[cell] = 1;
        touched.minCol = Math.min(touched.minCol, column);
        touched.maxCol = Math.max(touched.maxCol, column);
        touched.minRow = Math.min(touched.minRow, row);
        touched.maxRow = Math.max(touched.maxRow, row);
        const hx = HALF_CELLS_PER_CELL * column + (row & 1);
        nodes.minHx = Math.min(nodes.minHx, hx);
        nodes.maxHx = Math.max(nodes.maxHx, hx);
        nodes.minHy = Math.min(nodes.minHy, HALF_CELLS_PER_CELL * row);
        nodes.maxHy = Math.max(nodes.maxHy, HALF_CELLS_PER_CELL * row);
      }
    }
    if (touched.minRow > touched.maxRow) return;
    const dirty = new Set<ColorMesh>();
    for (const block of this.blocks.values()) {
      if (overlaps(block.span, nodes)) block.write(nodes, cells, dirty);
    }
    for (let row = touched.minRow; row <= touched.maxRow; row++)
      changed.fill(0, row * columns + touched.minCol, row * columns + touched.maxCol + 1);
    for (const mesh of dirty) mesh.buffer.update();
  }

  clear(): void {
    this.blocks.clear();
    this.nodesX = 0;
    this.nodesY = 0;
    this.cells = null;
  }

  private cellColors(): CellColors {
    if (this.cells === null) {
      const columns = Math.floor(this.nodesX / HALF_CELLS_PER_CELL);
      const count = columns * Math.floor(this.nodesY / HALF_CELLS_PER_CELL);
      this.cells = {
        columns,
        applied: new Float32Array(count * RGB).fill(NEUTRAL),
        changed: new Uint8Array(count),
      };
    }
    return this.cells;
  }
}
