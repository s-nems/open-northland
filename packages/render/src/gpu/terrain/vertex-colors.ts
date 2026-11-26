import type { NodeBox } from '@open-northland/data';
import type { Buffer, MeshGeometry } from 'pixi.js';

const RGB = 3;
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

  /** Write the tint of every node of `changed` within `box` to its vertices here. */
  write(box: NodeSpan, changed: Uint8Array, applied: Float32Array, dirty: Set<ColorMesh>): void {
    const { nodeStart, entries } = this.indexed();
    const { span } = this;
    const spanX = span.maxHx - span.minHx + 1;
    for (let hy = Math.max(box.minHy, span.minHy); hy <= Math.min(box.maxHy, span.maxHy); hy++) {
      for (let hx = Math.max(box.minHx, span.minHx); hx <= Math.min(box.maxHx, span.maxHx); hx++) {
        const node = hy * this.nodesX + hx;
        if (changed[node] !== 1) continue;
        const local = (hy - span.minHy) * spanX + (hx - span.minHx);
        const end = nodeStart[local + 1] ?? 0;
        for (let entry = nodeStart[local] ?? 0; entry < end; entry++) {
          const mesh = this.meshes[entries[2 * entry] ?? 0];
          if (mesh === undefined) continue;
          const offset = entries[2 * entry + 1] ?? 0;
          mesh.colors[offset] = applied[node * RGB] ?? 1;
          mesh.colors[offset + 1] = applied[node * RGB + 1] ?? 1;
          mesh.colors[offset + 2] = applied[node * RGB + 2] ?? 1;
          dirty.add(mesh);
        }
      }
    }
  }

  /** Give every vertex its node's tint, for a block meshed after tints were applied. */
  take(applied: Float32Array): void {
    for (const mesh of this.meshes) {
      for (let v = 0; v < mesh.nodes.length; v++) {
        const node = mesh.nodes[v] ?? -1;
        if (node < 0) continue;
        mesh.colors[v * RGB] = applied[node * RGB] ?? 1;
        mesh.colors[v * RGB + 1] = applied[node * RGB + 1] ?? 1;
        mesh.colors[v * RGB + 2] = applied[node * RGB + 2] ?? 1;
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

/**
 * The terrain's per-vertex RGB multipliers, addressed by lattice node id (`hy * nodesX + hx`) and bound
 * per terrain block, so a block meshed again replaces its own meshes alone. A block's node-to-vertex
 * index is built when a tint first reaches it, so a map without script tints pays nothing.
 */
export class TerrainVertexColors {
  private readonly blocks = new Map<number, BlockColors>();
  private nodesX = 0;
  private nodesY = 0;
  /** The multipliers last written per node; null until the first {@link apply}, every vertex neutral 1. */
  private applied: Float32Array | null = null;
  /** Per node, 1 while {@link apply} writes it. */
  private changed = new Uint8Array(0);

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
    if (this.applied !== null) block.take(this.applied);
    this.blocks.set(key, block);
  }

  /**
   * Write `colors` (RGB per node id) to every vertex on a node whose multiplier differs from the last
   * applied one, and upload only the buffers that changed. With `within`, only its nodes are compared,
   * so an edit of a box costs the box: the caller vouches that no node outside it changed.
   */
  apply(colors: Float32Array, within?: NodeBox): void {
    const applied = this.appliedColors();
    const nodes = Math.min(this.nodesX * this.nodesY, Math.floor(colors.length / RGB));
    const box = emptySpan();
    const firstRow = within === undefined ? 0 : Math.max(0, within.minHy);
    const lastRow = within === undefined ? this.nodesY - 1 : Math.min(this.nodesY - 1, within.maxHy);
    const firstColumn = within === undefined ? 0 : Math.max(0, within.minHx);
    const lastColumn = within === undefined ? this.nodesX - 1 : Math.min(this.nodesX - 1, within.maxHx);
    for (let hy = firstRow; hy <= lastRow; hy++) {
      for (let hx = firstColumn; hx <= lastColumn; hx++) {
        const node = hy * this.nodesX + hx;
        if (node >= nodes) break;
        const at = node * RGB;
        const r = colors[at] ?? 1;
        const g = colors[at + 1] ?? 1;
        const b = colors[at + 2] ?? 1;
        if (applied[at] === r && applied[at + 1] === g && applied[at + 2] === b) continue;
        applied[at] = r;
        applied[at + 1] = g;
        applied[at + 2] = b;
        this.changed[node] = 1;
        box.minHx = Math.min(box.minHx, hx);
        box.maxHx = Math.max(box.maxHx, hx);
        box.minHy = Math.min(box.minHy, hy);
        box.maxHy = Math.max(box.maxHy, hy);
      }
    }
    if (box.minHy > box.maxHy) return;
    const dirty = new Set<ColorMesh>();
    for (const block of this.blocks.values()) {
      if (overlaps(block.span, box)) block.write(box, this.changed, applied, dirty);
    }
    for (let hy = box.minHy; hy <= box.maxHy; hy++)
      this.changed.fill(0, hy * this.nodesX + box.minHx, hy * this.nodesX + box.maxHx + 1);
    for (const mesh of dirty) mesh.buffer.update();
  }

  clear(): void {
    this.blocks.clear();
    this.nodesX = 0;
    this.nodesY = 0;
    this.applied = null;
    this.changed = new Uint8Array(0);
  }

  private appliedColors(): Float32Array {
    if (this.applied === null) {
      const nodes = this.nodesX * this.nodesY;
      this.applied = new Float32Array(nodes * RGB).fill(1);
      this.changed = new Uint8Array(nodes);
    }
    return this.applied;
  }
}
