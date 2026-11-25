import { type Container, Mesh, MeshGeometry, type Shader, Texture, type TextureSource } from 'pixi.js';
import { scaleColour } from '../../data/terrain/index.js';
import { destroyTerrainShader, type TerrainMaterials } from './materials.js';
import { PAGE_SAMPLER_SLOTS } from './page-samplers.js';
import { manualSampling } from './shading.js';
import { registerTerrainNodes } from './vertex-colors.js';

export type TerrainChild = Mesh<MeshGeometry, Shader>;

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

/** A ground page, numbered by its writer so a triangle finds its batch without a string key. */
export interface GroundPage {
  readonly id: number;
  readonly source: TextureSource;
}

/** The shading-lane attributes of a shaded mesh. */
interface LaneArrays {
  readonly uvs: Float32Array;
  readonly waves: Float32Array;
  /** Water fraction, deep fraction and shore per vertex. */
  readonly water: Float32Array;
  readonly pages: Float32Array;
}

/** One mesh's final vertex arrays, three vertices a triangle. */
interface MeshArrays {
  readonly positions: Float32Array;
  readonly uvs: Float32Array;
  readonly bounds: Float32Array;
  readonly nodes: Int32Array;
  readonly lane: LaneArrays | null;
}

/** The triangles of one draw: a page in a layer, or a flat tint. */
interface Batch {
  readonly order: number;
  readonly source: TextureSource;
  readonly tint: number;
  /** Samples the shading lane, so it joins a mesh of up to {@link PAGE_SAMPLER_SLOTS} pages. */
  readonly shaded: boolean;
  triangles: number;
  /** Its mesh's arrays and the next vertex to write there, once the meshes are laid out. */
  out: MeshArrays | null;
  cursor: number;
  /** Its page's index among its mesh's pages. */
  page: number;
}

/** One mesh to build: its batches in triangle order, the pages they sample. */
interface MeshPlan {
  readonly batches: readonly Batch[];
  readonly pages: readonly TextureSource[];
  readonly shaded: boolean;
}

