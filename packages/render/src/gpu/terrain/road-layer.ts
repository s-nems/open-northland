import { Container, type TextureSource } from 'pixi.js';
import type { RoadChanges, SceneTerrain } from '../../data/scene/index.js';
import {
  type Barycentric,
  type CellBox,
  cellsNearNode,
  growBox,
  type HalfTriangle,
  halfTrianglesA,
  halfTrianglesB,
  nodeLaneUV,
  ROAD_GROUND_PATTERN,
  roadPaintOf,
  roadTransitionsOf,
  roadVariant,
  triangleANodes,
  triangleBNodes,
  triangleRoadNodes,
  triangleUVs,
} from '../../data/terrain/index.js';
import { PAIR_BY_CORNERS } from '../../data/terrain/transition-pairs.js';
import {
  BlockWriter,
  destroyTerrainMeshes,
  type TerrainLayerKind,
  uploadDrawnPages,
} from './block-writer.js';
import {
  blockKeyOf,
  blockKeysMeeting,
  type LaneShading,
  type NodeLiftFn,
  positions,
  type TerrainChunk,
} from './geometry.js';
import { UNTINTED_CELL } from './ground-vertex.js';
import type { TerrainMaterials } from './materials.js';
import type { TerrainTextureSet } from './textures.js';
import { type TriangleUVs, triangleUVsOf } from './uv-table.js';

/** One resolved road texture: its page and the pattern's `coordsA`/`coordsB` point tuples, one per pair
 *  for a transition and a single pair for the ground pattern. */
interface RoadTexture {
  readonly pageKey: string;
  readonly source: TextureSource;
  readonly coordsA: readonly (readonly number[])[];
  readonly coordsB: readonly (readonly number[])[];
}

interface RoadTextures {
  readonly ground: RoadTexture;
  readonly edges: readonly [RoadTexture, RoadTexture];
}

type TriangleKind = 'a' | 'b';

/** The edge of another road kind drawn where it meets this one. */
interface RoadMeeting {
  readonly texture: RoadTexture;
  readonly pair: number;
}

const NO_MEETINGS: readonly RoadMeeting[] = [];

/** Where two road kinds meet, a half triangle paints its first road corner's kind on the lower layer
 *  and every other kind's edge over the corners it holds on the upper, so the kinds meet frayed. */
const KIND_LAYER: TerrainLayerKind = 'overlay2';
const MEETING_LAYER: TerrainLayerKind = 'overlay1';

/** A block's road meshes, and when they were meshed: the road blocks draw in that order, their child
 *  order. */
interface RoadBlock {
  readonly container: Container;
  readonly meshed: number;
}

const byMeshing = (a: RoadBlock, b: RoadBlock): number => a.meshed - b.meshed;

/** A ground triangle: its cell and which of the cell's two. */
interface TriangleRef {
  readonly col: number;
  readonly row: number;
  readonly which: TriangleKind;
}

/** The textures of the road whose ground pattern is `pattern`; null when the set lacks one. */
function resolveRoadTextures(textures: TerrainTextureSet, pattern: string): RoadTextures | null {
  const ground = textures.groundFor?.(pattern);
  const groundSource = ground === undefined ? undefined : textures.pages.get(ground.pageKey);
  if (ground === undefined || groundSource === undefined) return null;
  const edges: RoadTexture[] = [];
  for (const name of roadTransitionsOf(pattern)) {
    const t = textures.transitionFor?.(name);
    const source = t === undefined ? undefined : textures.pages.get(t.pageKey);
    if (t === undefined || source === undefined) return null;
    edges.push({ pageKey: t.pageKey, source, coordsA: t.coordsA, coordsB: t.coordsB });
  }
  const [edge1, edge2] = edges;
  if (edge1 === undefined || edge2 === undefined) return null;
  return {
    ground: {
      pageKey: ground.pageKey,
      source: groundSource,
      coordsA: [ground.coordsA],
      coordsB: [ground.coordsB],
    },
    edges: [edge1, edge2],
  };
}

function weighted(values: readonly number[], stride: number, w: Barycentric, offset: number): number {
  return (
    (values[offset] ?? 0) * w[0] +
    (values[stride + offset] ?? 0) * w[1] +
    (values[2 * stride + offset] ?? 0) * w[2]
  );
}

