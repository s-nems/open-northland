import { type Container, type Geometry, Mesh, type Shader, Texture, type TextureSource } from 'pixi.js';
import { scaleColour } from '../../data/terrain/index.js';
import { GroundVertices, groundVertexLayout, NO_UVS, type TriangleUVs } from './ground-vertex.js';
import type { TerrainMaterials } from './materials.js';
import type { GroundPageArray } from './page-arrays.js';
import type { ShadedKind } from './shading.js';

export type TerrainChild = Mesh<Geometry, Shader>;

/**
 * A terrain draw layer, in paint order: `base` is the opaque ground triangle, `overlay2` the
 * under-transition (`emt3`/`emt4`), `overlay1` the top transition (`emt1`/`emt2`). The overlay pages
 * carry their own alpha mask, so compositing is back-to-front child order with no custom blending.
 */
export type TerrainLayerKind = 'base' | 'overlay2' | 'overlay1';

/** A layer's place in paint order, and its slot among a page's batches. */
const LAYER_ORDER: Readonly<Record<TerrainLayerKind, number>> = { base: 0, overlay2: 1, overlay1: 2 };
const LAYER_COUNT = 3;
/** Flat stand-in triangles paint under every layer. */
const FLAT_ORDER = -1;
/** The tint of a textured mesh, which leaves its texels as they are. */
const NO_TINT = 0xffffff;

/** Shading levels per unit for flat triangles. They batch by exact tint, so an unquantized gradient
 *  would give every cell its own mesh; coarse banding is acceptable on a placeholder path. */
const FLAT_SHADE_STEPS = 8;

const quantizeShade = (brightness: number): number =>
  Math.round(brightness * FLAT_SHADE_STEPS) / FLAT_SHADE_STEPS;

/** Triangles a writer holds room for before it first grows. */
const INITIAL_TRIANGLES = 1024;
const CORNERS = 3;
/** A written vertex's cell column and row and its water code. */
const CELL_FIELDS = 3;
const WATER_FIELD = 2;

/** A ground page, numbered by its writer so a triangle finds its batch without a string key; on a
 *  shaded map, with the array and layer its shaded meshes sample it from. */
export interface GroundPage {
  readonly id: number;
  readonly source: TextureSource;
  readonly layered: { readonly array: GroundPageArray; readonly layer: number } | null;
}

/** The triangles of one draw: a page in a layer, or a flat tint. */
interface Batch {
  readonly order: number;
  readonly source: TextureSource;
  readonly tint: number;
  /** Samples the shading lane from its page's layer, so it joins the mesh of its array's other pages. */
  readonly layered: GroundPage['layered'];
  triangles: number;
  /** Whether a half float holds each of its triangles' UVs exactly. */
  halves: boolean;
  /** Its mesh's vertices and the next one to write there, once the meshes are laid out. */
  out: GroundVertices | null;
  cursor: number;
}

/** The array and layers each shaded mesh samples its pages from. */
const meshPages = new WeakMap<
  Container,
  { readonly array: GroundPageArray; readonly layers: readonly number[] }
>();

/** One mesh to build: its batches in triangle order, and the array a shaded mesh samples them from. */
interface MeshPlan {
  readonly batches: readonly Batch[];
  readonly array: GroundPageArray | null;
}

/**
 * Writes a block's triangles straight into typed arrays, in two passes. While the mesher walks the
 * block, each triangle's corners go into scratch arrays the writer keeps between blocks, tagged with
 * their batch: one per page per {@link TerrainLayerKind}, and one per flat tint. {@link meshes} then
 * lays the batches out in paint order, sizes each mesh's vertices once and writes every triangle to its
 * batch's place, in the layout `ground-vertex.ts` describes.
 */
export class BlockWriter {
  private readonly pagesByKey = new Map<string, GroundPage>();
  /** Per page and layer, the batch of this block drawing it, -1 for none yet. */
  private slots = new Int32Array(0);
  private readonly flatBatches = new Map<number, number>();
  private batches: Batch[] = [];
  private triangles = 0;
  private vertices = 0;
  private batchOf = new Int32Array(INITIAL_TRIANGLES);
  /** Per triangle, its page UVs. */
  private readonly uvsOf: TriangleUVs[] = [];
  private positions = new Float32Array(INITIAL_TRIANGLES * CORNERS * 2);
  private cells = new Int16Array(INITIAL_TRIANGLES * CORNERS * CELL_FIELDS);
  private laneUVs = new Float32Array(INITIAL_TRIANGLES * CORNERS * 2);

  /** `kind` is what the shaded meshes draw: the ground, or the roads over it. */
  constructor(
    private readonly materials: TerrainMaterials,
    private readonly kind: ShadedKind = 'ground',
  ) {}