/**
 * Writes a block's triangles straight into typed arrays, in two passes. While the mesher walks the
 * block, each triangle's corners go into scratch arrays the writer keeps between blocks, tagged with
 * their batch: one per page per {@link TerrainLayerKind}, and one per flat tint. {@link meshes} then
 * lays the batches out in paint order, sizes each mesh's arrays once and copies every triangle to its
 * batch's place.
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
  private positions = new Float32Array(INITIAL_TRIANGLES * CORNERS * 2);
  private nodes = new Int32Array(INITIAL_TRIANGLES * CORNERS * 2);
  private uvs = new Float32Array(INITIAL_TRIANGLES * CORNERS * 2);
  private laneUVs = new Float32Array(INITIAL_TRIANGLES * CORNERS * 2);
  /** Wave, water fraction, deep fraction and shore per vertex. */
  private water = new Float32Array(INITIAL_TRIANGLES * CORNERS * 4);

  constructor(private readonly materials: TerrainMaterials) {}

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
      page = { id: this.pagesByKey.size, source };
      this.pagesByKey.set(key, page);
      const slots = new Int32Array(this.pagesByKey.size * LAYER_COUNT).fill(-1);
      slots.set(this.slots);
      this.slots = slots;
    }
    return page;
  }

  /** Open a triangle of `page` in `layer`; its corners follow through {@link vertex}, each shaded
   *  through {@link shade} on a map with a shading lane. */
  textured(layer: TerrainLayerKind, page: GroundPage): void {
    const slot = page.id * LAYER_COUNT + LAYER_ORDER[layer];
    let batch = this.slots[slot] ?? -1;
    if (batch < 0) {
      batch = this.addBatch(LAYER_ORDER[layer], page.source, NO_TINT, this.materials.shades);
      this.slots[slot] = batch;
    }
    this.open(batch);
  }

  /** Open a flat triangle of `colour` scaled by `brightness`, the owning cell's shade, banded to
   *  {@link FLAT_SHADE_STEPS}; its corners follow through {@link vertex} with no page UV. */
  flat(colour: number, brightness: number): void {
    const tint = scaleColour(colour, quantizeShade(brightness));
    let batch = this.flatBatches.get(tint);
    if (batch === undefined) {
      batch = this.addBatch(FLAT_ORDER, Texture.WHITE.source, tint, false);
      this.flatBatches.set(tint, batch);
    }
    this.open(batch);
  }

  /** One corner of the open triangle: its lifted world position, lattice node and page UV. */
  vertex(x: number, y: number, hx: number, hy: number, u: number, v: number): void {
    const at = 2 * this.vertices++;
    this.positions[at] = x;
    this.positions[at + 1] = y;
    this.nodes[at] = hx;
    this.nodes[at + 1] = hy;
    this.uvs[at] = u;
    this.uvs[at + 1] = v;
  }

  /** The shading-lane inputs of the corner written last: its lane UV, wave amplitude, water and deep
   *  fractions (zero on land paint) and shore value. */
  shade(laneU: number, laneV: number, wave: number, surface: number, deep: number, shore: number): void {
    const at = this.vertices - 1;
    this.laneUVs[2 * at] = laneU;
    this.laneUVs[2 * at + 1] = laneV;
    this.water[4 * at] = wave;
    this.water[4 * at + 1] = surface;
    this.water[4 * at + 2] = deep;
    this.water[4 * at + 3] = shore;
  }

  /**
   * The block's meshes in paint order: each flat tint, then base pages before the overlay layers, batches
   * of one order in the order the block first drew them. Consecutive shaded batches share one mesh of up
   * to {@link PAGE_SAMPLER_SLOTS} pages that agree on manual sampling, their triangles in batch order, so
   * the paint order a mesh per batch had is the triangle order within the shared one. A mesh that fails
   * to build frees the ones built before it.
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
        freeOwned(mesh);
        mesh.destroy();
      }
      throw error;
    }
    return meshes;
  }

  private addBatch(order: number, source: TextureSource, tint: number, shaded: boolean): number {
    this.batches.push({ order, source, tint, shaded, triangles: 0, out: null, cursor: 0, page: 0 });
    return this.batches.length - 1;
  }

  private open(batch: number): void {
    if (this.triangles === this.batchOf.length) this.grow();
    this.batchOf[this.triangles++] = batch;
    const owner = this.batches[batch];
    if (owner !== undefined) owner.triangles++;
  }

  private grow(): void {
    this.batchOf = doubledInts(this.batchOf);
    this.positions = doubledFloats(this.positions);
    this.nodes = doubledInts(this.nodes);
    this.uvs = doubledFloats(this.uvs);
    this.laneUVs = doubledFloats(this.laneUVs);
    this.water = doubledFloats(this.water);
  }

  private plan(): MeshPlan[] {
    const plans: MeshPlan[] = [];
    let run: Batch[] = [];
    let pages: TextureSource[] = [];
    const flush = (): void => {
      if (run.length > 0) plans.push({ batches: run, pages, shaded: true });
      run = [];
      pages = [];
    };
    for (const batch of [...this.batches].sort((a, b) => a.order - b.order)) {
      if (!batch.shaded) {
        flush();
        plans.push({ batches: [batch], pages: [batch.source], shaded: false });
        continue;
      }
      const first = pages[0];
      const known = pages.includes(batch.source);
      if (
        first !== undefined &&
        (manualSampling(first) !== manualSampling(batch.source) ||
          (!known && pages.length === PAGE_SAMPLER_SLOTS))
      )
        flush();
      if (!pages.includes(batch.source)) pages.push(batch.source);
      batch.page = pages.indexOf(batch.source);
      run.push(batch);
    }
    flush();
    return plans;
  }

  /** Size `plan`'s arrays and give each of its batches its first vertex there. */
  private allocate(plan: MeshPlan): void {
    let vertices = 0;
    for (const batch of plan.batches) vertices += CORNERS * batch.triangles;
    const out: MeshArrays = {
      positions: new Float32Array(2 * vertices),
      uvs: new Float32Array(2 * vertices),
      bounds: new Float32Array(4 * vertices),
      nodes: new Int32Array(2 * vertices),
      lane: plan.shaded
        ? {
            uvs: new Float32Array(2 * vertices),
            waves: new Float32Array(vertices),
            water: new Float32Array(3 * vertices),
            pages: new Float32Array(vertices),
          }
        : null,
    };
    let cursor = 0;
    for (const batch of plan.batches) {
      batch.out = out;
      batch.cursor = cursor;
      cursor += CORNERS * batch.triangles;
    }
  }

  /** Copy every triangle to its batch's next place, with the UV box it samples within. */
  private scatter(): void {
    const { positions, nodes, uvs, laneUVs, water } = this;
    for (let t = 0; t < this.triangles; t++) {
      const batch = this.batches[this.batchOf[t] ?? 0];
      const out = batch?.out;
      if (batch === undefined || out === undefined || out === null) continue;
      const to = batch.cursor;
      batch.cursor += CORNERS;
      const from = CORNERS * t;
      for (let i = 0; i < 2 * CORNERS; i++) {
        out.positions[2 * to + i] = positions[2 * from + i] ?? 0;
        out.nodes[2 * to + i] = nodes[2 * from + i] ?? 0;
        out.uvs[2 * to + i] = uvs[2 * from + i] ?? 0;
      }
      const u0 = uvs[2 * from] ?? 0;
      const v0 = uvs[2 * from + 1] ?? 0;
      const u1 = uvs[2 * from + 2] ?? 0;
      const v1 = uvs[2 * from + 3] ?? 0;
      const u2 = uvs[2 * from + 4] ?? 0;
      const v2 = uvs[2 * from + 5] ?? 0;
      const minU = Math.min(u0, u1, u2);
      const minV = Math.min(v0, v1, v2);
      const maxU = Math.max(u0, u1, u2);
      const maxV = Math.max(v0, v1, v2);
      for (let c = 0; c < CORNERS; c++) {
        const at = 4 * (to + c);
        out.bounds[at] = minU;
        out.bounds[at + 1] = minV;
        out.bounds[at + 2] = maxU;
        out.bounds[at + 3] = maxV;
      }
      const lane = out.lane;
      if (lane === null) continue;
      for (let c = 0; c < CORNERS; c++) {
        const src = from + c;
        const dst = to + c;
        lane.uvs[2 * dst] = laneUVs[2 * src] ?? 0;
        lane.uvs[2 * dst + 1] = laneUVs[2 * src + 1] ?? 0;
        lane.waves[dst] = water[4 * src] ?? 0;
        lane.water[3 * dst] = water[4 * src + 1] ?? 0;
        lane.water[3 * dst + 1] = water[4 * src + 2] ?? 0;
        lane.water[3 * dst + 2] = water[4 * src + 3] ?? 0;
        lane.pages[dst] = batch.page;
      }
    }
  }

  private mesh(plan: MeshPlan): TerrainChild {
    const [batch] = plan.batches;
    const [first] = plan.pages;
    const out = batch?.out;
    if (batch === undefined || first === undefined || out === undefined || out === null)
      throw new Error('A terrain mesh needs a batch');
    const vertices = out.nodes.length / 2;
    // Each triangle owns its three vertices, including repeated corners at seams.
    const indices = new Uint32Array(vertices);
    for (let i = 0; i < vertices; i++) indices[i] = i;
    const geometry = new MeshGeometry({ positions: out.positions, uvs: out.uvs, indices });
    geometry.addAttribute('aVertexColor', { buffer: new Float32Array(3 * vertices).fill(1) });
    geometry.addAttribute('aSampleBounds', { buffer: out.bounds, format: 'float32x4' });
    registerTerrainNodes(geometry, out.nodes);
    if (out.lane !== null) {
      geometry.addAttribute('aBrightnessUV', { buffer: out.lane.uvs });
      geometry.addAttribute('aWave', { buffer: out.lane.waves });
      geometry.addAttribute('aWater', { buffer: out.lane.water, format: 'float32x3' });
      geometry.addAttribute('aPage', { buffer: out.lane.pages });
    }
    const texture = this.materials.view(first);
    const shader = plan.shaded ? this.materials.shaded(plan.pages) : this.materials.tinted(first);
    const mesh = new Mesh({ geometry, texture, shader });
    if (!plan.shaded) mesh.tint = batch.tint;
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

/** Free what a terrain mesh owns: its geometry and shader. The page views stay with the map. */
function freeOwned(child: Container): void {
  if (!(child instanceof Mesh)) return;
  child.geometry.destroy();
  if (child.shader !== null) destroyTerrainShader(child.shader);
}

/** Free a block's meshes and their container. */
export function destroyTerrainMeshes(container: Container): void {
  for (const child of container.children) freeOwned(child);
  container.destroy({ children: true });
}