/**
 * The finished roads painted over the ground: one mesh set per terrain block holding roads, sharing
 * the block's cull. Drawn after the whole ground in its row depth, a road is hidden by ground in front
 * as ground is. A change marks the blocks its nodes touch, and a marked block re-meshes when a cull
 * shows it, so a road laid off screen costs no mesh until seen. A node draws its road kind whoever
 * laid the road there; a kind the set lacks draws as stone.
 * Script vertex colours do not tint the road (an approximation).
 */
export class RoadLayer {
  /** Road nodes per block key whose triangles lie in that block. */
  private readonly byChunk = new Map<number, Set<number>>();
  private readonly meshes = new Map<number, RoadBlock>();
  /** Road blocks meshed so far, the next one's {@link RoadBlock.meshed}. */
  private meshedCount = 0;
  /** The keys of the shown road blocks, and their containers in child order, listed again once a
   *  cull or a re-mesh changed them. */
  private readonly shownKeys = new Set<number>();
  private readonly shownList: Container[] = [];
  private shownListStale = false;
  /** The shown road blocks while {@link shownBlocks} sorts them, kept to spare an allocation a cull. */
  private readonly shownScratch: RoadBlock[] = [];
  private readonly chunkByKey = new Map<number, TerrainChunk>();
  /** Blocks whose mesh no longer matches their roads. */
  private readonly dirty = new Set<number>();
  private readonly nodeWidth: number;
  private readonly writer: BlockWriter;
  /** Each road kind's textures once read, by index into the terrain's road kind names; the stone
   *  road's for a kind the set lacks. */
  private readonly kindTextures = new Map<number, RoadTextures>();
  /** Each pattern point tuple's UVs on its page, made once, so the map's UV table holds it once. */
  private readonly uvsOf = new WeakMap<readonly number[], TriangleUVs>();

  private constructor(
    private readonly terrain: SceneTerrain,
    private readonly textures: RoadTextures,
    private readonly textureSet: TerrainTextureSet,
    private readonly lift: NodeLiftFn,
    private readonly lane: LaneShading,
    materials: TerrainMaterials,
    chunks: readonly TerrainChunk[],
    /** Every road node (half-cell row-major ids), owned by the caller, which reports each change. */
    private readonly roads: ReadonlySet<number>,
    private readonly container: Container,
  ) {
    this.nodeWidth = 2 * terrain.width;
    this.writer = new BlockWriter(materials, 'road');
    for (const chunk of chunks) this.chunkByKey.set(this.chunkKeyOf(chunk.c0, chunk.r0), chunk);
    for (const id of roads) this.move(id, true);
  }

  /** Null when the loaded set lacks a road pattern or its page, which draws no roads. */
  static create(
    terrain: SceneTerrain,
    textures: TerrainTextureSet,
    lift: NodeLiftFn,
    lane: LaneShading,
    materials: TerrainMaterials,
    chunks: readonly TerrainChunk[],
    roads: ReadonlySet<number>,
    container: Container,
  ): RoadLayer | null {
    const resolved = resolveRoadTextures(textures, ROAD_GROUND_PATTERN);
    return resolved === null
      ? null
      : new RoadLayer(terrain, resolved, textures, lift, lane, materials, chunks, roads, container);
  }

  /** Mark the blocks of nodes laid or lifted since the last call; the road set already holds the change. */
  apply(changes: RoadChanges): void {
    for (const id of changes.removed) this.move(id, false);
    for (const id of changes.added) this.move(id, true);
  }

  cullChunk(chunk: TerrainChunk): void {
    const key = this.chunkKeyOf(chunk.c0, chunk.r0);
    const mesh = this.meshes.get(key)?.container;
    if (mesh === undefined || mesh.visible === chunk.container.visible) return;
    mesh.visible = chunk.container.visible;
    this.showBlock(key, mesh.visible);
    if (mesh.visible) uploadDrawnPages(mesh);
  }

  /** The containers of the shown road blocks, in child order. */
  shownBlocks(): readonly Container[] {
    if (this.shownListStale) {
      const blocks = this.shownScratch;
      blocks.length = 0;
      for (const key of this.shownKeys) {
        const block = this.meshes.get(key);
        if (block !== undefined) blocks.push(block);
      }
      blocks.sort(byMeshing);
      this.shownList.length = 0;
      for (const block of blocks) this.shownList.push(block.container);
      blocks.length = 0;
      this.shownListStale = false;
    }
    return this.shownList;
  }