  /** Start a block with nothing written, whatever a block before it left. */
  begin(): void {
    this.batches = [];
    this.flatBatches.clear();
    this.slots.fill(-1);
    this.triangles = 0;
    this.vertices = 0;
  }

  /** The page `key` names, numbered on first sight. */
  page(key: string, source: TextureSource): GroundPage {
    let page = this.pagesByKey.get(key);
    if (page === undefined) {
      const array = this.materials.shades ? this.materials.arrayOf(source) : null;
      const layered = array === null ? null : { array, layer: array.layerOf(source) };
      page = { id: this.pagesByKey.size, source, layered };
      this.pagesByKey.set(key, page);
      const slots = new Int32Array(this.pagesByKey.size * LAYER_COUNT).fill(-1);
      slots.set(this.slots);
      this.slots = slots;
    }
    return page;
  }

  /** Open a triangle of `page` in `layer`, its corners sampling `uvs` in the order they follow through
   *  {@link vertex}; on a map with a shading lane each is followed by its {@link water} on the ground, or
   *  its {@link lane} UV on a road. */
  textured(layer: TerrainLayerKind, page: GroundPage, uvs: TriangleUVs): void {
    const slot = page.id * LAYER_COUNT + LAYER_ORDER[layer];
    let batch = this.slots[slot] ?? -1;
    if (batch < 0) {
      batch = this.addBatch(LAYER_ORDER[layer], page.source, NO_TINT, page.layered);
      this.slots[slot] = batch;
    }
    this.open(batch, uvs);
  }

  /** Open a flat triangle of `colour` scaled by `brightness`, the owning cell's shade, banded to
   *  {@link FLAT_SHADE_STEPS}; its corners follow through {@link vertex} with no page UV. */
  flat(colour: number, brightness: number): void {
    const tint = scaleColour(colour, quantizeShade(brightness));
    let batch = this.flatBatches.get(tint);
    if (batch === undefined) {
      batch = this.addBatch(FLAT_ORDER, Texture.WHITE.source, tint, null);
      this.flatBatches.set(tint, batch);
    }
    this.open(batch, NO_UVS);
  }

  /** One corner of the open triangle: its lifted world position, unread on a shaded ground mesh whose
   *  vertices sit on their cells, and the cell whose script tint it takes (`UNTINTED_CELL` for none). */
  vertex(x: number, y: number, col: number, row: number): void {
    const at = 2 * this.vertices;
    const cell = CELL_FIELDS * this.vertices++;
    this.positions[at] = x;
    this.positions[at + 1] = y;
    this.cells[cell] = col;
    this.cells[cell + 1] = row;
    this.cells[cell + WATER_FIELD] = 0;
  }

  /** The water code (`waterCode`) of the ground corner written last, as its paint takes it. */
  water(code: number): void {
    this.cells[CELL_FIELDS * (this.vertices - 1) + WATER_FIELD] = code;
  }

  /** The brightness-lane UV of the road corner written last. */
  lane(u: number, v: number): void {
    const at = 2 * (this.vertices - 1);
    this.laneUVs[at] = u;
    this.laneUVs[at + 1] = v;
  }

  /**
   * The block's meshes in paint order: each flat tint, then base pages before the overlay layers, batches
   * of one order in the order the block first drew them. Consecutive shaded batches of one page array
   * share one mesh, their triangles in batch order, so the paint order a mesh per batch had is the
   * triangle order within the shared one. A mesh that fails to build frees the ones built before it.
   */
  meshes(): TerrainChild[] {
    const plans = this.plan();
    for (const plan of plans) this.allocate(plan);
    this.scatter();
    const meshes: TerrainChild[] = [];
    try {
      for (const plan of plans) meshes.push(this.mesh(plan));
    } catch (error) {
      for (const mesh of meshes) {
        mesh.geometry.destroy(true);
        mesh.destroy();
      }
      throw error;
    }
    return meshes;
  }

  private addBatch(order: number, source: TextureSource, tint: number, layered: Batch['layered']): number {
    this.batches.push({ order, source, tint, layered, triangles: 0, halves: true, out: null, cursor: 0 });
    return this.batches.length - 1;
  }

  private open(batch: number, uvs: TriangleUVs): void {
    if (this.triangles === this.batchOf.length) this.grow();
    this.uvsOf[this.triangles] = uvs;
    this.batchOf[this.triangles++] = batch;
    const owner = this.batches[batch];
    if (owner === undefined) return;
    owner.triangles++;
    if (uvs.halves === null) owner.halves = false;
  }

  private grow(): void {
    this.batchOf = doubledInts(this.batchOf);
    this.positions = doubledFloats(this.positions);
    this.cells = doubledShorts(this.cells);
    this.laneUVs = doubledFloats(this.laneUVs);
  }