  /** Take a ground block meshed again in place of the one it replaced. */
  swapChunk(chunk: TerrainChunk): void {
    this.chunkByKey.set(this.chunkKeyOf(chunk.c0, chunk.r0), chunk);
    this.cullChunk(chunk);
  }

  /** Mark the blocks whose roads cross a node of an `edited` cell, whose lift or road kinds changed. */
  relift(edited: CellBox): void {
    const reach = growBox(edited, 1, this.terrain.width, this.terrain.height);
    for (const key of blockKeysMeeting(reach, this.terrain.width)) {
      if (this.byChunk.has(key)) this.dirty.add(key);
    }
  }

  /** Re-mesh the marked blocks the cull just showed. */
  meshVisible(): void {
    for (const key of this.dirty) {
      const chunk = this.chunkByKey.get(key);
      if (chunk !== undefined && !chunk.container.visible) continue;
      this.dirty.delete(key);
      this.remesh(key);
    }
  }

  destroy(): void {
    for (const { container } of this.meshes.values()) {
      destroyTerrainMeshes(container);
    }
    this.meshes.clear();
    this.byChunk.clear();
    this.dirty.clear();
    this.shownKeys.clear();
    this.shownList.length = 0;
  }

  private chunkKeyOf(col: number, row: number): number {
    return blockKeyOf(col, row, this.terrain.width);
  }

  private showBlock(key: number, shown: boolean): void {
    if (shown) this.shownKeys.add(key);
    else this.shownKeys.delete(key);
    this.shownListStale = true;
  }

  private inGrid(col: number, row: number): boolean {
    return col >= 0 && row >= 0 && col < this.terrain.width && row < this.terrain.height;
  }

  /** The ground triangles whose half triangles `id`'s node is a corner of. */
  private trianglesOf(id: number): TriangleRef[] {
    const hx = id % this.nodeWidth;
    const hy = Math.floor(id / this.nodeWidth);
    const out: TriangleRef[] = [];
    for (const [col, row] of cellsNearNode(hx, hy)) {
      if (!this.inGrid(col, row)) continue;
      for (const which of ['a', 'b'] as const) {
        if (triangleRoadNodes(col, row, which).some(([x, y]) => x === hx && y === hy)) {
          out.push({ col, row, which });
        }
      }
    }
    return out;
  }

  private move(id: number, laid: boolean): void {
    for (const { col, row } of this.trianglesOf(id)) {
      const key = this.chunkKeyOf(col, row);
      this.dirty.add(key);
      let bucket = this.byChunk.get(key);
      if (laid) {
        if (bucket === undefined) {
          bucket = new Set();
          this.byChunk.set(key, bucket);
        }
        bucket.add(id);
      } else {
        bucket?.delete(id);
        if (bucket?.size === 0) this.byChunk.delete(key);
      }
    }
  }

  private roadAt = (hx: number, hy: number): number | undefined => {
    if (hx < 0 || hy < 0 || hx >= this.nodeWidth) return undefined;
    const id = hy * this.nodeWidth + hx;
    return this.roads.has(id) ? id : undefined;
  };

  /** The road kind lane's value at `node`. */
  private kindAt(node: number): number {
    return this.terrain.roadKinds?.kinds[node] ?? Number.NaN;
  }

  /** The textures of the road kind lane value `kind`. */
  private texturesOf(kind: number): RoadTextures {
    const name = this.terrain.roadKinds?.names[kind];
    if (name === undefined) return this.textures;
    let resolved = this.kindTextures.get(kind);
    if (resolved === undefined) {
      resolved = resolveRoadTextures(this.textureSet, name) ?? this.textures;
      this.kindTextures.set(kind, resolved);
    }
    return resolved;
  }