  private plan(): MeshPlan[] {
    const plans: MeshPlan[] = [];
    let run: Batch[] = [];
    let array: GroundPageArray | null = null;
    const flush = (): void => {
      if (run.length > 0) plans.push({ batches: run, array });
      run = [];
      array = null;
    };
    for (const batch of [...this.batches].sort((a, b) => a.order - b.order)) {
      if (batch.layered === null) {
        flush();
        plans.push({ batches: [batch], array: null });
        continue;
      }
      if (batch.layered.array !== array) flush();
      array = batch.layered.array;
      run.push(batch);
    }
    flush();
    return plans;
  }

  /** Size `plan`'s vertices and give each of its batches its first vertex there. */
  private allocate(plan: MeshPlan): void {
    let vertices = 0;
    let halves = true;
    for (const batch of plan.batches) {
      vertices += CORNERS * batch.triangles;
      halves &&= batch.halves;
    }
    const shaded = plan.array !== null;
    const placedOnCells = shaded && this.kind === 'ground';
    const out = new GroundVertices(
      groundVertexLayout(!placedOnCells, halves, shaded && this.kind === 'road'),
      vertices,
    );
    let cursor = 0;
    for (const batch of plan.batches) {
      batch.out = out;
      batch.cursor = cursor;
      cursor += CORNERS * batch.triangles;
    }
  }

  /** Write every triangle to its batch's next place. */
  private scatter(): void {
    const { positions, cells, laneUVs, uvsOf } = this;
    for (let t = 0; t < this.triangles; t++) {
      const batch = this.batches[this.batchOf[t] ?? 0];
      const out = batch?.out;
      if (batch === undefined || out === undefined || out === null) continue;
      const to = batch.cursor;
      batch.cursor += CORNERS;
      const layer = batch.layered?.layer ?? 0;
      const uvs = uvsOf[t] ?? NO_UVS;
      for (let corner = 0; corner < CORNERS; corner++) {
        const from = CORNERS * t + corner;
        const cell = CELL_FIELDS * from;
        out.write(
          to + corner,
          positions[2 * from] ?? 0,
          positions[2 * from + 1] ?? 0,
          cells[cell] ?? 0,
          cells[cell + 1] ?? 0,
          layer,
          cells[cell + WATER_FIELD] ?? 0,
          uvs,
          corner,
          laneUVs[2 * from] ?? 0,
          laneUVs[2 * from + 1] ?? 0,
        );
      }
    }
  }

  private mesh(plan: MeshPlan): TerrainChild {
    const [batch] = plan.batches;
    const out = batch?.out;
    if (batch === undefined || out === undefined || out === null)
      throw new Error('A terrain mesh needs a batch');
    // Each triangle owns its three vertices, including repeated corners at seams, so the mesh draws its
    // vertices in order and needs no index.
    const geometry: Geometry = out.geometry();
    const texture = this.materials.view(batch.source);
    const { array } = plan;
    if (array === null) {
      const mesh = new Mesh({ geometry, texture, shader: this.materials.tinted(batch.source) });
      mesh.tint = batch.tint;
      return mesh;
    }
    const mesh = new Mesh({ geometry, texture, shader: this.materials.shaded(array, this.kind) });
    meshPages.set(mesh, { array, layers: plan.batches.map((drawn) => drawn.layered?.layer ?? 0) });
    return mesh;
  }
}

function doubledFloats(array: Float32Array<ArrayBuffer>): Float32Array<ArrayBuffer> {
  const doubled = new Float32Array(2 * array.length);
  doubled.set(array);
  return doubled;
}

function doubledInts(array: Int32Array<ArrayBuffer>): Int32Array<ArrayBuffer> {
  const doubled = new Int32Array(2 * array.length);
  doubled.set(array);
  return doubled;
}

function doubledShorts(array: Int16Array<ArrayBuffer>): Int16Array<ArrayBuffer> {
  const doubled = new Int16Array(2 * array.length);
  doubled.set(array);
  return doubled;
}

/** Whether `mesh` shades from the lane; on a shaded map, a mesh that does not bakes its flat
 *  triangles' shade into its tint. */
export function shadesFromLane(mesh: Container): boolean {
  return meshPages.has(mesh);
}

/** Have the page arrays upload the pages `block`'s meshes draw, as a cull shows it: a page reaches the
 *  GPU when the first block drawing it does. */
export function uploadDrawnPages(block: Container): void {
  for (const child of block.children) {
    const pages = meshPages.get(child);
    pages?.array.want(pages.layers);
  }
}

/** Free a block's meshes, their geometry with its buffers and their container; the shaders and page
 *  views stay with the map's materials. A buffer left alive would hold its arrays and GPU copy until
 *  Pixi's idle collection, a minute after an edit re-meshed the block. */
export function destroyTerrainMeshes(container: Container): void {
  for (const child of container.children) if (child instanceof Mesh) child.geometry.destroy(true);
  container.destroy({ children: true });
}