  private remesh(key: number): void {
    const old = this.meshes.get(key);
    if (old !== undefined) {
      destroyTerrainMeshes(old.container);
      this.meshes.delete(key);
      this.showBlock(key, false);
    }
    const chunk = this.chunkByKey.get(key);
    const nodes = this.byChunk.get(key);
    if (chunk === undefined || nodes === undefined) return;
    const triangles = new Map<string, TriangleRef>();
    for (const id of nodes) {
      for (const ref of this.trianglesOf(id)) {
        if (this.chunkKeyOf(ref.col, ref.row) === key)
          triangles.set(`${ref.col},${ref.row},${ref.which}`, ref);
      }
    }
    this.writer.begin();
    for (const ref of triangles.values()) this.paintTriangle(ref);
    const container = new Container();
    for (const child of this.writer.meshes()) container.addChild(child);
    container.visible = chunk.container.visible;
    if (container.visible) uploadDrawnPages(container);
    this.container.addChild(container);
    this.meshes.set(key, { container, meshed: this.meshedCount++ });
    this.showBlock(key, container.visible);
  }

  private paintTriangle({ col, row, which }: TriangleRef): void {
    const corners = which === 'a' ? triangleANodes(col, row) : triangleBNodes(col, row);
    const cornerPositions = positions(corners, this.lift);
    const shaded = this.lane.brightnessTex !== undefined;
    const cornerLaneUVs = shaded
      ? corners.flatMap(([hx, hy]) =>
          nodeLaneUV(hx, hy, this.terrain.width, this.terrain.height, this.lane.laneTexWidth),
        )
      : [];
    const halves = which === 'a' ? halfTrianglesA(col, row) : halfTrianglesB(col, row);
    for (const half of halves) {
      const paint = roadPaintOf(half, this.roadAt);
      if (paint.kind === 'none') continue;
      const kind = this.kindAt(paint.node);
      const textures = this.texturesOf(kind);
      const texture = paint.kind === 'ground' ? textures.ground : textures.edges[paint.variant];
      const pair = paint.kind === 'ground' ? 0 : paint.pair;
      this.paintHalf(half, texture, pair, KIND_LAYER, cornerPositions, cornerLaneUVs);
      for (const meeting of this.otherKindsOf(half, kind))
        this.paintHalf(half, meeting.texture, meeting.pair, MEETING_LAYER, cornerPositions, cornerLaneUVs);
    }
  }

  private paintHalf(
    half: HalfTriangle,
    texture: RoadTexture,
    pair: number,
    layer: TerrainLayerKind,
    cornerPositions: readonly number[],
    cornerLaneUVs: readonly number[],
  ): void {
    const coords = (half.which === 'a' ? texture.coordsA : texture.coordsB)[pair];
    if (coords === undefined) return;
    let uvs = this.uvsOf.get(coords);
    if (uvs === undefined) {
      uvs = triangleUVsOf(triangleUVs(coords, texture.source.width, texture.source.height));
      this.uvsOf.set(coords, uvs);
    }
    this.writer.textured(layer, this.writer.page(texture.pageKey, texture.source), uvs);
    writeHalf(this.writer, half, cornerPositions, cornerLaneUVs);
  }

  /** The edge of each road kind but `kind` at `half`'s road corners, opaque at the corners it holds,
   *  in the variant of its first. */
  private otherKindsOf(half: HalfTriangle, kind: number): readonly RoadMeeting[] {
    let held: Map<number, { mask: number; first: number }> | undefined;
    for (const [corner, [hx, hy]] of half.nodes.entries()) {
      const id = this.roadAt(hx, hy);
      if (id === undefined) continue;
      const other = this.kindAt(id);
      if (this.texturesOf(other) === this.texturesOf(kind)) continue;
      held ??= new Map();
      const known = held.get(other);
      if (known === undefined) held.set(other, { mask: 1 << corner, first: id });
      else known.mask |= 1 << corner;
    }
    if (held === undefined) return NO_MEETINGS;
    return [...held].map(([other, { mask, first }]) => ({
      texture: this.texturesOf(other).edges[roadVariant(first)],
      pair: PAIR_BY_CORNERS[half.which][mask] ?? 0,
    }));
  }
}

function writeHalf(
  writer: BlockWriter,
  half: HalfTriangle,
  cornerPositions: readonly number[],
  cornerLaneUVs: readonly number[],
): void {
  for (const w of half.weights) {
    const x = weighted(cornerPositions, 2, w, 0);
    const y = weighted(cornerPositions, 2, w, 1);
    writer.vertex(x, y, UNTINTED_CELL, UNTINTED_CELL);
    // The road is land paint: no wave and no water shading.
    if (cornerLaneUVs.length > 0)
      writer.lane(weighted(cornerLaneUVs, 2, w, 0), weighted(cornerLaneUVs, 2, w, 1));
  }
}
